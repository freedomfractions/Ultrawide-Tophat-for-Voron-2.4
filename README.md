# Voron Ultrawide Tophat

A Voron 2.4 tophat with a Waveshare 11.9" ultrawide display.

A printed tophat for the **Voron 2.4** with a **Waveshare 11.9" touchscreen (1480 x 320)** in the front wall. It adds about 85 mm of headroom under the top panel. The screen sits in a tilted frame with a flush bezel, and its cables run inside the ring to the back corner. A removable bulkhead in the back wall lets a Bowden tube pass through.

**Download the STLs from Printables:** PRINTABLES_URL_TBD

This repo holds the documentation, the STEP model and the images. The printable files are only on Printables.

![Shared parts](images/parts_shared.png)

> Image placeholder: photo of the assembled tophat on the printer (TBD).

## Sizes

| Size | Frame (outside) | Status |
|---|---|---|
| **350** | 510 x 510 mm | Built and used |
| **300** | 460 x 460 mm | Designed and clash-checked against the 350. Not printed yet. |
| 250 | 410 x 410 mm | **Not supported.** The 300 mm bezel doesn't fit on a 250 bed, and the front corners would need a redesign. |

The 300 differs from the 350 only in the two front-wall corner pieces, the side and back profiles, and the top panel. Every other part is shared.

## Print list

The STLs are in the [Printables download](PRINTABLES_URL_TBD), and each filename starts with `Shared_`, `350_` or `300_`. All are in millimetres. A quantity is in the filename where it is the same for both sizes.

### Shared parts (both sizes)

| File | Qty | Where it goes |
|---|---|---|
| `Shared_Screen_Frame.stl` | 1 | Front wall, holds the display |
| `Shared_Screen_Bezel.stl` | 1 | Over the display glass, flush with the frame |
| `Shared_Corner_L.stl` | 2 on a 300, 3 on a 350 | One half of each two-piece corner |
| `Shared_Corner_R.stl` | 2 on a 300, 3 on a 350 | The other half |
| `Shared_Corner_Exit.stl` | 1 | Rear-right corner, where the cables leave |
| `Shared_Profile_Short.stl` | 1 | Back wall, between `Profile_Plain` and `Corner_Exit` |
| `Shared_Rear_Exit_Hood.stl` | 1 | Cowling over the cables behind `Corner_Exit` |
| `Shared_Bowden_Bulkhead.stl` | 1 | Back wall, PC4-M10 pass-through |
| `Shared_Glass_Clip_x8.stl` | 8 | Hold the top panel, two per side |
| `Shared_Mitre_Bowtie_Key_x3.stl` | 3 | Lock the three two-piece corners |

### 350 (510 mm frame)

Shared parts, plus:

| File | Qty | Where it goes |
|---|---|---|
| `350_Profile_x2.stl` | 2 | Left and right walls |
| `350_Profile_Plain.stl` | 1 | Back wall (no cable channels, holds the Bowden bulkhead) |

Corners: 3x `Corner_L` + 3x `Corner_R` (front-left, front-right, back-left).

![350 parts](images/parts_350.png)

### 300 (460 mm frame)

Shared parts, plus:

| File | Qty | Where it goes |
|---|---|---|
| `300_Corner_L_front.stl` | 1 | Front-wall half of a front corner (25 mm shorter) |
| `300_Corner_R_front.stl` | 1 | Front-wall half of the other front corner |
| `300_Profile_x2.stl` | 2 | Left and right walls |
| `300_Profile_Plain.stl` | 1 | Back wall |

Corners: 2x `Corner_L` + 2x `Corner_R` from Shared, plus the two `300_..._front` pieces.

![300 parts](images/parts_300.png)

Part counts are checked against the assemblies in `CAD/`.

## Top panel

Not printed. Cut it from 3 mm acrylic, or use a stock panel cut to size.

| Size | Top panel |
|---|---|
| 350 | 484 x 484 x 3 mm |
| 300 | 434 x 434 x 3 mm |

Put a 6 mm foam ring under the panel, on the glass ledge. The glass clips press the panel down about 0.2 mm.

## Display

- **Waveshare 11.9" capacitive touch HDMI LCD**, 1480 x 320. Plain HDMI and USB, no driver board.
- The frame tilts the screen back 5.4 degrees, the same as the wall.
- The HDMI and one micro-USB port face up. Both need **U-shaped (180 degree) adapters**. The other micro-USB port faces sideways, into the lower channel.
- The cables run along the right side to `Corner_Exit`, drop out of its back face and run down the back under `Rear_Exit_Hood`. The hood is open at the front, so it slips over cables that are already in place.
- Thread the cables into each part before you join the ring. Every leg of the path is straight. Only the joints between parts turn.

A software dashboard for this screen is a separate project.

## Hardware

Sizes are from the CAD. Anything marked **TBD** hasn't been checked yet. Count it from the model, or ask before you buy.

| Item | Qty | Used for | Notes |
|---|---|---|---|
| M3 heat-set insert | TBD | Part-to-part joints, glass clips, hood | Hole is 4.6 mm dia x 5.0 mm deep. Exact insert (OD/length) **TBD**. |
| M3 x 8 socket head cap screw | TBD | Joints, glass clips (8), hood (3), exit-corner joint | Don't use M3 x 10 in the `Corner_Exit` → `Profile_Short` joint: it bottoms out. |
| M3 screw + M3 hammer-head T-nut | TBD | Aprons into the inside slot of the top extrusions | Screw length **TBD**. 3.4 mm clearance hole, 5.8 mm head bore. |
| M2.5 x 6 socket head cap screw | 4 | Display board to `Screen_Frame` | M2.5 x 8 is too long. |
| M2 x 10 flat-head (countersunk) self-tapping screw | 8 | `Screen_Bezel` to `Screen_Frame` | Head must be 4.2 mm dia or smaller. 1.7 mm pilot holes. |
| M3 screw (optional) | 1 | Jack screw to lift a bowtie key out | The key has a 2.5 mm hole the screw self-taps into. Length **TBD**. |
| PC4-M10 push fitting | 1 | `Bowden_Bulkhead` | 9.0 mm bore |
| Closed-cell foam, 3 mm | small piece | Pads behind the left display wing | **TBD**: confirm whether it's still used |
| Foam ring, 6 mm | 1 | Under the top panel | |
| 3 mm top panel | 1 | See [Top panel](#top-panel) | |
| U-shaped HDMI and micro-USB adapters | 1 each | Display cables | Check which plug types your board needs. |

**TBD:** total insert and screw counts for the whole ring, and screw length for the aprons. These haven't been counted from the final model yet.

## Printing

- **Material:** ABS (or ASA).
- **Nozzle:** 0.4 mm. Walls are designed in multiples of 0.4 mm, with at least 1.2 mm (3 lines) behind every screw.
- **Suggested settings:** Voron's standard settings: 0.2 mm layers, 4 walls, 5 top and bottom layers, 40 % infill. **TBD:** confirm.
- **Supports:** normal supports, everywhere. Support inside the cable channels can be hard to clean out. You might get away without it there (untested).
- The ring parts are long (up to 300 mm) and must line up end to end. Calibrate shrinkage for your filament first.
- **Bed size:** the 350 profiles, `Screen_Frame` and `Screen_Bezel` are 300 mm long. On a 300 bed, print `Screen_Frame` and `Screen_Bezel` diagonally. The 300 profiles are 250 mm long.

Print orientation:

| Part | Face on the bed |
|---|---|
| `Screen_Frame` | Inner face |
| `Screen_Bezel` | Front face. The STL is front-up, so flip it in the slicer. |
| `Profile_Plain`, `Corner_Exit`, `Glass_Clip`, `Bowden_Bulkhead` | Outer face |
| `Rear_Exit_Hood` | Back face |
| `Profile`, `Profile_Short`, `Corner_L`, `Corner_R` | Either face. **TBD:** confirm the preferred one. |

## Assembly

1. Press heat-set inserts into the joint pockets, the glass-clip holes and the hood holes on `Corner_Exit`.
2. Mount the display on `Screen_Frame` with 4x M2.5 x 6, then fit `Screen_Bezel` with 8x M2 x 10 flat-heads.
3. Thread the display cables through the front corners, the right `Profile` and `Corner_Exit` before you join them.
4. **Joints:** the corners have male tabs, and the profiles and frame have female pockets with an insert. Each joint takes an M3 x 8 from the cabin side.
5. **Back wall order:** the joints there only slide together, so assemble in this order:
   1. Right `Profile`
   2. `Corner_Exit`, pushed on
   3. `Profile_Short`, slid into the enclosed slot in `Corner_Exit`
   4. `Profile_Plain`, slid onto the tab on `Profile_Short`
   5. The back-left corner pieces last

   An M3 x 8 from the back face of `Corner_Exit` locks `Profile_Short` in place.
6. Drop a bowtie key into the pocket on top of each two-piece corner.
7. Set the ring on the frame. Screw the aprons into T-nuts in the inside slot of the top extrusions. Leave the middle of the front wall clear if a camera cable runs there.
8. Lay in the foam ring and top panel. Slide the 8 glass clips into their slots from the outside and fix each with an M3 x 8.
9. Fit `Rear_Exit_Hood` over the cables with 3x M3 x 8.

Nothing in this tophat goes below the top of the extrusions on the outside, so your side and rear panel clips stay as they are.

### Bowden pass-through

`Profile_Plain` (back wall) has a 30 x 40 mm opening, open at the bottom. `Bowden_Bulkhead` holds a **PC4-M10** fitting 25 mm above the extrusion.

1. Screw the PC4-M10 fitting into the bulkhead.
2. Slide the bulkhead up into the opening from below.
3. Lower it so its key drops into the top slot of the 2020 extrusion.

It's then held in every direction and can come out without opening the ring.

## CAD

STEP files are in `CAD/` (14 and 25 MB).

| File | Contents |
|---|---|
| `Voron_2.4_350_Tophat_Assembly.step` | 350 tophat on the top section of the frame (extrusions, Z idlers, panels), with the display model |
| `Voron_2.4_300_Tophat_Assembly.step` | 300 tophat with the display model and top panel, without the frame |

Some bodies in the STEP files have date-stamp names (the Fusion export names): glass clips, hood, bezel, bowtie keys and bulkhead. `Profile_Back` in the STEP is `Profile_Plain`.

## Credits and license

- The frame geometry is derived from the official **Voron 2.4 r2 (250) top-section CAD** by [Voron Design](https://github.com/VoronDesign/Voron-2), stretched to the 350 and 300 sizes. Voron Design releases the Voron 2 under the **GPL-3.0**. Since this is a derivative, this project uses the same license. See `LICENSE`.
- The display model in the STEP files comes from **Waveshare**'s 3D model for the 11.9" HDMI LCD. **TBD:** check that it can be redistributed.

`tools/render_stls.py <STL folder>` rebuilds the preview images in `images/` from the unzipped Printables download (needs numpy and matplotlib).
