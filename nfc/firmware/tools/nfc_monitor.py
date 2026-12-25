#!/usr/bin/env python3
"""Talk to the tophat NFC reader by hand, for bring-up and testing.

Prints every message from the reader, decoding NDEF URI and text records, and sends commands typed at
the prompt:

    hello            ask the reader who it is
    rescan           report the tags in the field again
    uri <text>       write one URI record to the next tag held against the reader
    text <text>      write one text record (language "en")
    cancel           stop waiting for a tag to write

Needs pyserial (pip install pyserial). Usage: python nfc_monitor.py <port>
Port: /dev/serial/by-id/usb-Espressif_USB_JTAG_serial_debug_unit_... or COM5. On a printer's Pi, /dev/ttyACM0 can be the mainboard.
"""

import json
import sys
import threading

import serial

URI_PREFIXES = ["", "http://www.", "https://www.", "http://", "https://", "tel:", "mailto:"]


def record(tnf, rtype, payload):
    """One short NDEF record, alone in its message (MB and ME set)."""
    if len(payload) > 255:
        raise ValueError("payload too long for a short record")
    return bytes([0xD0 | tnf, len(rtype), len(payload)]) + rtype + payload


def uri_record(uri):
    code = max((i for i, p in enumerate(URI_PREFIXES) if p and uri.startswith(p)), key=lambda i: len(URI_PREFIXES[i]), default=0)
    return record(1, b"U", bytes([code]) + uri[len(URI_PREFIXES[code]):].encode())


def text_record(text, lang="en"):
    return record(1, b"T", bytes([len(lang)]) + lang.encode() + text.encode())


def records(data):
    """Splits an NDEF message into (tnf, type, payload). Enough for reading what the reader reports."""
    i, out = 0, []
    while i < len(data):
        h = data[i]
        short, has_id, tnf = h & 0x10, h & 0x08, h & 0x07
        tlen = data[i + 1]
        if short:
            plen, i = data[i + 2], i + 3
        else:
            plen, i = int.from_bytes(data[i + 2:i + 6], "big"), i + 6
        idlen = data[i] if has_id else 0
        i += 1 if has_id else 0
        rtype = data[i:i + tlen]
        i += tlen + idlen
        out.append((tnf, rtype, data[i:i + plen]))
        i += plen
    return out


def describe(ndef_hex):
    parts = []
    for tnf, rtype, payload in records(bytes.fromhex(ndef_hex)):
        if tnf == 1 and rtype == b"U":
            prefix = URI_PREFIXES[payload[0]] if payload[0] < len(URI_PREFIXES) else ""
            parts.append("URI " + prefix + payload[1:].decode(errors="replace"))
        elif tnf == 1 and rtype == b"T":
            n = payload[0] & 0x3F
            parts.append("text " + payload[1 + n:].decode(errors="replace"))
        else:
            parts.append(f"record tnf={tnf} type={rtype.decode(errors='replace')} {len(payload)} bytes")
    return "; ".join(parts)


def reader(port):
    for raw in port:
        line = raw.decode(errors="replace").strip()
        try:
            msg = json.loads(line)
        except ValueError:
            print("  (not JSON)", line)
            continue
        print("<", line)
        if msg.get("event") == "tag" and msg.get("ndef"):
            try:
                print("  =", describe(msg["ndef"]))
            except (IndexError, ValueError):
                print("  = NDEF that this tool can't split")


def main():
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    port = serial.Serial(sys.argv[1], 115200, timeout=None)
    threading.Thread(target=reader, args=(port,), daemon=True).start()
    n = 0
    send = lambda obj: port.write((json.dumps(obj) + "\n").encode())
    send({"cmd": "hello", "id": 0})
    for line in sys.stdin:
        word, _, rest = line.strip().partition(" ")
        n += 1
        if word in ("hello", "rescan", "cancel"):
            send({"cmd": word, "id": n})
        elif word in ("uri", "text") and rest:
            rec = uri_record(rest) if word == "uri" else text_record(rest)
            send({"cmd": "write", "id": n, "ndef": rec.hex().upper(), "timeout": 20})
            print("  hold a tag against the reader")
        elif word:
            print("  commands: hello, rescan, uri <text>, text <text>, cancel")


if __name__ == "__main__":
    main()
