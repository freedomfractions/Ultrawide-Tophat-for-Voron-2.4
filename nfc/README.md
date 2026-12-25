# NFC spool reader

An optional NFC reader inside the tophat's right wall. Hold a spool's tag against the symbol and the dashboard opens that spool from Spoolman, ready to be the next one loaded.

**Status:** built and in use on a Voron 2.4 350. The cover sits flush, and NTAG215 spool tags read through it with everything screwed on. For the 350 tophat only.

![The right wall with the reader's cover](images/nfc-closed.png)

## How it fits together

```
spool tag ─► PN5180 reader ─SPI─► XIAO ESP32-S3 ─USB─► Pi (reader service) ─► Moonraker ─► dashboard card
                                                                                  └─► Spoolman (through Moonraker)
```

- **Reader:** a PN5180 module sits right behind a cover on the outside of the wall, with its antenna behind the NFC symbol.
- **XIAO ESP32-S3:** sits in the same tray, behind the reader, and runs it. It talks to the Pi over USB, the same cable that powers it.
- **USB:** plugs into the Pi, or the USB hub the touch panel is on. The cable runs down the existing cable channel to the rear exit.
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
| PN5180 NFC module (generic, SPI) | 1 | Sold as "PN5180 NFC RF Sensor ISO15693". Boards differ between sellers: the tray fits one up to about 70 x 39.5 mm. Solder the wires straight to the board, without pin headers. |
| Seeed XIAO ESP32-S3 | 1 | The plain board. On a Sense board, take the camera / microSD board off. Its microSD sits on the same SPI pins. |
| USB-C cable | 1 | XIAO to the USB hub. Thin, about 4 mm, to share the cable channel. Long enough to reach the hub from the right side of the tophat. |
| Wire, 26-28 AWG silicone | 9 runs | Soldered, about 100 mm each. Not Dupont jumpers, which work loose on a printer. |
| NTAG215 stickers | a few | Most come NDEF-formatted. The reader can't format blank tags yet. |
| M3 heat-set insert (M3x5x4) | 4 | For the cover. Already in the count of the [350](../docs/350.md) and [300](../docs/300.md) builds, unless you have the smooth walls |
| M3 x 8 socket head cap screw | 4 | Same |
| Zip tie, up to 3 mm wide | 1 | Holds the USB cable to the tray |
| ICODE SLIX2 stickers | optional | Only to test OpenPrintTag reading without a Prusa spool. |

Keep metal away from the antenna (the large copper loop on the module): no screws, heat-set inserts or wires across it, and about 10 mm clear around it. Metal close to the loop shortens the read range.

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

## Printed parts

The STLs and STEP files are on [Printables](https://www.printables.com/model/1966397-ultrawide-tophat-for-voron-24), next to the tophat's. Each is already lying in its print orientation.

| Part | File | Print | Notes |
|---|---|---|---|
| Wall | `350_Profile_NFC_x2.stl` or `300_Profile_NFC_x2.stl` | 1 | The build's own right wall. Print it only if yours is the smooth `Profile_x2`. The 300's hasn't been printed yet. Outer face down. Supports under the two aprons and in the cover's recess |
| Cover | `Shared_NFC_Panel.stl` | 1 | Symbol side down, no supports |
| Symbol | `Shared_NFC_Panel_Symbol.stl` | optional | Fills the symbol with a second color |
| Blank cover | `Shared_NFC_Panel_Blank.stl` | 1 | For the left wall, or for the right one until the reader goes in. Outer face down, no supports |
| Tray | `Shared_NFC_Tray.stl` | 1 | Holds the reader and the XIAO. No supports |

- **One color:** print the cover alone. The symbol is 0.6 mm deep (3 layers).
- **Two colors:** open the cover and the symbol together, as one object with two parts, and give the symbol its own filament.
- ABS or ASA, with the tophat's [print settings](../docs/350.md#print-settings).
- The reader only works in the right wall: that's where the cable channel runs to the back.
- No metal-filled or carbon-fiber filament for the cover: it can block the reader.

## Put it together

Is the wall already in, with a blank cover on it? Take that off and skip steps 1 and 4.

![The parts, from the outside in: screws, cover, reader, tray, wall](images/nfc-exploded.png)

1. Press 4 heat-set inserts into the corners of the recess in the wall.
2. Flash the XIAO ([the file and how](firmware/README.md#flash-it)) and solder the wires (above). The wires leave the reader on the side that faces the tray. Trim what sticks out on the other side to about 1 mm.
3. Press the reader into the tray and clip the XIAO in behind it, with its USB port toward the open end. Plug the cable in and zip-tie it to the tray.
4. Build the wall into the tophat as in the [350](../docs/350.md#3-assemble) or [300](../docs/300.md#3-assemble) guide, and run the display cables through it first. The reader isn't needed for that.
5. From outside, feed the USB cable into the wall and toward the back of the printer. Put the tray in and screw the cover on with 4x M3 x 8.

The cabin side stays closed. To get at the reader later, take off the cover and lift the tray out.

## Firmware

In [firmware/](firmware/README.md): a file that is ready to flash, or how to build it yourself. The messages between the reader and the Pi are listed there.

- ESP-IDF 5.x with the [jef-sure/pn5180](https://components.espressif.com/components/jef-sure/pn5180) component (MIT). It finds ISO 14443A and ISO 15693 tags, reads NDEF from both, and writes NDEF to NTAG and ISO 15693 tags.
- The firmware sends each tag's NDEF message as it is. The Pi decides what it means, so new tag formats need no reflashing.

## Pi service

In [service/](service/README.md): plain Python, installed with one script. It hands every tag to Moonraker's clients and looks it up in Spoolman, which links tags to spools by their serial number (Spoolman 0.27 or newer). That works for any tag, even one that can't be written.

## What to expect

- **The printer needs** the dashboard from this repo and Spoolman 0.27 or newer.
- **Tested** with NTAG215 stickers on one printer. OpenPrintTag (ICODE SLIX2) and writing tags have not been tried on real hardware yet.
- **Next:** a wall for the 300 build.
