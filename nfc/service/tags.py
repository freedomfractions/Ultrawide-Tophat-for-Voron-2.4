"""What is on a spool tag: NDEF records, and the spool formats found in them.

Plain Python 3.9, no packages. The reader firmware sends a tag's whole NDEF message; this module
splits it into records and recognises:

- links that run SET_NEXT_SPOOL_ID ... SPOOL_ID=<id> (written by hand for phone tapping)
- Spoolman links, web+spoolman:s-<id> and web+spoolman:f-<id>
- nfc2klipper text records, SPOOL:<id> / FILAMENT:<id>
- OpenSpool (application/json, "protocol": "openspool")
- OpenPrintTag (application/vnd.openprinttag, CBOR)
"""

import base64
import json
import re
import struct

URI_PREFIXES = [
    "", "http://www.", "https://www.", "http://", "https://", "tel:", "mailto:",
    "ftp://anonymous:anonymous@", "ftp://ftp.", "ftps://", "sftp://", "smb://", "nfs://", "ftp://",
    "dav://", "news:", "telnet://", "imap:", "rtsp://", "urn:", "pop:", "sip:", "sips:", "tftp:",
    "btspp://", "btl2cap://", "btgoep://", "tcpobex://", "irdaobex://", "file://", "urn:epc:id:",
    "urn:epc:tag:", "urn:epc:pat:", "urn:epc:raw:", "urn:epc:", "urn:nfc:",
]

TNF_WELL_KNOWN, TNF_MIME, TNF_URI, TNF_EXTERNAL = 1, 2, 3, 4

OPENPRINTTAG_MIME = "application/vnd.openprinttag"

# OpenPrintTag material_type (main field 9), from the specification's material_type_enum.yaml.
OPT_MATERIALS = [
    "PLA", "PETG", "TPU", "ABS", "ASA", "PC", "PCTG", "PP", "PA6", "PA11", "PA12", "PA66", "CPE",
    "TPE", "HIPS", "PHA", "PET", "PEI", "PBT", "PVB", "PVA", "PEKK", "PEEK", "BVOH", "TPC", "PPS",
    "PPSU", "PVC", "PEBA", "PVDF", "PPA", "PCL", "PES", "PMMA", "POM", "PPE", "PS", "PSU", "TPI",
    "SBS", "OBC", "EVA", "PA612",
]

# OpenPrintTag main fields we pass on, by key (main_fields.yaml).
OPT_MAIN = {
    4: "gtin", 8: "material_class", 9: "material", 10: "name", 11: "brand", 16: "nominal_weight",
    17: "weight", 18: "spool_weight", 19: "color_hex", 29: "density", 30: "diameter",
    34: "min_print_temp", 35: "max_print_temp", 36: "preheat_temp", 37: "min_bed_temp",
    38: "max_bed_temp", 41: "chamber_temp", 52: "material_abbreviation", 57: "drying_temp",
    58: "drying_time",
}
OPT_AUX = {0: "consumed_weight", 4: "storage_location"}


class Record:
    def __init__(self, tnf, rtype, payload, rid=b""):
        self.tnf, self.type, self.payload, self.id = tnf, rtype, payload, rid

    @property
    def uri(self):
        if self.tnf == TNF_WELL_KNOWN and self.type == b"U" and self.payload:
            code = self.payload[0]
            prefix = URI_PREFIXES[code] if code < len(URI_PREFIXES) else ""
            return prefix + self.payload[1:].decode("utf-8", "replace")
        if self.tnf == TNF_URI:
            return self.payload.decode("utf-8", "replace")
        return None

    @property
    def text(self):
        if self.tnf == TNF_WELL_KNOWN and self.type == b"T" and self.payload:
            status = self.payload[0]
            n = status & 0x3F
            codec = "utf-16" if status & 0x80 else "utf-8"
            return self.payload[1 + n:].decode(codec, "replace")
        return None

    @property
    def mime(self):
        return self.type.decode("ascii", "replace").lower() if self.tnf == TNF_MIME else None

    def describe(self):
        """A short, JSON-friendly summary for the dashboard."""
        if self.uri is not None:
            return {"kind": "uri", "value": self.uri}
        if self.text is not None:
            return {"kind": "text", "value": self.text}
        if self.mime is not None:
            return {"kind": "mime", "type": self.mime, "size": len(self.payload)}
        return {"kind": "other", "tnf": self.tnf, "type": self.type.decode("ascii", "replace"), "size": len(self.payload)}


# ----------------------------------------------------------------------------------------------
# NDEF messages


def parse_ndef(data):
    """Splits an NDEF message into records. Chunked records are joined. Raises ValueError."""
    out, i, chunk = [], 0, None
    while i < len(data):
        h = data[i]
        mb, me, cf, sr, il, tnf = h & 0x80, h & 0x40, h & 0x20, h & 0x10, h & 0x08, h & 0x07
        if i + 2 > len(data):
            raise ValueError("record header cut short")
        tlen = data[i + 1]
        i += 2
        if sr:
            if i >= len(data):
                raise ValueError("record length cut short")
            plen = data[i]
            i += 1
        else:
            if i + 4 > len(data):
                raise ValueError("record length cut short")
            plen = struct.unpack(">I", data[i:i + 4])[0]
            i += 4
        idlen = 0
        if il:
            if i >= len(data):
                raise ValueError("record id cut short")
            idlen = data[i]
            i += 1
        rtype, rid = data[i:i + tlen], data[i + tlen:i + tlen + idlen]
        i += tlen + idlen
        payload = data[i:i + plen]
        if len(payload) != plen:
            raise ValueError("record payload cut short")
        i += plen
        if chunk is not None:  # a middle or last chunk
            chunk.payload += payload
            if not cf:
                out.append(chunk)
                chunk = None
        elif cf:
            chunk = Record(tnf, rtype, bytes(payload), rid)
        else:
            out.append(Record(tnf, rtype, payload, rid))
        if me:
            break
    if chunk is not None:
        raise ValueError("chunked record never ended")
    return out


def encode_ndef(records):
    """One NDEF message from Records."""
    out = b""
    for n, r in enumerate(records):
        h = (0x80 if n == 0 else 0) | (0x40 if n == len(records) - 1 else 0) | r.tnf
        short = len(r.payload) < 256
        h |= 0x10 if short else 0
        h |= 0x08 if r.id else 0
        out += bytes([h, len(r.type)])
        out += bytes([len(r.payload)]) if short else struct.pack(">I", len(r.payload))
        out += bytes([len(r.id)]) if r.id else b""
        out += r.type + r.id + r.payload
    return out


def uri_record(uri):
    code = 0
    for n, p in enumerate(URI_PREFIXES):
        if p and uri.startswith(p) and len(p) > len(URI_PREFIXES[code]):
            code = n
    return Record(TNF_WELL_KNOWN, b"U", bytes([code]) + uri[len(URI_PREFIXES[code]):].encode())


def text_record(text, lang="en"):
    return Record(TNF_WELL_KNOWN, b"T", bytes([len(lang)]) + lang.encode() + text.encode())


def tag_memory(ndef, tech):
    """The NDEF message as it sits in tag memory: capability container, NDEF TLV, terminator.

    Spoolman's OpenPrintTag decoder reads this layout, not the bare message. The container is
    the NFC-V one (ISO 15693), which is where OpenPrintTag tags live.
    """
    size = min(255, (len(ndef) + 12) // 8)
    cc = bytes([0xE1, 0x40, size, 0x00]) if tech == "nfc-v" else bytes([0xE1, 0x10, size, 0x00])
    length = bytes([len(ndef)]) if len(ndef) < 255 else b"\xff" + struct.pack(">H", len(ndef))
    return cc + b"\x03" + length + ndef + b"\xfe"


# ----------------------------------------------------------------------------------------------
# CBOR, as much as OpenPrintTag needs


class _Cbor:
    def __init__(self, data):
        self.d, self.i = data, 0

    def _take(self, n):
        if self.i + n > len(self.d):
            raise ValueError("CBOR cut short")
        b = self.d[self.i:self.i + n]
        self.i += n
        return b

    def _arg(self, info):
        if info < 24:
            return info
        if info in (24, 25, 26, 27):
            n = 1 << (info - 24)
            return int.from_bytes(self._take(n), "big")
        if info == 31:
            return None  # indefinite length
        raise ValueError("bad CBOR length")

    def item(self):
        b = self._take(1)[0]
        major, info = b >> 5, b & 31
        if major == 7:
            if info == 20:
                return False
            if info == 21:
                return True
            if info in (22, 23):
                return None
            if info == 25:
                return _half(self._take(2))
            if info == 26:
                return struct.unpack(">f", self._take(4))[0]
            if info == 27:
                return struct.unpack(">d", self._take(8))[0]
            if info == 31:
                raise _Break()
            return self._arg(info)
        n = self._arg(info)
        if major == 0:
            return n
        if major == 1:
            return -1 - n
        if major in (2, 3):
            if n is None:
                parts = []
                while True:
                    try:
                        parts.append(self.item())
                    except _Break:
                        break
                raw = b"".join(p if isinstance(p, bytes) else p.encode() for p in parts)
            else:
                raw = self._take(n)
            return raw if major == 2 else raw.decode("utf-8", "replace")
        if major == 4:
            return self._many(n, lambda: self.item())
        if major == 5:
            out = {}
            for k, v in self._many(n, lambda: (self.item(), self.item())):
                out[k] = v
            return out
        if major == 6:
            return self.item()  # a tag: keep the value
        raise ValueError("bad CBOR")

    def _many(self, n, read):
        out = []
        if n is None:
            while True:
                try:
                    out.append(read())
                except _Break:
                    return out
        for _ in range(n):
            out.append(read())
        return out


class _Break(ValueError):
    """The end of an indefinite-length item; a ValueError when it turns up anywhere else."""


def _half(b):
    h = int.from_bytes(b, "big")
    exp, frac = (h >> 10) & 31, h & 1023
    val = frac * 2 ** -24 if exp == 0 else float("inf") if exp == 31 else (frac + 1024) * 2 ** (exp - 25)
    return -val if h & 0x8000 else val


def cbor_load(data, offset=0):
    """Decodes one CBOR item at offset. Returns (item, offset after it)."""
    c = _Cbor(data)
    c.i = offset
    return c.item(), c.i


def openprinttag(payload):
    """The fields of an OpenPrintTag record payload, with readable names."""
    meta, end = cbor_load(payload)
    if not isinstance(meta, dict):
        raise ValueError("OpenPrintTag meta is not a map")
    main_at = meta.get(0, end)
    main, _ = cbor_load(payload, main_at)
    aux = {}
    if 2 in meta:
        aux, _ = cbor_load(payload, meta[2])
    out = {}
    for key, name in OPT_MAIN.items():
        if key in main:
            out[name] = main[key]
    for key, name in OPT_AUX.items():
        if isinstance(aux, dict) and key in aux:
            out[name] = aux[key]
    if isinstance(out.get("material"), int):
        m = out["material"]
        out["material"] = OPT_MATERIALS[m] if 0 <= m < len(OPT_MATERIALS) else None
    if "material_abbreviation" in out and not out.get("material"):
        out["material"] = out["material_abbreviation"]
    out.pop("material_abbreviation", None)
    if isinstance(out.get("material_class"), int):
        out["material_class"] = {0: "FFF", 1: "SLA"}.get(out["material_class"])
    if isinstance(out.get("color_hex"), bytes):
        out["color_hex"] = out["color_hex"][:3].hex().upper()
    if "weight" not in out and "nominal_weight" in out:
        out["weight"] = out["nominal_weight"]
    out.pop("nominal_weight", None)
    if "weight" in out and "consumed_weight" in out:
        out["remaining_weight"] = max(0, out["weight"] - out["consumed_weight"])
    if isinstance(out.get("gtin"), int):
        out["gtin"] = str(out["gtin"])
    return {k: v for k, v in out.items() if not isinstance(v, bytes)}


# ----------------------------------------------------------------------------------------------
# What the tag says about the spool

_SPOOL_ID = re.compile(r"SPOOL_ID(?:=|%3D)(\d+)", re.I)
_SPOOLMAN = re.compile(r"^web\+spoolman:([sf])-(\d+)", re.I)
_NFC2KLIPPER = re.compile(r"^\s*(SPOOL|FILAMENT)\s*:\s*(\d+)\s*$", re.I | re.M)


def content(records):
    """The spool information on the tag itself, or None.

    Returns {"format": ..., "spool_id": ..., "filament_id": ..., plus material fields}.
    """
    for r in records:
        uri = r.uri
        if uri:
            m = _SPOOLMAN.match(uri)
            if m:
                key = "spool_id" if m.group(1).lower() == "s" else "filament_id"
                return {"format": "spoolman_link", key: int(m.group(2))}
            m = _SPOOL_ID.search(uri)
            if m:
                return {"format": "spool_id_link", "spool_id": int(m.group(1))}
        text = r.text
        if text:
            found = {m.group(1).upper(): int(m.group(2)) for m in _NFC2KLIPPER.finditer(text)}
            if found:
                out = {"format": "nfc2klipper"}
                if "SPOOL" in found:
                    out["spool_id"] = found["SPOOL"]
                if "FILAMENT" in found:
                    out["filament_id"] = found["FILAMENT"]
                return out
        if r.mime == OPENPRINTTAG_MIME:
            try:
                return dict(format="openprinttag", **openprinttag(r.payload))
            except (ValueError, IndexError, TypeError, KeyError):
                return {"format": "openprinttag", "error": "unreadable"}
        if r.mime == "application/json":
            try:
                j = json.loads(r.payload.decode("utf-8"))
            except ValueError:
                continue
            if isinstance(j, dict) and str(j.get("protocol", "")).lower() == "openspool":
                out = {"format": "openspool"}
                for src, dst in (("type", "material"), ("brand", "brand"), ("color_hex", "color_hex")):
                    if j.get(src):
                        out[dst] = str(j[src])
                for src, dst in (("min_temp", "min_print_temp"), ("max_temp", "max_print_temp")):
                    try:
                        out[dst] = int(float(j[src]))
                    except (KeyError, TypeError, ValueError):
                        pass
                if "color_hex" in out:
                    out["color_hex"] = out["color_hex"].lstrip("#").upper()
                return out
    return None


def spoolman_format(tag, records):
    """The tag kind for Spoolman's tag/scan, and the payload it can decode (base64) or None."""
    for r in records:
        if r.mime == OPENPRINTTAG_MIME:
            mem = tag_memory(bytes.fromhex(tag["ndef"]), tag.get("tech"))
            return "openprinttag", base64.b64encode(mem).decode()
    kind = tag.get("type") or ""
    if kind.startswith("ntag") or kind.startswith("ultralight"):
        return "ntag", None
    return None, None
