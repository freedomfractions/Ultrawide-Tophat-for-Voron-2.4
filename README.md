# Voron Ultrawide Tophat

A printed tophat for the **Voron 2.4** that holds a **Waveshare 11.9" ultrawide touchscreen (1480 x 320)** in the front wall.

![The dashboard on the tophat's screen through a print: warming up, first layer, printing, finished](images/tophat-01-print-cycle.gif)

> Photo of the assembled tophat on the printer: coming soon.

## Pick your size

| Your printer | Frame | Guide | Status |
|---|---|---|---|
| **Voron 2.4 350** | 510 x 510 mm | **[350 mm build →](docs/350.md)** | Built and in use |
| **Voron 2.4 300** | 460 x 460 mm | **[300 mm build →](docs/300.md)** | Designed and clash-checked, not printed yet |
| Voron 2.4 250 | 410 x 410 mm | Not supported | The 300 mm bezel won't fit a 250 bed, and the front corners would need a redesign. |

Each guide is complete on its own: what to print, what to buy, and how to put it together.

**STLs and STEP files:** download them from [Printables](PRINTABLES_URL_TBD). Every STL starts with `Shared_`, `350_` or `300_`, so you can tell which size it's for.

## Bill of materials

The size guides cover what each part is for and how it goes together.

| Item | 350 | 300 | Notes |
|---|---|---|---|
| Printed parts ([Printables](PRINTABLES_URL_TBD)) | 26 | 28 | See the print list in each guide |
| Waveshare 11.9" capacitive touch HDMI LCD (1480 x 320) | 1 | 1 | |
| Top panel, 3 mm acrylic | 484 x 484 mm | 434 x 434 mm | |
| Foam ring, 6 mm | 1 | 1 | Under the top panel |
| U-shaped (180°) HDMI adapter | 1 | 1 | Match the plug to your board |
| U-shaped (180°) micro-USB adapter | 1 | 1 | |
| PC4-M10 push fitting | 1 | 1 | Bowden pass-through |
| M3 heat-set inserts | TBD | TBD | 4.6 mm hole, 5 mm deep |
| M3 x 8 socket head cap screws | TBD | TBD | Joints, 8 glass clips, 3 hood |
| M3 screws + hammer-head T-nuts | TBD | TBD | Into the top extrusions; screw length TBD |
| M2.5 x 6 socket head cap screws | 4 | 4 | Display board |
| M2 x 10 countersunk self-tapping screws | 8 | 8 | Bezel; head 4.2 mm or smaller |

## The dashboard

The screen runs a touch dashboard for Klipper, which is in this repo under [`dashboard/`](dashboard/README.md). It shows cards for the print, temperatures, cameras, macros and an AFC filament changer, and it switches layouts on its own as the printer heats, prints, pauses or runs into a problem.

| | |
|---|---|
| ![Loading a lane: the filament path](images/tophat-02-filament-change.gif) | ![An AFC problem mid-print, paused, then resumed](images/tophat-03-afc-problem.gif) |
| Filament change: the path from lane to toolhead | A problem mid-print: the cards switch to what you need |

These are the dashboard's demo mode, filled with real data from the 350 build (spools, files, cameras), shown in a render of the bezel.

To install it on the board that drives the screen:

```bash
git clone https://github.com/freedomfractions/Voron-Ultrawide-Tophat.git ~/voron-ultrawide
~/voron-ultrawide/dashboard/install/install.sh
```

See [dashboard/README.md](dashboard/README.md) for what it needs and how to set it up. You can use the tophat without the dashboard, or the dashboard without the tophat.

## Features

- About 85 mm of extra headroom under the top panel.
- The screen sits in a frame tilted 5.4 degrees, with a flush bezel screwed on top.
- The HDMI and USB cables run hidden inside the ring to the rear-right corner, then drop down the back under a slip-on cowling.
- A removable bulkhead in the back wall takes a PC4-M10 fitting for a Bowden tube.
- Parts join with tabs and M3 heat-set inserts. The mitred corners lock with bowtie keys, and the ring screws into the inside slot of the top extrusions. It never goes below the outside of the extrusions, so your panel clips stay.
- Eight slide-in clips hold the top panel.

## What's in this repo

| Folder | Contents |
|---|---|
| `docs/` | The [350](docs/350.md) and [300](docs/300.md) build guides |
| `dashboard/` | The [touch dashboard](dashboard/README.md) for the screen |
| `images/` | Part renders |
| `tools/` | `render_stls.py <STL folder>` rebuilds the renders from the Printables download (needs numpy and matplotlib) |

The STEP assemblies for both sizes are on [Printables](PRINTABLES_URL_TBD), next to the STLs. In them, some bodies have date-stamp names from the Fusion export: glass clips, hood, bezel, bowtie keys and bulkhead. `Profile_Back` in the STEP is `Profile_Plain`.

## Credits and license

- **Based on** the official [Voron 2.4 r2](https://github.com/VoronDesign/Voron-2) 250 top-section CAD by Voron Design, stretched to the 350 and 300 sizes.
- **License:** GPL-3.0, the same as the Voron 2, because this is a derivative. See [LICENSE](LICENSE).
- **Display model:** the display in the STEP files is Waveshare's 3D model of the 11.9" HDMI LCD. Whether it can be redistributed is still to be checked (TBD).
