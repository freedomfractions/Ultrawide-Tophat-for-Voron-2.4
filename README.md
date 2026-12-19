# Voron Ultrawide Tophat

A printed tophat for the **Voron 2.4** that holds a **Waveshare 11.9" ultrawide touchscreen (1480 x 320)** in the front wall.

> Image placeholder: photo of the assembled tophat on the printer (TBD).

## Pick your size

| Your printer | Frame | Guide | Status |
|---|---|---|---|
| **Voron 2.4 350** | 510 x 510 mm | **[350 mm build →](docs/350.md)** | Built and in use |
| **Voron 2.4 300** | 460 x 460 mm | **[300 mm build →](docs/300.md)** | Designed and clash-checked, not printed yet |
| Voron 2.4 250 | 410 x 410 mm | Not supported | The 300 mm bezel won't fit a 250 bed, and the front corners would need a redesign. |

Each guide is complete on its own: what to print, what to buy, and how to put it together.

**STLs:** download them from [Printables](PRINTABLES_URL_TBD). Every file starts with `Shared_`, `350_` or `300_`, so you can tell which size it's for.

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
| `CAD/` | STEP assemblies for both sizes |
| `images/` | Part renders |
| `tools/` | `render_stls.py <STL folder>` rebuilds the renders from the Printables download (needs numpy and matplotlib) |

In the STEP files, some bodies have date-stamp names from the Fusion export: glass clips, hood, bezel, bowtie keys and bulkhead. `Profile_Back` in the STEP is `Profile_Plain`.

## Credits and license

- **Based on** the official [Voron 2.4 r2](https://github.com/VoronDesign/Voron-2) 250 top-section CAD by Voron Design, stretched to the 350 and 300 sizes.
- **License:** GPL-3.0, the same as the Voron 2, because this is a derivative. See [LICENSE](LICENSE).
- **Display model:** the display in the STEP files is Waveshare's 3D model of the 11.9" HDMI LCD. Whether it can be redistributed is still to be checked (TBD).
