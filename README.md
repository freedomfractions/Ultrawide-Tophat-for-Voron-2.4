# Ultrawide Tophat for Voron 2.4

A printed tophat for the **Voron 2.4** that holds a **Waveshare 11.9" ultrawide touchscreen (1480 x 320)** in the front wall.

![The dashboard through a real print, time-lapse: idle, warming up, first layer, printing](images/live-01-print-cycle-timelapse.gif)

<img src="images/tophat-photo-350.jpg" alt="The tophat on a Voron 2.4 350, under a Box Turtle, with the dashboard on the screen" width="480">

## Pick your size

| Your printer | Frame | Guide | Status |
|---|---|---|---|
| **Voron 2.4 350** | 510 x 510 mm | **[350 mm build →](docs/350.md)** | Built and in use |
| **Voron 2.4 300** | 460 x 460 mm | **[300 mm build →](docs/300.md)** | Designed and clash-checked, not printed yet |
| Voron 2.4 250 | 410 x 410 mm | Not supported | The 300 mm bezel won't fit a 250 bed, and the front corners would need a redesign. |

Each guide is complete on its own: what to print, what to buy, and how to put it together.

**STLs and STEP files:** download them from [Printables](https://www.printables.com/model/1966397-ultrawide-tophat-for-voron-24). Every STL starts with `Shared_`, `350_` or `300_`, so you can tell which size it's for.

## Bill of materials

Counts are the same for both sizes unless a column says otherwise. The size guides break them down part by part.

### Printed

| Item | 350 | 300 |
|---|---|---|
| Printed parts ([Printables](https://www.printables.com/model/1966397-ultrawide-tophat-for-voron-24)) | 26 | 28 |

### Display and cables

| Item | Qty | Notes |
|---|---|---|
| Waveshare 11.9" capacitive touch HDMI LCD (1480 x 320) | 1 | |
| HDMI 90° adapter | 1 | The display's HDMI port faces up into the frame |
| HDMI extension cable, 6 ft | 1 | Display to your board (a Pi 4 needs a micro-HDMI end) |
| Micro-USB cable, 6 ft | 1 | Touch and power from the display |
| USB-A extension cable, 6 ft | 1 | Reaches your board from the back corner |

### Fasteners

| Item | Qty | Used for |
|---|---|---|
| M3 heat-set insert (Voron standard, M3x5x4) | 20 | 9 joints, 8 glass clips, 3 hood |
| M3 x 8 socket head cap screw | 45 | 20 into the inserts, 25 into the T-nuts |
| M3 hammer-head T-nut (2020) | 25 | Holds the ring to the inside slot of the top extrusions |
| M2.5 x 6 socket head cap screw | 4 | Display board to Screen Frame |
| M2 x 10 countersunk self-tapping screw | 8 | Bezel to Screen Frame (head 4.2 mm or smaller) |
| M3 x 10 or longer (optional) | 1 | Jack screw to lift a bowtie key out |

### Panel, sealing and Bowden

| Item | 350 | 300 | Notes |
|---|---|---|---|
| Top panel, 3 mm acrylic | 484 x 484 mm | 434 x 434 mm | |
| Foam ring, 6 mm | 1 | 1 | Under the top panel |
| PC4-M10 push fitting | 1 | 1 | Bowden pass-through |

### Optional: NFC spool reader (350 only)

Hold a spool against the right wall, and the dashboard opens it from Spoolman and queues it for the next lane you load. It swaps one printed Profile for one with a reader in it. The parts, wiring and steps are in [nfc/README.md](nfc/README.md).

| Item | Qty | Notes |
|---|---|---|
| PN5180 NFC module (SPI) | 1 | |
| Seeed XIAO ESP32-S3 | 1 | |
| Thin USB-C cable | 1 | To the board, or to the USB hub on it |
| M3 heat-set insert (M3x5x4) and M3 x 8 screw | 4 of each | The cover. On top of the counts above |

## The dashboard

The screen runs a touch dashboard for Klipper, which is in this repo under [`dashboard/`](dashboard/README.md). It shows cards for the print, temperatures, cameras, macros and an AFC filament changer, and it switches layouts on its own as the printer heats, prints, pauses or runs into a problem.

| | |
|---|---|
| ![Loading lane 1: the filament path and the purge on the nozzle camera](images/live-02-lane-load.gif) | ![First layer: Z offset, flow and speed beside a big camera picture](images/live-03-first-layer.gif) |
| Loading a lane: the filament path, live | First layer: tune it while you watch it |

Recorded from the real dashboard during a print on the 350 build (sped up), shown in a render of the bezel.

To install it on the board that drives the screen:

```bash
git clone https://github.com/freedomfractions/Ultrawide-Tophat-for-Voron-2.4.git ~/voron-ultrawide
~/voron-ultrawide/dashboard/install/install.sh
```

See [dashboard/README.md](dashboard/README.md) for what it needs and how to set it up. You can use the tophat without the dashboard, or the dashboard without the tophat.

## Features

- About 85 mm of extra headroom under the top panel.
- The screen sits in a frame tilted 5.4 degrees, with a flush bezel screwed on top.
- The HDMI and USB cables run hidden inside the ring to the rear-right corner, then drop down the back under a slip-on cowling.
- A removable bulkhead in the back wall takes a PC4-M10 fitting for a Bowden tube.
- Parts join with tabs and M3 heat-set inserts. The mitered corners lock with bowtie keys, and the ring screws into the inside slot of the top extrusions. It never goes below the outside of the extrusions, so your panel clips stay.
- Eight slide-in clips hold the top panel.
- Optional [NFC spool reader](nfc/README.md) in the right wall (350 only).

## What's in this repo

| Folder | Contents |
|---|---|
| `docs/` | The [350](docs/350.md) and [300](docs/300.md) build guides |
| `dashboard/` | The [touch dashboard](dashboard/README.md) for the screen |
| `nfc/` | The optional [NFC spool reader](nfc/README.md): wiring, firmware and the service for the Pi |
| `images/` | Part renders |
| `tools/` | `render_stls.py <STL folder>` rebuilds the renders from the Printables download (needs numpy and matplotlib) |

The STEP assemblies for both sizes are on [Printables](https://www.printables.com/model/1966397-ultrawide-tophat-for-voron-24), next to the STLs. In them, some bodies have date-stamp names from the Fusion export: glass clips, hood, bezel, bowtie keys and bulkhead. `Profile_Back` in the STEP is `Profile_Plain`.

## Credits and license

- **Based on** the official [Voron 2.4 r2](https://github.com/VoronDesign/Voron-2) 250 top-section CAD by Voron Design, stretched to the 350 and 300 sizes.
- **License:** GPL-3.0, the same as the Voron 2, because this is a derivative. See [LICENSE](LICENSE).
- **NFC reader:** it is not in the STEP assemblies. Its wall, cover and tray have their own STEP files next to them.
- **Display:** the STEP files leave out the display itself. Waveshare offers its own 3D model of the 11.9" HDMI LCD if you want it for reference.
- **Unofficial:** a community project, not made or endorsed by Voron Design.
- **Disclaimer:** the dashboard software was totally vibe-coded with Claude Opus.
