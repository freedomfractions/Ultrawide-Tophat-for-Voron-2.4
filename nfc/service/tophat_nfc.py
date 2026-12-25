#!/usr/bin/env python3
"""tophat-nfc: the Pi side of the tophat NFC spool reader.

Connects the reader (a XIAO ESP32-S3 + PN5180 on USB) to Moonraker as an "agent":

- Every tag held against the reader is decoded (tags.py), looked up in Spoolman through Moonraker's
  Spoolman proxy, and sent to every Moonraker client as a `notify_agent_event` with agent
  "tophat-nfc". The dashboard shows it; Spoolman's own tag-scan feed sees it too.
- Clients call it with `server.extensions.request` (agent "tophat-nfc"): status, rescan, write, cancel.
- Optionally runs a G-code template when a tag names a spool, for printers without the dashboard.

Plain Python 3.9, no packages. Settings: ~/printer_data/config/tophat-nfc.conf (see README.md).
"""

import argparse
import asyncio
import configparser
import glob
import json
import logging
import os
import re
import socket
import time

import tags

VERSION = "0.1.1"
AGENT = "tophat-nfc"
ETX = b"\x03"
LOG = logging.getLogger(AGENT)


# ----------------------------------------------------------------------------------------------
# Settings


class Settings:
    def __init__(self, path=None):
        c = configparser.ConfigParser(interpolation=None)
        if path and os.path.exists(path):
            c.read(path, encoding="utf-8")
        s = c["nfc"] if c.has_section("nfc") else {}
        self.serial = s.get("serial", "auto").strip()
        self.moonraker = os.path.expanduser(s.get("moonraker_socket", "~/printer_data/comms/moonraker.sock").strip())
        self.reader_id = s.get("reader_id", "").strip() or socket.gethostname()
        self.reader_name = s.get("reader_name", "Tophat NFC reader").strip()
        self.spoolman = _yes(s.get("spoolman", "yes"))
        self.on_spool_gcode = s.get("on_spool_gcode", "").strip()
        self.gcode_while_printing = _yes(s.get("gcode_while_printing", "no"))


def _yes(v):
    return str(v).strip().lower() in ("yes", "true", "on", "1")


# ----------------------------------------------------------------------------------------------
# The USB serial port, without pyserial (Linux only)


async def open_serial(path):
    """Opens a tty as raw bytes. Returns (asyncio.StreamReader, writer with write/close)."""
    import termios  # Linux only; imported here so the rest runs anywhere for tests

    fd = os.open(path, os.O_RDWR | os.O_NOCTTY | os.O_NONBLOCK)
    try:
        a = termios.tcgetattr(fd)
        a[0] = 0  # iflag
        a[1] = 0  # oflag
        a[2] = termios.CS8 | termios.CREAD | termios.CLOCAL  # cflag
        a[3] = 0  # lflag: no echo, no line editing
        a[6][termios.VMIN], a[6][termios.VTIME] = 0, 0
        termios.tcsetattr(fd, termios.TCSANOW, a)
        termios.tcflush(fd, termios.TCIOFLUSH)
    except termios.error:
        os.close(fd)
        raise
    loop = asyncio.get_running_loop()
    reader = asyncio.StreamReader(limit=1 << 16)

    def readable():
        try:
            data = os.read(fd, 4096)
        except BlockingIOError:
            return
        except OSError as e:
            loop.remove_reader(fd)
            reader.set_exception(e)
            return
        if data:
            reader.feed_data(data)
        else:
            loop.remove_reader(fd)
            reader.feed_eof()

    loop.add_reader(fd, readable)

    class Writer:
        def write(self, data):
            while data:
                try:
                    n = os.write(fd, data)
                except BlockingIOError:
                    time.sleep(0.005)
                    continue
                data = data[n:]

        def close(self):
            try:
                loop.remove_reader(fd)
            finally:
                os.close(fd)

    return reader, Writer()


class PretendReader:
    """Stands in for the reader when `serial: pretend`, to try everything before there is one.

    It answers like the firmware does. Tags are "held to it" with the pretend_tap request
    (see the README) and taken away with pretend_remove.
    """

    PORT = "pretend"

    def __init__(self):
        self.tags = {}  # uid -> {"tech", "type", "ndef"}
        self.stream = None

    async def open(self, path):
        self.stream = asyncio.StreamReader()
        me = self

        class Writer:
            def write(self, data):
                for line in data.decode().splitlines():
                    me.command(json.loads(line))

            def close(self):
                pass

        return self.stream, Writer()

    def emit(self, obj):
        if self.stream is not None:
            self.stream.feed_data((json.dumps(obj) + "\n").encode())

    def tag(self, uid):
        t = self.tags[uid]
        self.emit({"event": "tag", "uid": uid, "tech": t["tech"], "type": t["type"], "size": 504, "agc": 0,
                   "ndef_status": "ok" if t["ndef"] else "empty", "ndef": t["ndef"] or None})

    def tap(self, uid, ndef=None, tech=None, type_=None):
        uid = str(uid).replace(":", "").replace(" ", "").upper()
        if not re.fullmatch(r"[0-9A-F]{8,20}", uid):
            raise ValueError("uid must be 4 to 10 bytes of hex")
        if ndef:
            tags.parse_ndef(bytes.fromhex(ndef))  # refuse what isn't an NDEF message
        v = uid.startswith("E0")  # ISO 15693 UIDs start with E0
        self.tags = {uid: {"tech": tech or ("nfc-v" if v else "nfc-a"), "type": type_ or ("icode_slix2" if v else "ntag215"),
                           "ndef": (ndef or "").upper()}}  # one tag at a time, as on the real wall
        self.tag(uid)
        return uid

    def remove(self):
        for uid in list(self.tags):
            del self.tags[uid]
            self.emit({"event": "gone", "uid": uid})

    def command(self, c):
        cmd, n = c.get("cmd"), c.get("id")
        if cmd == "hello":
            self.emit({"event": "hello", "id": n, "device": "tophat-nfc", "firmware": "pretend",
                       "reader": True, "reader_firmware": "pretend"})
        elif cmd == "rescan":
            self.emit({"reply": n, "ok": True})
            for uid in self.tags:
                self.tag(uid)
        elif cmd == "write":
            if len(self.tags) != 1:
                self.emit({"reply": n, "ok": False, "error": "no_tag" if not self.tags else "several"})
                return
            self.emit({"reply": n, "ok": True})
            uid = next(iter(self.tags))
            self.tags[uid]["ndef"] = c.get("ndef", "")
            self.emit({"event": "written", "id": n, "ok": True, "uid": uid})
            self.tag(uid)
        elif cmd == "cancel":
            self.emit({"reply": n, "ok": True})
        else:
            self.emit({"reply": n, "ok": False, "error": "unknown_command"})


def find_ports(setting):
    if setting and setting != "auto":
        return [setting]
    # Only Espressif devices. Never a plain /dev/ttyACM*: on a printer those are Klipper's own
    # boards, and writing to them would disturb the printer.
    return sorted(glob.glob("/dev/serial/by-id/*Espressif*"))


# ----------------------------------------------------------------------------------------------
# The reader


class Reader:
    """Finds the reader, keeps it connected, and passes its messages on.

    `opener(path)` returns (StreamReader, writer); `on_message(msg)` gets every JSON message;
    `on_state(connected, hello)` is told when it comes and goes.
    """

    def __init__(self, settings, on_message, on_state, opener=open_serial, ports=None):
        self.settings, self.on_message, self.on_state = settings, on_message, on_state
        self.opener = opener
        self.ports = ports or (lambda: find_ports(settings.serial))
        self.writer = None
        self.hello = None
        self.port = None
        self.next_id = 1
        self.replies = {}

    @property
    def connected(self):
        return self.writer is not None and self.hello is not None

    def send(self, obj):
        if self.writer is None:
            raise ConnectionError("no reader")
        self.writer.write((json.dumps(obj) + "\n").encode())

    async def command(self, cmd, wait=3, **args):
        """Sends a command and waits for its reply ({"reply": id, "ok": ...})."""
        n = self.next_id
        self.next_id += 1
        fut = asyncio.get_running_loop().create_future()
        self.replies[n] = fut
        try:
            self.send(dict(cmd=cmd, id=n, **args))
            return await asyncio.wait_for(fut, wait)
        finally:
            self.replies.pop(n, None)

    async def run(self):
        while True:
            for port in self.ports():
                try:
                    await self._session(port)
                except asyncio.CancelledError:
                    raise
                except Exception as e:  # noqa: BLE001 - keep looking whatever went wrong
                    LOG.debug("reader on %s: %s", port, e)
            await asyncio.sleep(3)

    async def _session(self, port):
        stream, writer = await self.opener(port)
        try:
            # The XIAO resets when the port opens on some hosts; skip its boot noise and ask who it is.
            self.writer = writer
            self.send({"cmd": "hello", "id": 0})
            deadline = asyncio.get_running_loop().time() + 4
            hello = None
            while hello is None:
                left = deadline - asyncio.get_running_loop().time()
                if left <= 0:
                    raise TimeoutError("no hello")
                msg = _json_line(await asyncio.wait_for(stream.readline(), left))
                if msg and msg.get("event") == "hello" and msg.get("device") == "tophat-nfc":
                    hello = msg
            self.hello, self.port = hello, port
            LOG.info("reader on %s, firmware %s", port, hello.get("firmware"))
            self.on_state(True, hello)
            while True:
                line = await stream.readline()
                if not line:
                    raise ConnectionError("reader unplugged")
                msg = _json_line(line)
                if msg is None:
                    continue
                if "reply" in msg:
                    fut = self.replies.get(msg["reply"])
                    if fut and not fut.done():
                        fut.set_result(msg)
                    continue
                if msg.get("event") == "hello":
                    self.hello = msg
                self.on_message(msg)
        finally:
            was = self.hello is not None and self.port == port
            self.writer, self.hello = None, None
            for fut in self.replies.values():
                if not fut.done():
                    fut.set_exception(ConnectionError("reader unplugged"))
            try:
                writer.close()
            except OSError:
                pass
            if was:
                LOG.warning("reader on %s gone", port)
                self.on_state(False, None)


def _json_line(line):
    try:
        msg = json.loads(line.decode("utf-8", "replace"))
    except ValueError:
        return None
    return msg if isinstance(msg, dict) else None


# ----------------------------------------------------------------------------------------------
# Moonraker, over its Unix socket


class Moonraker:
    """A JSON-RPC connection to Moonraker as an agent. Reconnects by itself.

    `handlers` maps method names to `async def f(params) -> dict` for server.extensions.request.
    """

    def __init__(self, settings, handlers, on_connect, connector=None):
        self.settings, self.handlers, self.on_connect = settings, handlers, on_connect
        self.connector = connector or (lambda: asyncio.open_unix_connection(settings.moonraker, limit=1 << 20))
        self.writer = None
        self.next_id = 1
        self.pending = {}
        self.told = False  # the log has said that Moonraker can't be reached

    @property
    def connected(self):
        return self.writer is not None

    def _send(self, obj):
        if self.writer is None:
            raise ConnectionError("Moonraker not connected")
        self.writer.write(json.dumps(obj).encode() + ETX)

    async def call(self, method, params=None, timeout=10):
        n = self.next_id
        self.next_id += 1
        fut = asyncio.get_running_loop().create_future()
        self.pending[n] = fut
        try:
            msg = {"jsonrpc": "2.0", "method": method, "id": n}
            if params is not None:
                msg["params"] = params
            self._send(msg)
            return await asyncio.wait_for(fut, timeout)
        finally:
            self.pending.pop(n, None)

    def event(self, name, data):
        """Sends an event to every client (they get notify_agent_event). Dropped while offline."""
        if self.writer is None:
            return
        try:
            self._send({"jsonrpc": "2.0", "method": "connection.send_event",
                        "params": {"event": name, "data": data}, "id": self._event_id()})
        except ConnectionError:
            pass

    def _event_id(self):
        # Events get an id so Moonraker answers; the answer is dropped (no pending future).
        n = self.next_id
        self.next_id += 1
        return n

    async def run(self):
        while True:
            try:
                await self._session()
            except asyncio.CancelledError:
                raise
            except Exception as e:  # noqa: BLE001 - Moonraker restarts; keep trying
                LOG.log(logging.DEBUG if self.told else logging.WARNING, "no connection to Moonraker (%s): %s",
                        self.settings.moonraker, e)
                self.told = True
            await asyncio.sleep(3)

    async def _session(self):
        stream, writer = await self.connector()
        self.writer = writer
        reading = asyncio.ensure_future(self._read(stream))
        try:
            await self.call("server.connection.identify", {
                "client_name": AGENT, "version": VERSION, "type": "agent",
                "url": "https://github.com/freedomfractions/Ultrawide-Tophat-for-Voron-2.4"})
            LOG.info("connected to Moonraker")
            self.told = False
            await self.on_connect()
            await reading
        finally:
            reading.cancel()
            self.writer = None
            for fut in self.pending.values():
                if not fut.done():
                    fut.set_exception(ConnectionError("Moonraker connection lost"))
            writer.close()

    async def _read(self, stream):
        while True:
            try:
                data = await stream.readuntil(ETX)
            except asyncio.IncompleteReadError:
                raise ConnectionError("Moonraker closed the connection")
            try:
                msg = json.loads(data[:-1].decode("utf-8"))
            except ValueError:
                continue
            if "method" in msg and "id" in msg:  # a request from a client, through Moonraker
                asyncio.ensure_future(self._answer(msg))
            elif "id" in msg:
                fut = self.pending.get(msg["id"])
                if fut and not fut.done():
                    if "error" in msg:
                        fut.set_exception(RuntimeError(str(msg["error"].get("message", msg["error"]))))
                    else:
                        fut.set_result(msg.get("result"))

    async def _answer(self, msg):
        f = self.handlers.get(msg["method"])
        try:
            if f is None:
                raise ValueError("unknown method " + str(msg["method"]))
            params = msg.get("params") or {}
            if not isinstance(params, dict):
                raise ValueError("arguments must be an object")
            result = await f(params)
            reply = {"jsonrpc": "2.0", "result": result if result is not None else {}, "id": msg["id"]}
        except Exception as e:  # noqa: BLE001 - report every failure to the caller
            reply = {"jsonrpc": "2.0", "error": {"code": -32000, "message": str(e)}, "id": msg["id"]}
        try:
            self._send(reply)
        except ConnectionError:
            pass


# ----------------------------------------------------------------------------------------------
# The service


class Service:
    def __init__(self, settings, opener=open_serial, ports=None, connector=None):
        self.settings = settings
        handlers = {"status": self.m_status, "rescan": self.m_rescan, "write": self.m_write, "cancel": self.m_cancel}
        self.pretend = None
        if settings.serial == PretendReader.PORT:
            self.pretend = PretendReader()
            opener, ports = self.pretend.open, (lambda: [PretendReader.PORT])
            handlers.update(pretend_tap=self.m_pretend_tap, pretend_remove=self.m_pretend_remove)
        self.reader = Reader(settings, self.on_reader_message, self.on_reader_state, opener, ports)
        self.moonraker = Moonraker(settings, handlers, self.on_moonraker, connector)
        self.present = {}  # uid -> the last "tag" event sent for it
        self.lookups = {}  # uid -> the task looking it up, or that did
        self.fault_told = -600.0  # when "reader_fault" was last passed on
        self.writes = {}  # write id -> future of its "written" message

    # -- reader --------------------------------------------------------------------------------

    def reader_state(self):
        h = self.reader.hello or {}
        return {"connected": self.reader.connected, "port": self.reader.port if self.reader.connected else None,
                "firmware": h.get("firmware"), "reader": h.get("reader"), "reader_firmware": h.get("reader_firmware")}

    def on_reader_state(self, connected, hello):
        if not connected:
            for uid in list(self.present):
                self.moonraker.event("gone", {"uid": uid})
            self.present.clear()
            self.lookups.clear()
            for fut in self.writes.values():
                if not fut.done():
                    fut.set_result({"ok": False, "error": "reader_unplugged"})
        self.moonraker.event("reader", self.reader_state())
        if connected:
            asyncio.ensure_future(self._quiet(self.reader.command("rescan")))

    def on_reader_message(self, msg):
        ev = msg.get("event")
        if ev == "tag":
            uid = msg.get("uid")
            before = self.lookups.get(uid) if msg.get("again") else None
            if before is None:
                self.present[uid] = None  # being looked up
            self.lookups[uid] = asyncio.ensure_future(self.on_tag(msg, before))
        elif ev == "gone":
            self.present.pop(msg.get("uid"), None)
            self.lookups.pop(msg.get("uid"), None)
            self.moonraker.event("gone", {"uid": msg.get("uid")})
        elif ev == "several":
            self.moonraker.event("several", {"count": msg.get("count")})
        elif ev == "written":
            fut = self.writes.get(msg.get("id"))
            if fut and not fut.done():
                fut.set_result(msg)
            self.moonraker.event("written", {k: msg.get(k) for k in ("id", "ok", "uid", "error") if k in msg})
        elif ev == "hello":
            self.moonraker.event("reader", self.reader_state())
        elif ev == "error":
            # A PN5180 that stopped answering reports it on every pass, a few times a second.
            now = time.monotonic()
            if msg.get("error") == "reader_fault":
                if now - self.fault_told < 600:
                    return
                self.fault_told = now
            LOG.warning("reader: %s %s", msg.get("error"), msg.get("detail", ""))
            self.moonraker.event("reader_error", {"error": msg.get("error"), "detail": msg.get("detail")})

    async def on_tag(self, msg, before=None):
        """`before`: this tag was reported without its contents, and that task told the clients. Here they are."""
        uid = msg.get("uid")
        if before is not None:
            await asyncio.wait([before])
        out = {"uid": uid, "tech": msg.get("tech"), "type": msg.get("type"),
               "ndef_status": msg.get("ndef_status"), "records": [], "content": None, "spoolman": None,
               "time": time.time()}
        records = []
        if msg.get("ndef"):
            try:
                records = tags.parse_ndef(bytes.fromhex(msg["ndef"]))
                said, content = [r.describe() for r in records], tags.content(records)
                json.dumps([said, content], allow_nan=False)  # what can't be sent counts as unreadable too
                out["records"], out["content"] = said, content
            except Exception as e:  # noqa: BLE001 - anything can be on a tag; its serial number still counts
                LOG.warning("tag %s: can't read what is on it: %s", uid, e or e.__class__.__name__)
                out["ndef_status"], records = "parse_failed", []
        if self.settings.spoolman:
            out["spoolman"] = await self.spoolman_scan(msg, records)
        if uid not in self.present:
            return  # taken away while Spoolman answered; "gone" has been sent already
        first, self.present[uid] = self.present[uid], out
        if before is not None and ((first or {}).get("spoolman") or {}).get("matched_spool_id"):
            return  # the UID alone named the spool: don't open it, or run the G-code, a second time
        self.moonraker.event("tag", out)
        await self.run_gcode(out)

    async def spoolman_scan(self, msg, records):
        fmt, payload = tags.spoolman_format(msg, records)
        body = {"uid": msg.get("uid"), "reader_id": self.settings.reader_id, "name": self.settings.reader_name}
        if fmt:
            body["format"] = fmt
        if payload:
            body["payload_b64"] = payload
        try:
            r = await self.moonraker.call("server.spoolman.proxy", {
                "request_method": "POST", "path": "/v1/tag/scan", "body": body, "use_v2_response": True}, timeout=8)
        except Exception as e:  # noqa: BLE001 - Spoolman missing or offline: the tag still counts
            return {"error": str(e) or e.__class__.__name__}
        if r.get("error"):
            return {"error": r["error"].get("message"), "status_code": r["error"].get("status_code")}
        s = r.get("response") or {}
        return {k: s.get(k) for k in ("matched_spool_id", "spool", "matched_filament_id", "filament", "decoded")}

    async def run_gcode(self, tag):
        template = self.settings.on_spool_gcode
        if not template:
            return
        sm = tag.get("spoolman") or {}
        content = tag.get("content") or {}
        spool_id = sm.get("matched_spool_id") or content.get("spool_id")
        if not spool_id:
            return
        if not self.settings.gcode_while_printing:
            try:
                st = await self.moonraker.call("printer.objects.query", {"objects": {"print_stats": ["state"]}})
                state = st["status"]["print_stats"]["state"]
            except Exception as e:  # noqa: BLE001 - not knowing counts as busy
                LOG.warning("no G-code for spool %s: printer state unknown (%s)", spool_id, e)
                return
            if state in ("printing", "paused"):
                LOG.info("no G-code for spool %s while %s", spool_id, state)
                return
        script = template.replace("{spool_id}", str(int(spool_id))).replace("{uid}", str(tag.get("uid")))
        LOG.info("tag %s: %s", tag.get("uid"), script)
        try:
            await self.moonraker.call("printer.gcode.script", {"script": script}, timeout=30)
        except Exception as e:  # noqa: BLE001
            LOG.warning("G-code failed: %s", e)

    # -- Moonraker -----------------------------------------------------------------------------

    async def on_moonraker(self):
        self.moonraker.event("reader", self.reader_state())
        # Tags read while Moonraker was away were never sent: have the reader report them again.
        if self.reader.connected:
            self.present.clear()
            await self._quiet(self.reader.command("rescan"))

    async def m_status(self, params):
        return {"version": VERSION, "reader": self.reader_state(),
                "tags": [t for t in self.present.values() if t is not None]}

    async def m_rescan(self, params):
        self.present.clear()
        r = await self.reader.command("rescan")
        return {"ok": bool(r.get("ok"))}

    async def m_cancel(self, params):
        r = await self.reader.command("cancel")
        return {"ok": bool(r.get("ok"))}

    async def m_write(self, params):
        """Writes the next tag held against the reader and waits for the result.

        One of: {"uri": "..."}, {"text": "..."}, {"ndef": "<hex message>"}. Optional "uid" (only that
        tag) and "timeout" (seconds, default 15, at most 60).
        """
        if "uri" in params:
            ndef = tags.encode_ndef([tags.uri_record(str(params["uri"]))])
        elif "text" in params:
            ndef = tags.encode_ndef([tags.text_record(str(params["text"]))])
        elif "ndef" in params:
            ndef = bytes.fromhex(str(params["ndef"]))
            tags.parse_ndef(ndef)  # refuse a message that isn't one
        else:
            raise ValueError("give uri, text or ndef")
        timeout = max(1, min(60, int(params.get("timeout", 15))))
        args = {"ndef": ndef.hex().upper(), "timeout": timeout}
        if params.get("uid"):
            args["uid"] = str(params["uid"])
        n = self.reader.next_id
        fut = asyncio.get_running_loop().create_future()
        self.writes[n] = fut
        try:
            r = await self.reader.command("write", **args)
            if not r.get("ok"):
                return {"ok": False, "error": r.get("error")}
            done = await asyncio.wait_for(fut, timeout + 5)
            return {"ok": bool(done.get("ok")), "uid": done.get("uid"), "error": done.get("error")}
        except asyncio.TimeoutError:
            return {"ok": False, "error": "timeout"}
        finally:
            self.writes.pop(n, None)

    async def m_pretend_tap(self, params):
        """`serial: pretend` only. {"uid": hex, optional "uri", "text" or "ndef" (hex), "type"}."""
        ndef = None
        if params.get("uri"):
            ndef = tags.encode_ndef([tags.uri_record(str(params["uri"]))]).hex()
        elif params.get("text"):
            ndef = tags.encode_ndef([tags.text_record(str(params["text"]))]).hex()
        elif params.get("ndef"):
            ndef = str(params["ndef"])
        uid = self.pretend.tap(params.get("uid") or "04" + os.urandom(6).hex(), ndef, params.get("tech"), params.get("type"))
        return {"ok": True, "uid": uid}

    async def m_pretend_remove(self, params):
        self.pretend.remove()
        return {"ok": True}

    # ------------------------------------------------------------------------------------------

    @staticmethod
    async def _quiet(coro):
        try:
            await coro
        except Exception as e:  # noqa: BLE001
            LOG.debug("%s", e)

    async def run(self):
        await asyncio.gather(self.reader.run(), self.moonraker.run())


def main():
    p = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    p.add_argument("-c", "--config", default=os.path.expanduser("~/printer_data/config/tophat-nfc.conf"))
    p.add_argument("-v", "--verbose", action="store_true")
    a = p.parse_args()
    logging.basicConfig(level=logging.DEBUG if a.verbose else logging.INFO, format="%(levelname)s %(message)s")
    try:
        asyncio.run(Service(Settings(a.config)).run())
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
