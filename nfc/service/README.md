# Reader service (Pi)

Runs on the printer's board, next to Moonraker. It connects the reader on USB ([firmware](../firmware/README.md)) to Moonraker, so the dashboard and every other Moonraker client hear about each tag held against the reader.

**Status:** running on one printer (Raspberry Pi 4, Raspberry Pi OS Bullseye, Python 3.9) with a real reader and an NTAG215 tag. OpenPrintTag (ICODE SLIX2) has only been tested with made-up tags.

Plain Python 3.9 or newer, no packages to install.

## What happens when a tag is held against the reader

1. The reader sends the tag's serial number (UID) and contents.
2. The service reads what the tag says about itself (see below).
3. It asks Spoolman, through Moonraker, which spool the tag belongs to (Spoolman 0.27 or newer). Spoolman links tags to spools by their UID, so any tag works, even one that can't be written. Spoolman also decodes OpenPrintTag itself.
4. It sends one `tag` event with all of that to every Moonraker client.
5. If `on_spool_gcode` is set and a spool is known, it runs that G-code. By default not while printing or paused.

What a tag can say about itself:

| On the tag | Found as |
|---|---|
| A link that runs `SET_NEXT_SPOOL_ID ... SPOOL_ID=<id>` | `"format": "spool_id_link"`, `spool_id` |
| `web+spoolman:s-<id>` or `web+spoolman:f-<id>` | `"format": "spoolman_link"`, `spool_id` or `filament_id` |
| nfc2klipper text, `SPOOL:<id>` / `FILAMENT:<id>` | `"format": "nfc2klipper"` |
| OpenSpool JSON | `"format": "openspool"`, material, brand, color, temperatures |
| OpenPrintTag (Prusa) | `"format": "openprinttag"`, material, name, brand, color, weights, temperatures |

## Install

On the printer's board, from the folder the tophat repo is cloned into:

```bash
~/voron-ultrawide/nfc/service/install.sh
```

It writes `tophat-nfc.conf` to the printer's config folder (only if there isn't one yet) and starts the `tophat-nfc` service. Where the dashboard is installed, the service restarts with it, so updating the dashboard in Mainsail updates the reader service too.

```bash
journalctl -u tophat-nfc -f              # watch it
~/voron-ultrawide/nfc/service/uninstall.sh
```

## Settings

`tophat-nfc.conf` in the printer's config folder, `[nfc]` section. Restart the service after a change.

| Setting | Default | |
|---|---|---|
| `serial` | `auto` | The reader's port. `auto` tries Espressif USB devices only (`/dev/serial/by-id/*Espressif*`), never Klipper's boards. `pretend` runs without a reader (below) |
| `moonraker_socket` | `~/printer_data/comms/moonraker.sock` | Moonraker's socket. `install.sh` fills it in when the data folder has another name. With several printers on one board it takes the first: check that it is the one with the reader |
| `spoolman` | `yes` | Look up every tag in Spoolman |
| `reader_id` | the board's hostname | How the reader shows up in Spoolman |
| `reader_name` | `Tophat NFC reader` | |
| `on_spool_gcode` | empty | G-code to run when a tag names a spool. `{spool_id}` and `{uid}` are filled in. For example `SET_NEXT_SPOOL_ID SPOOL_ID={spool_id}` |
| `gcode_while_printing` | `no` | Also run it while printing or paused |

## For clients (the dashboard)

The service is a Moonraker agent called `tophat-nfc`.

### Events

They arrive as `notify_agent_event`, with `{"agent": "tophat-nfc", "event": ..., "data": ...}`.

| Event | Data |
|---|---|
| `reader` | `{"connected": true, "port": "...", "firmware": "0.1.1", "reader": true, "reader_firmware": "3.6"}` |
| `tag` | See below |
| `gone` | `{"uid": "..."}`: the tag was taken away |
| `several` | `{"count": 2}`: more than one tag against the reader |
| `written` | `{"id": 3, "ok": true, "uid": "..."}`, or `ok` false with an `error` |
| `reader_error` | `{"error": "...", "detail": "..."}` |

A `tag` event:

```json
{
  "uid": "04A1B2C3D4E5F6", "tech": "nfc-a", "type": "ntag215", "ndef_status": "ok", "time": 1766250000.0,
  "records": [{"kind": "uri", "value": "http://voron.local:7125/printer/gcode/script?script=SET_NEXT_SPOOL_ID%20SPOOL_ID=12"}],
  "content": {"format": "spool_id_link", "spool_id": 12},
  "spoolman": {"matched_spool_id": 12, "spool": {"id": 12, "...": "..."}, "matched_filament_id": null, "filament": null, "decoded": null}
}
```

- `ndef_status` is `read_failed` when the tag moved before its contents could be read. The reader keeps trying while the tag stays, and a second `tag` event follows once it worked, unless the first one already had the spool.
- `content` is what the tag says about itself, or `null`.
- `spoolman` is Spoolman's answer: the linked spool or filament, and `decoded` for tags Spoolman can read (OpenPrintTag). It is `{"error": "..."}` when Spoolman can't be reached, and `null` with `spoolman: no`.
- A tag Spoolman doesn't know yet can be linked with Spoolman's `POST /v1/spool/<id>/tag` (through `server.spoolman.proxy`), then `rescan` to see the match.

### Requests

`server.extensions.request` with `"agent": "tophat-nfc"`:

| Method | Arguments | Answer |
|---|---|---|
| `status` | | `{"version": "...", "reader": {...}, "tags": [the tag events of the tags on the reader now]}` |
| `rescan` | | `{"ok": true}`. Every tag on the reader is read, looked up and sent again |
| `write` | `uri`, `text` or `ndef` (hex), optional `uid`, `timeout` (s, default 15, at most 60) | Waits for the write: `{"ok": true, "uid": "..."}` or `{"ok": false, "error": "timeout"}` |
| `cancel` | | `{"ok": true}`. Stops a write that is waiting for a tag |

### Without a reader

With `serial: pretend` the service runs without a reader and two more requests "hold" a tag to it, so the dashboard can be tried before the reader is built:

| Method | Arguments | |
|---|---|---|
| `pretend_tap` | `uid` (hex; made up if left out), and optionally `uri`, `text` or `ndef` (hex) for what is on the tag | One tag at a time, as on the real reader. A UID starting with `E0` is an ISO 15693 tag |
| `pretend_remove` | | Takes it away |

From any computer on the network:

```bash
curl -X POST http://<printer>:7125/server/extensions/request -H 'Content-Type: application/json' \
  -d '{"agent": "tophat-nfc", "method": "pretend_tap", "arguments": {"uid": "04A1B2C3D4E5F6"}}'
```

## Tests

```bash
cd nfc/service
python -m unittest
```
