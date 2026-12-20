# NFC spool reader (in development)

An optional NFC reader built into the tophat's right side wall. Hold a spool's tag against the wall and the dashboard opens that spool from Spoolman: assign it to a lane, check what's left, or tag a new spool.

**Status:** on the `dev` branch. Wiring, firmware and Pi service are written and tested without the reader; the printed parts and the dashboard card are next. Nothing here is ready to build yet.

## How it fits together

```
spool tag ─► PN5180 reader ─SPI─► XIAO ESP32-S3 ─USB─► Pi (reader service) ─► Moonraker ─► dashboard card
                                                                                  └─► Spoolman (through Moonraker)
```

- **Reader:** a PN5180 module sits just under the outer face of a dedicated NFC side profile, behind an engraved NFC symbol. That face is the part's top surface as it prints.
- **XIAO ESP32-S3:** rides on the same carrier, right behind the reader, and runs the reader. It talks to the Pi over USB, the same cable that powers it.
- **USB:** plugs into the same USB hub as the screen's touch panel. The cable runs down the existing cable channel to the rear exit.
- **Pi:** a small service passes tag reads to the dashboard and writes tags when the dashboard asks. Spoolman is reached through Moonraker, so the dashboard never needs Spoolman's address.

## Why a PN5180

It reads both kinds of spool tag in use today:

| Tag | Radio standard | Who uses it |
|---|---|---|
| NTAG213/215/216 | ISO 14443A (NFC-A) | Stickers you write yourself, OpenSpool |
| ICODE SLIX2 | ISO 15693 (NFC-V) | Prusa's OpenPrintTag |

A PN532 (or an ACR122U USB reader) only reads the first kind.

## Parts

| Part | Qty | Notes |
|---|---|---|
| PN5180 NFC module (generic, SPI) | 1 | Sold as "PN5180 NFC RF Sensor ISO15693". About 69 x 37 mm; sizes differ between sellers, so the pocket is drawn from a measured board. |
| Seeed XIAO ESP32-S3 | 1 | The plain board. On a Sense board, take the camera / microSD board off. Its microSD sits on the same SPI pins. |
| USB-C cable | 1 | XIAO to the USB hub. Thin, about 4 mm, to share the cable channel. Long enough to reach the hub from the right side of the tophat. |
| Wire, 26-28 AWG silicone | 9 runs | Soldered, about 100 mm each. Not Dupont jumpers, which work loose on a printer. |
| NTAG215 stickers | a few | Most come NDEF-formatted. The reader can't format blank tags yet. |
| ICODE SLIX2 stickers | optional | Only to test OpenPrintTag reading without a Prusa spool. |

Keep metal away from the antenna (the large copper loop on the module): no screws, heat-set inserts or wires across it, and about 10 mm clear around it. Metal close to the loop shortens the read range. Hold the module with printed clips or nylon screws.

## Wiring

![Wiring between the PN5180 module and the XIAO ESP32-S3](images/wiring.svg)

| PN5180 pin | XIAO pin | ESP32-S3 GPIO | What it does |
|---|---|---|---|
| 5V | 5V | – | Power for the radio, straight from USB |
| 3.3V | 3V3 | – | Power for the logic. The XIAO's regulator gives up to 700 mA. |
| GND | GND | – | |
| SCK | D8 | GPIO7 | SPI clock |
| MISO | D9 | GPIO8 | SPI data, reader to XIAO |
| MOSI | D10 | GPIO9 | SPI data, XIAO to reader |
| NSS | D0 | GPIO1 | Chip select |
| BUSY | D1 | GPIO2 | Reader says it is busy |
| RST | D3 | GPIO4 | Reset |
| IRQ | D4 | GPIO5 | Optional; not used at first |
| GPIO, AUX, REQ | – | – | Leave unconnected |

- D8, D9 and D10 are the XIAO's own SPI pins.
- D2 (GPIO3) is skipped on purpose: it is a strapping pin on the ESP32-S3.
- D5, D6 and D7 stay free, for a status LED or buzzer later.
- The PN5180's logic runs at 3.3 V, the same as the XIAO, so no level shifter is needed.
- Pin names on PN5180 boards differ between sellers. Check the labels on your board against this table before soldering.

## Printed parts (to be designed)

- **NFC Profile:** a new right side profile piece, the same as the wired Profile (same joints, aprons and cable channels) plus a pocket for the reader. The pocket opens on the inner side, into the cable channel, so the USB cable joins the screen cables there.
- **Outer face:** solid over the antenna, thin enough to read through, and marked with an engraved NFC symbol where the tag goes. The engraving is shallow, so the plastic under it stays printable. Final thicknesses are set by a read-range test with the real module.
- **Carrier:** a printed plate that holds the PN5180 and the XIAO and screws into the pocket from behind, flush, pressing the reader up against the back of the face. Its screws and heat-set inserts sit at least 10 mm outside the antenna loop.
- The pocket and carrier are drawn from the module as measured, because PN5180 boards differ between sellers.

## Firmware

In [firmware/](firmware/README.md): it builds but hasn't run on hardware yet. The messages between the reader and the Pi are listed there.

- ESP-IDF 5.x with the [jef-sure/pn5180](https://components.espressif.com/components/jef-sure/pn5180) component (MIT). It finds ISO 14443A and ISO 15693 tags, reads NDEF from both, and writes NDEF to NTAG and ISO 15693 tags.
- The firmware sends each tag's NDEF message as it is. The Pi decides what it means, so new tag formats need no reflashing.

## Pi service

In [service/](service/README.md): plain Python, installed with one script. It hands every tag to Moonraker's clients and looks it up in Spoolman, which links tags to spools by their serial number (Spoolman 0.27 or newer). That works for any tag, even one that can't be written.

## Next

- The dashboard card: show a tag's spool, assign it to a lane, link a new tag to a spool in Spoolman.
- The printed NFC Profile and carrier, once the reader's board is measured.
