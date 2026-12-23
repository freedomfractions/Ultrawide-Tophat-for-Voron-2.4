"""Tests for tags.py. Run: python -m unittest discover -s nfc/service"""

import base64
import json
import struct
import unittest

import tags


def cbor(v):
    """A small CBOR encoder, for building test tags."""
    def head(major, n):
        if n < 24:
            return bytes([major << 5 | n])
        if n < 256:
            return bytes([major << 5 | 24, n])
        if n < 65536:
            return bytes([major << 5 | 25]) + struct.pack(">H", n)
        if n < 2 ** 32:
            return bytes([major << 5 | 26]) + struct.pack(">I", n)
        return bytes([major << 5 | 27]) + struct.pack(">Q", n)
    if isinstance(v, bool):
        return b"\xf5" if v else b"\xf4"
    if isinstance(v, int):
        return head(0, v) if v >= 0 else head(1, -1 - v)
    if isinstance(v, float):
        return b"\xfb" + struct.pack(">d", v)
    if isinstance(v, bytes):
        return head(2, len(v)) + v
    if isinstance(v, str):
        b = v.encode()
        return head(3, len(b)) + b
    if isinstance(v, list):
        return head(4, len(v)) + b"".join(cbor(x) for x in v)
    if isinstance(v, dict):
        return head(5, len(v)) + b"".join(cbor(k) + cbor(x) for k, x in v.items())
    raise TypeError(v)


OPT_MAIN = {8: 0, 9: 3, 10: "Galaxy Black", 11: "Prusament", 16: 1000, 17: 1012.5,
            19: bytes([0x11, 0x22, 0xFF]), 34: 240, 35: 270, 38: 110, 4: 8594173670000}


def opt_record(main=OPT_MAIN, aux=None):
    if aux is None:
        payload = cbor({}) + cbor(main)
    else:
        meta_len = len(cbor({2: 100}))
        body = cbor(main)
        aux_at = meta_len + len(body)
        payload = cbor({2: aux_at}) + body + cbor(aux)
    return tags.Record(tags.TNF_MIME, tags.OPENPRINTTAG_MIME.encode(), payload)


class Ndef(unittest.TestCase):
    def test_uri_round_trip_with_prefix(self):
        uri = "http://voron.local:7125/printer/gcode/script?script=SET_NEXT_SPOOL_ID%20SPOOL_ID=5"
        rec = tags.uri_record(uri)
        self.assertEqual(rec.payload[0], 3)  # "http://"
        [back] = tags.parse_ndef(tags.encode_ndef([rec]))
        self.assertEqual(back.uri, uri)

    def test_long_record_and_several_records(self):
        recs = [tags.text_record("x" * 300), tags.uri_record("https://example.com/a")]
        back = tags.parse_ndef(tags.encode_ndef(recs))
        self.assertEqual(back[0].text, "x" * 300)
        self.assertEqual(back[1].uri, "https://example.com/a")

    def test_chunked_record_is_joined(self):
        # Two chunks of one text record: MB|CF|SR, then ME|SR with TNF unchanged (6).
        first = bytes([0x80 | 0x20 | 0x10 | 1, 1, 4]) + b"T" + b"\x02enA"
        last = bytes([0x40 | 0x10 | 6, 0, 2]) + b"BC"
        [rec] = tags.parse_ndef(first + last)
        self.assertEqual(rec.text, "ABC")

    def test_cut_short_raises(self):
        data = tags.encode_ndef([tags.text_record("hello")])
        with self.assertRaises(ValueError):
            tags.parse_ndef(data[:-2])
        for n in range(1, len(data)):
            with self.assertRaises(ValueError):
                tags.parse_ndef(data[:n])

    def test_describe(self):
        self.assertEqual(tags.uri_record("https://a.b").describe(), {"kind": "uri", "value": "https://a.b"})
        self.assertEqual(opt_record().describe()["kind"], "mime")


class Content(unittest.TestCase):
    def test_hand_written_spool_link(self):
        rec = tags.uri_record("http://voron.local:7125/printer/gcode/script?script=SET_NEXT_SPOOL_ID%20SPOOL_ID=12")
        self.assertEqual(tags.content([rec]), {"format": "spool_id_link", "spool_id": 12})

    def test_spoolman_links(self):
        self.assertEqual(tags.content([tags.uri_record("web+spoolman:s-7")]), {"format": "spoolman_link", "spool_id": 7})
        self.assertEqual(tags.content([tags.uri_record("web+spoolman:f-3")]), {"format": "spoolman_link", "filament_id": 3})

    def test_nfc2klipper(self):
        rec = tags.text_record("SPOOL:3\nFILAMENT:2\n")
        self.assertEqual(tags.content([rec]), {"format": "nfc2klipper", "spool_id": 3, "filament_id": 2})

    def test_openspool(self):
        body = {"protocol": "openspool", "version": "1.0", "type": "PLA", "color_hex": "#ffaabb",
                "brand": "Generic", "min_temp": "220", "max_temp": "240"}
        rec = tags.Record(tags.TNF_MIME, b"application/json", json.dumps(body).encode())
        self.assertEqual(tags.content([rec]), {"format": "openspool", "material": "PLA", "brand": "Generic",
                                               "color_hex": "FFAABB", "min_print_temp": 220, "max_print_temp": 240})

    def test_plain_json_is_not_a_spool(self):
        rec = tags.Record(tags.TNF_MIME, b"application/json", b'{"hello": 1}')
        self.assertIsNone(tags.content([rec]))

    def test_openprinttag(self):
        got = tags.content([opt_record()])
        self.assertEqual(got, {"format": "openprinttag", "gtin": "8594173670000", "material_class": "FFF",
                               "material": "ABS", "name": "Galaxy Black", "brand": "Prusament",
                               "weight": 1012.5, "color_hex": "1122FF", "min_print_temp": 240,
                               "max_print_temp": 270, "max_bed_temp": 110})

    def test_openprinttag_aux_gives_remaining(self):
        got = tags.content([opt_record(aux={0: 250.5})])
        self.assertEqual(got["consumed_weight"], 250.5)
        self.assertEqual(got["remaining_weight"], 762.0)

    def test_openprinttag_garbage(self):
        rec = tags.Record(tags.TNF_MIME, tags.OPENPRINTTAG_MIME.encode(), b"\xff\x00")
        self.assertEqual(tags.content([rec]), {"format": "openprinttag", "error": "unreadable"})

    def test_unknown(self):
        self.assertIsNone(tags.content([tags.uri_record("https://example.com")]))


class Cbor(unittest.TestCase):
    def test_values(self):
        for v in (0, 23, 24, 255, 256, 70000, 2 ** 40, -1, -500, "text", b"\x01\x02", [1, "a"], {1: {2: 3}}, True, 1.5):
            self.assertEqual(tags.cbor_load(cbor(v))[0], v)

    def test_half_float_and_indefinite(self):
        self.assertEqual(tags.cbor_load(bytes([0xF9, 0x3E, 0x00]))[0], 1.5)
        self.assertEqual(tags.cbor_load(bytes([0x9F, 0x01, 0x02, 0xFF]))[0], [1, 2])
        self.assertEqual(tags.cbor_load(bytes([0xBF, 0x01, 0x02, 0xFF]))[0], {1: 2})

    def test_cut_short(self):
        with self.assertRaises(ValueError):
            tags.cbor_load(cbor("hello")[:-1])


class Spoolman(unittest.TestCase):
    def test_openprinttag_goes_as_tag_memory(self):
        ndef = tags.encode_ndef([opt_record()])
        fmt, b64 = tags.spoolman_format({"ndef": ndef.hex(), "tech": "nfc-v", "type": "iso15693"}, tags.parse_ndef(ndef))
        mem = base64.b64decode(b64)
        self.assertEqual(fmt, "openprinttag")
        self.assertEqual(mem[:2], b"\xe1\x40")
        self.assertEqual(mem[4], 0x03)
        self.assertEqual(mem[5], len(ndef))
        self.assertEqual(mem[6:-1], ndef)
        self.assertEqual(mem[-1], 0xFE)

    def test_ntag(self):
        recs = [tags.uri_record("web+spoolman:s-1")]
        self.assertEqual(tags.spoolman_format({"type": "ntag215", "ndef": None}, recs), ("ntag", None))


if __name__ == "__main__":
    unittest.main()
