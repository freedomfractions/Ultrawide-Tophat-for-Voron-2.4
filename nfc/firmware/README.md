# Reader firmware

Runs on the XIAO ESP32-S3 and drives the PN5180 (wiring in [../README.md](../README.md)). It reports every tag held against the reader to the Pi over USB and writes tags when the Pi asks.

The firmware does not decide what a tag means. It sends the tag's NDEF message as it is, and the Pi works out which spool it is, so a new tag format only needs a change on the Pi.

**Status:** running on one XIAO ESP32-S3 Sense with a PN5180 (its firmware 4.0), reading NTAG215 tags. Writing tags and ISO 15693 tags have not been tried on real hardware yet.

## Flash it

`tophat-nfc-firmware-0.1.0.bin` in the [v1.1.0 release](https://github.com/freedomfractions/Ultrawide-Tophat-for-Voron-2.4/releases/tag/v1.1.0) is ready to flash, with nothing to build. Do it before the reader goes into the tray, where it covers the XIAO's buttons.

1. Plug the XIAO into a computer. If it doesn't show up, hold BOOT while plugging it in.
2. Open [Espressif's web flasher](https://espressif.github.io/esptool-js/) in Chrome or Edge, press **Connect** and pick the XIAO.
3. Set the flash address to `0x0`, choose the file and press **Program**.
4. Unplug the XIAO and plug it back in.

Or from the printer's Pi, over the reader's own USB cable, while nothing is printing. Updating a reader this way needs no button, so it can stay in the wall:

```bash
sudo systemctl stop tophat-nfc      # only if the reader's service is already installed
python3 -m venv ~/esptool && ~/esptool/bin/pip install esptool
curl -LO https://github.com/freedomfractions/Ultrawide-Tophat-for-Voron-2.4/releases/download/v1.1.0/tophat-nfc-firmware-0.1.0.bin
~/esptool/bin/python -m esptool --chip esp32s3 --port /dev/serial/by-id/usb-Espressif_USB_JTAG_serial_debug_unit_* write_flash 0x0 tophat-nfc-firmware-0.1.0.bin
sudo systemctl start tophat-nfc
```

**On the Pi, don't use `/dev/ttyACM0`.** It can be the printer's mainboard. The `/dev/serial/by-id/` path is always the XIAO.

## Build it yourself

You need ESP-IDF 5.0.4 or newer. The [pn5180 driver](https://components.espressif.com/components/jef-sure/pn5180) is fetched on the first build (`dependencies.lock` pins its version).

```bash
cd nfc/firmware
idf.py build
idf.py -p /dev/serial/by-id/usb-Espressif_USB_JTAG_serial_debug_unit_* flash      # COM5 or similar on Windows
```

The XIAO flashes over the same USB cable it uses to talk to the Pi. If it doesn't show up, hold BOOT while plugging it in.

## Try it

`tools/nfc_monitor.py` shows what the reader sends and lets you type commands (needs `pip install pyserial`):

```bash
python tools/nfc_monitor.py /dev/serial/by-id/usb-Espressif_USB_JTAG_serial_debug_unit_*      # COM5 or similar on Windows
```

Hold a tag against the reader and it prints the tag and its records. `uri <text>` or `text <text>` writes the next tag held against it.

## What it sends

USB shows up as a serial port (`/dev/serial/by-id/usb-Espressif_USB_JTAG_serial_debug_unit_...`). Both ways, each message is one JSON object on one line. A few lines that are not JSON can appear when the XIAO resets (its boot ROM); skip them. Log messages go to UART0 on D6/D7, never to USB.

### From the reader

| Message | When |
|---|---|
| `{"event":"hello","device":"tophat-nfc","firmware":"0.1.0","reader":true,"reader_firmware":"3.6"}` | At start-up, in answer to `hello`, and every 5 s while no PN5180 answers (`"reader":false`) |
| `{"event":"tag","uid":"04A1B2C3D4E5F6","tech":"nfc-a","type":"ntag215","size":540,"agc":312,"ndef_status":"ok","ndef":"D1014F55..."}` | A tag arrived. `ndef` is the whole NDEF message in hex, or `null` |
| `{"event":"gone","uid":"04A1B2C3D4E5F6"}` | That tag was taken away (missing for 3 passes, about half a second) |
| `{"event":"several","count":2}` | The number of tags in the field changed while more than one was there |
| `{"event":"written","id":7,"ok":true,"uid":"..."}` | A write finished. A `tag` event with the new content follows. On failure, `ok` is false and `error` says why |
| `{"reply":7,"ok":true}` | Answer to a command with `"id":7` |
| `{"event":"error","error":"reader_fault","detail":"..."}` | Something went wrong; the reader resets itself |

- `tech` is `nfc-a` (ISO 14443A: NTAG, MIFARE) or `nfc-v` (ISO 15693: ICODE SLIX2, OpenPrintTag).
- `ndef_status` is `ok`, `no_ndef` (a blank or unformatted tag), `unsupported`, `access_denied`, `parse_failed` or `read_failed`.
- After `read_failed` the reader keeps trying while the tag stays. Once it can read the contents, it sends the `tag` event again, with `"again":true`.
- `agc` is the signal level: lower means closer.

### To the reader

| Command | What it does |
|---|---|
| `{"cmd":"hello","id":1}` | Answers with a `hello` event carrying the same `id` |
| `{"cmd":"rescan","id":2}` | Forgets the tags it has seen, so the ones still in the field are reported again. For the Pi after it restarts |
| `{"cmd":"write","id":3,"ndef":"D1014F55...","uid":"04A1B2C3D4E5F6","timeout":15}` | Writes this NDEF message (hex) to the next tag. `uid` is optional: with it, only that tag is written. Without it, the write waits until exactly one tag is in the field. `timeout` is in seconds, default 15 |
| `{"cmd":"cancel","id":4}` | Stops a write that is waiting for a tag |

A write is refused (`{"reply":3,"ok":false,"error":"..."}`) when the NDEF is not hex, no reader is connected, or another write is already waiting. Once accepted, a `written` event always follows: written, failed, cancelled, or `timeout`. A write that timed out with two tags in the field ends with `several_tags`.

Tags must already be NDEF formatted: NTAG and ICODE tags come that way. The driver can't format a blank tag or write MIFARE Classic.

## Settings in the code

At the top of `main/main.c`: the pins, the time between looks (150 ms), how many missed looks count as gone (3), and the default write timeout.
