"""End-to-end tests for tophat_nfc.py with a pretend reader and a pretend Moonraker.

Run: python -m unittest discover -s nfc/service
"""

import asyncio
import contextlib
import json
import unittest
from unittest import mock

import tags
import tophat_nfc

LINK = "http://voron.local:7125/printer/gcode/script?script=SET_NEXT_SPOOL_ID%20SPOOL_ID=12"
UID = "04A1B2C3D4E5F6"


class FakeDevice:
    """Behaves like the reader firmware on the other end of the USB cable."""

    def __init__(self, tags_present):
        self.tags = dict(tags_present)  # uid -> ndef hex
        self.received = []
        self.stream = None

    async def open(self, path):
        self.stream = asyncio.StreamReader()
        self.stream.feed_data(b"ESP-ROM:esp32s3 boot noise\n")
        device = self

        class Writer:
            def write(self, data):
                for line in data.decode().splitlines():
                    device.command(json.loads(line))

            def close(self):
                pass

        return self.stream, Writer()

    def emit(self, obj):
        self.stream.feed_data((json.dumps(obj) + "\n").encode())

    def tag(self, uid, **more):
        self.emit({"event": "tag", "uid": uid, "tech": "nfc-a", "type": "ntag215", "size": 504,
                   "agc": 300, "ndef_status": "ok", "ndef": self.tags[uid], **more})

    def unplug(self):
        self.stream.feed_eof()

    def command(self, c):
        self.received.append(c)
        if c["cmd"] == "hello":
            self.emit({"event": "hello", "id": c["id"], "device": "tophat-nfc", "firmware": "0.1.0",
                       "reader": True, "reader_firmware": "3.6"})
        elif c["cmd"] == "rescan":
            self.emit({"reply": c["id"], "ok": True})
            for uid in self.tags:
                self.tag(uid)
        elif c["cmd"] == "write":
            self.emit({"reply": c["id"], "ok": True})
            uid = next(iter(self.tags))
            self.tags[uid] = c["ndef"]
            self.emit({"event": "written", "id": c["id"], "ok": True, "uid": uid})
            self.tag(uid)
        elif c["cmd"] == "cancel":
            self.emit({"reply": c["id"], "ok": True})


class FakeMoonraker:
    """A Moonraker Unix socket, on TCP so the test runs on any computer."""

    def __init__(self, spoolman=None, state="standby"):
        self.events = asyncio.Queue()
        self.calls = []
        self.spoolman = spoolman
        self.state = state
        self.writer = None
        self.replies = {}
        self.identified = asyncio.Event()

    async def start(self):
        self.server = await asyncio.start_server(self.client, "127.0.0.1", 0)
        return self.server.sockets[0].getsockname()[1]

    async def client(self, reader, writer):
        self.writer = writer
        while True:
            try:
                data = await reader.readuntil(b"\x03")
            except asyncio.IncompleteReadError:
                return
            msg = json.loads(data[:-1])
            if "method" not in msg:
                self.replies[msg["id"]].set_result(msg)
                continue
            self.calls.append(msg)
            m, p = msg["method"], msg.get("params", {})
            result = "ok"
            if m == "server.connection.identify":
                assert p["type"] == "agent" and p["client_name"] == "tophat-nfc"
                self.identified.set()
            elif m == "connection.send_event":
                await self.events.put((p["event"], p.get("data")))
            elif m == "server.spoolman.proxy":
                if self.spoolman is None:
                    self.send({"jsonrpc": "2.0", "error": {"code": 404, "message": "Method not found"}, "id": msg["id"]})
                    continue
                result = self.spoolman(p)
            elif m == "printer.objects.query":
                result = {"status": {"print_stats": {"state": self.state}}}
            self.send({"jsonrpc": "2.0", "result": result, "id": msg["id"]})

    def send(self, obj):
        self.writer.write(json.dumps(obj).encode() + b"\x03")

    async def request(self, method, params):
        """What Moonraker does for server.extensions.request."""
        n = len(self.replies) + 1000
        self.replies[n] = asyncio.get_running_loop().create_future()
        self.send({"jsonrpc": "2.0", "method": method, "params": params, "id": n})
        return await asyncio.wait_for(self.replies[n], 10)

    async def next_event(self, name):
        while True:
            ev, data = await asyncio.wait_for(self.events.get(), 5)
            if ev == name:
                return data


def spoolman_match(p):
    assert p["path"] == "/v1/tag/scan" and p["request_method"] == "POST"
    return {"response": {"uid": p["body"]["uid"], "matched_spool_id": 12, "spool": {"id": 12},
                         "matched_filament_id": None, "filament": None, "decoded": None}, "error": None}


class ServiceTest(unittest.IsolatedAsyncioTestCase):
    async def start(self, spoolman=spoolman_match, gcode="", state="standby"):
        self.device = FakeDevice({UID: tags.encode_ndef([tags.uri_record(LINK)]).hex().upper()})
        self.mr = FakeMoonraker(spoolman, state)
        port = await self.mr.start()
        s = tophat_nfc.Settings(None)
        s.on_spool_gcode = gcode
        s.reader_id = "test-printer"
        self.service = tophat_nfc.Service(s, opener=self.device.open, ports=lambda: ["/dev/fake"],
                                          connector=lambda: asyncio.open_connection("127.0.0.1", port))
        self.task = asyncio.ensure_future(self.service.run())
        await asyncio.wait_for(self.mr.identified.wait(), 5)

    async def asyncTearDown(self):
        self.task.cancel()
        try:
            await self.task
        except asyncio.CancelledError:
            pass
        self.mr.server.close()

    async def test_tag_is_decoded_and_looked_up(self):
        await self.start()
        tag = await self.mr.next_event("tag")
        self.assertEqual(tag["uid"], UID)
        self.assertEqual(tag["content"], {"format": "spool_id_link", "spool_id": 12})
        self.assertEqual(tag["records"], [{"kind": "uri", "value": LINK}])
        self.assertEqual(tag["spoolman"]["matched_spool_id"], 12)
        scan = next(c for c in self.mr.calls if c["method"] == "server.spoolman.proxy")
        self.assertEqual(scan["params"]["body"], {"uid": UID, "reader_id": "test-printer",
                                                  "name": "Tophat NFC reader", "format": "ntag"})

    async def test_status_and_gone(self):
        await self.start()
        await self.mr.next_event("tag")
        st = await self.mr.request("status", {})
        self.assertTrue(st["result"]["reader"]["connected"])
        self.assertEqual(st["result"]["reader"]["reader_firmware"], "3.6")
        self.assertEqual([t["uid"] for t in st["result"]["tags"]], [UID])
        self.device.emit({"event": "gone", "uid": UID})
        self.assertEqual(await self.mr.next_event("gone"), {"uid": UID})
        st = await self.mr.request("status", {})
        self.assertEqual(st["result"]["tags"], [])

    async def test_without_spoolman(self):
        await self.start(spoolman=None)
        tag = await self.mr.next_event("tag")
        self.assertIn("error", tag["spoolman"])
        self.assertEqual(tag["content"]["spool_id"], 12)

    def scripts(self):
        return [c["params"]["script"] for c in self.mr.calls if c["method"] == "printer.gcode.script"]

    async def read_in_two_goes(self, spoolman):
        """A tag whose contents only came through on a later try, while the first is still being looked up."""
        await self.start(spoolman=spoolman)
        await self.mr.next_event("tag")  # the one that was there from the start
        self.service.settings.on_spool_gcode = "SET_NEXT_SPOOL_ID SPOOL_ID={spool_id}"
        self.device.tags["04AA"] = self.device.tags[UID]
        self.device.tag("04AA", ndef_status="read_failed", ndef=None)
        self.device.tag("04AA", again=True)
        return await self.mr.next_event("tag")

    async def test_contents_read_on_a_later_try(self):
        first = await self.read_in_two_goes(lambda p: {"response": {"matched_spool_id": None}})
        second = await self.mr.next_event("tag")
        self.assertEqual((first["ndef_status"], first["content"]), ("read_failed", None))
        self.assertEqual((second["ndef_status"], second["content"]["spool_id"]), ("ok", 12))
        await asyncio.sleep(0.1)
        self.assertEqual(self.scripts(), ["SET_NEXT_SPOOL_ID SPOOL_ID=12"])
        self.device.emit({"event": "gone", "uid": "04AA"})
        await self.mr.next_event("gone")
        self.assertNotIn("04AA", self.service.lookups)

    async def test_a_spool_known_by_its_uid_is_sent_once(self):
        first = await self.read_in_two_goes(spoolman_match)
        self.assertEqual((first["ndef_status"], first["spoolman"]["matched_spool_id"]), ("read_failed", 12))
        await asyncio.sleep(0.2)
        self.assertTrue(self.mr.events.empty())
        self.assertEqual(self.scripts(), ["SET_NEXT_SPOOL_ID SPOOL_ID=12"])
        now = (await self.mr.request("status", {}))["result"]["tags"][-1]
        self.assertEqual((now["uid"], now["ndef_status"], now["content"]["spool_id"]), ("04AA", "ok", 12))

    async def test_unreadable_contents_still_count_as_a_tag(self):
        await self.start()
        await self.mr.next_event("tag")
        deep = tags.Record(2, tags.OPENPRINTTAG_MIME.encode(), b"\x81" * 5000 + b"\x00")
        for n, ndef in enumerate(("D101", "D1", tags.encode_ndef([deep]).hex())):
            uid = f"04FFFF0000000{n}"
            self.device.tags[uid] = ndef
            with self.assertLogs(tophat_nfc.LOG, "WARNING") if n < 2 else contextlib.nullcontext():
                self.device.tag(uid)
                tag = await self.mr.next_event("tag")
            self.assertEqual(tag["uid"], uid)
            self.assertEqual(tag["spoolman"]["matched_spool_id"], 12)
            if n < 2:
                self.assertEqual((tag["ndef_status"], tag["content"]), ("parse_failed", None))

    async def test_contents_that_cannot_be_sent(self):
        await self.start()
        await self.mr.next_event("tag")
        with mock.patch.object(tags, "content", return_value={"format": "openprinttag", "x": [b"raw"]}), \
                self.assertLogs(tophat_nfc.LOG, "WARNING"):
            self.device.tag(UID)
            tag = await self.mr.next_event("tag")
        self.assertEqual((tag["ndef_status"], tag["content"]), ("parse_failed", None))

    async def test_a_dead_reader_is_reported_once(self):
        await self.start()
        await self.mr.next_event("tag")
        with self.assertLogs(tophat_nfc.LOG, "WARNING") as log:
            for _ in range(5):
                self.device.emit({"event": "error", "error": "reader_fault", "detail": "resetting the PN5180"})
            self.device.emit({"event": "error", "error": "bad_command", "detail": "not JSON"})
            self.assertEqual((await self.mr.next_event("reader_error"))["error"], "reader_fault")
            self.assertEqual((await self.mr.next_event("reader_error"))["error"], "bad_command")
        self.assertEqual(len(log.output), 2)

    async def test_gcode_when_idle(self):
        await self.start(gcode="SET_NEXT_SPOOL_ID SPOOL_ID={spool_id}")
        await self.mr.next_event("tag")
        for _ in range(50):
            scripts = [c["params"]["script"] for c in self.mr.calls if c["method"] == "printer.gcode.script"]
            if scripts:
                break
            await asyncio.sleep(0.02)
        self.assertEqual(scripts, ["SET_NEXT_SPOOL_ID SPOOL_ID=12"])

    async def test_no_gcode_while_printing(self):
        await self.start(gcode="SET_NEXT_SPOOL_ID SPOOL_ID={spool_id}", state="printing")
        await self.mr.next_event("tag")
        await asyncio.sleep(0.2)
        self.assertFalse([c for c in self.mr.calls if c["method"] == "printer.gcode.script"])

    async def test_write_uri(self):
        await self.start()
        await self.mr.next_event("tag")
        r = await self.mr.request("write", {"uri": "web+spoolman:s-31"})
        self.assertEqual(r["result"], {"ok": True, "uid": UID, "error": None})
        sent = next(c for c in self.device.received if c["cmd"] == "write")
        [rec] = tags.parse_ndef(bytes.fromhex(sent["ndef"]))
        self.assertEqual(rec.uri, "web+spoolman:s-31")
        self.assertEqual(sent["timeout"], 15)
        tag = await self.mr.next_event("tag")
        self.assertEqual(tag["content"], {"format": "spoolman_link", "spool_id": 31})

    async def test_bad_write_is_an_error(self):
        await self.start()
        r = await self.mr.request("write", {"ndef": "zz"})
        self.assertIn("error", r)
        r = await self.mr.request("nonsense", {})
        self.assertIn("unknown method", r["error"]["message"])

    async def test_unplug(self):
        await self.start()
        await self.mr.next_event("tag")
        self.device.unplug()
        self.assertEqual(await self.mr.next_event("gone"), {"uid": UID})
        state = await self.mr.next_event("reader")
        while state["connected"]:
            state = await self.mr.next_event("reader")
        self.assertFalse(state["connected"])


class PretendTest(unittest.IsolatedAsyncioTestCase):
    """`serial: pretend`: no USB device, tags come from pretend_tap requests."""

    async def asyncSetUp(self):
        self.mr = FakeMoonraker(spoolman_match)
        port = await self.mr.start()
        s = tophat_nfc.Settings(None)
        s.serial = "pretend"
        self.service = tophat_nfc.Service(s, connector=lambda: asyncio.open_connection("127.0.0.1", port))
        self.task = asyncio.ensure_future(self.service.run())
        await asyncio.wait_for(self.mr.identified.wait(), 5)
        state = await self.mr.next_event("reader")
        while not state["connected"]:
            state = await self.mr.next_event("reader")
        self.assertEqual(state["port"], "pretend")

    async def asyncTearDown(self):
        self.task.cancel()
        try:
            await self.task
        except asyncio.CancelledError:
            pass
        self.mr.server.close()

    async def test_tap_write_remove(self):
        r = await self.mr.request("pretend_tap", {"uid": "04:aa:bb:cc:dd:ee:ff", "uri": LINK})
        self.assertEqual(r["result"], {"ok": True, "uid": "04AABBCCDDEEFF"})
        tag = await self.mr.next_event("tag")
        self.assertEqual((tag["uid"], tag["type"]), ("04AABBCCDDEEFF", "ntag215"))
        self.assertEqual(tag["content"]["spool_id"], 12)
        r = await self.mr.request("write", {"uri": "web+spoolman:s-31"})
        self.assertTrue(r["result"]["ok"])
        tag = await self.mr.next_event("tag")
        self.assertEqual(tag["content"], {"format": "spoolman_link", "spool_id": 31})
        await self.mr.request("pretend_remove", {})
        self.assertEqual(await self.mr.next_event("gone"), {"uid": "04AABBCCDDEEFF"})
        r = await self.mr.request("write", {"text": "x", "timeout": 1})
        self.assertEqual(r["result"]["error"], "no_tag")

    async def test_blank_and_iso15693(self):
        r = await self.mr.request("pretend_tap", {"uid": "E0040150AABBCCDD"})
        tag = await self.mr.next_event("tag")
        self.assertEqual((tag["tech"], tag["type"], tag["ndef_status"], tag["content"]), ("nfc-v", "icode_slix2", "empty", None))
        r = await self.mr.request("pretend_tap", {"uid": "nothex"})
        self.assertIn("error", r)

    async def test_only_in_pretend_mode(self):
        s = tophat_nfc.Settings(None)
        self.assertNotIn("pretend_tap", tophat_nfc.Service(s).moonraker.handlers)


if __name__ == "__main__":
    unittest.main()
