# Using the screen

![The parts of the screen](images/overview.png)

| | |
|---|---|
| 1 | Tap an icon to show or hide a card. |
| 2 | Arrows to the next page, with the layouts. Swiping up and down on this side works too. |
| 3 | Setup. |
| 4 | **STOP**, the emergency stop. Hold it for one second. Letting go early does nothing. It works from every page and with every window open. |
| 5 | Drag a card by its title to move it. |
| 6 | Make this card fill the screen, and back. |
| 7 | Close this card. |
| 8 | Drag the right edge to change the width. Pinching the card works too. |
| 9 | Tap a heater to set its temperature. |
| 10 | Tap a lane to pick it for the Load and Eject buttons below. |

More cards than fit? Swipe sideways.

## The cards

| Card | What it shows |
|---|---|
| **Print** | Progress, time left, height, and Pause, Tune and Cancel. With nothing printing: your latest files. |
| **Temps** | Your heaters, other temperatures, and a graph. Touch the graph to read a moment. |
| **AFC** | Lanes with the filament left. [Wide, it shows the filament path.](filament-changer.md#the-filament-path) |
| **Camera** | One camera. With more than one switched on, **Switch** goes to the next. |
| **Macros** | Your macros, in groups. The dots next to one open its options. |
| **Move** | Home, level and moves by 0.1, 1, 10 or 50 mm. |
| **Tune** | Z offset, flow, speed and part fan. On the first layer, Z offset comes first with a choice of steps. |
| **Lights** | Switches for lights, fans and pins. |
| **Console** | What the printer said, and a keyboard to send any command. [More below](#the-console). |
| **Spools** | Your spools in Spoolman: find one, weigh it, add a new one, and with an NFC reader in the tophat, tap a spool to load it next. [More below](#spools). Shows up when Moonraker has a `[spoolman]` section. |

A card your printer can't use doesn't show up.

![Setting a temperature](images/keypad.png)

![The options of a macro](images/macro-options.png)

**The time left** starts from the slicer's estimate and is corrected as the print goes on.

**The height** ("Z 12.40 of 34.85") is how high the nozzle really is while it prints. Lifts and purges don't count.

## Layouts

A layout is a set of cards with their places and widths. They are on the second page of the left side.

![The layouts page](images/layouts-page.png)

- **Auto** picks the layout for what the printer is doing.
- **Tap a layout** and it stays, until you tap Auto or the board restarts.
- **Save** keeps the cards as you have them now, as a new layout or over the current one.

If you move or resize something while on Auto, the screen leaves your cards alone for a minute. Then the next change of state brings up its layout again.

| State | When |
|---|---|
| Idle | Nothing is going on and all heaters are off |
| Warming up | A print is starting, or a heater is on with no print |
| First layer | The nozzle is at the first layer's height |
| Printing | After that |
| Filament change | AFC is loading or unloading, also during a print |
| Paused | The print is paused |
| Finished | The first 20 minutes after a print |
| Problem | AFC reports an error, or Klipper stopped |

Change which layout belongs to which state in Setup, **Auto layout**.

<details>
<summary>Pictures of every layout</summary>

| | |
|---|---|
| ![Idle](images/idle.png) | ![Warming up](images/heating.png) |
| Idle | Warming up |
| ![First layer](images/first-layer.png) | ![Printing](images/printing.png) |
| First layer | Printing |
| ![Filament change](images/filament-path.png) | ![Paused](images/paused.png) |
| Filament change | Paused |
| ![Finished](images/finished.png) | ![Problem](images/problem.png) |
| Finished | Problem |

This is a printer with a filament changer. Without one, it looks like this:

![A printer without a filament changer](images/basic-printer.png)

</details>

## The setup guide

On a printer without settings, the screen offers the guide by itself. It never does so during a print.

![The guide on a new printer](images/welcome.png)

**Use it as it is** saves what was found, without questions. **Not now** asks again after the next start.

It goes through temperatures, lights, cameras, the Home button, macros, looks and more, with what it found already filled in. You can rename sensors and lights with the keyboard on the screen.

**Run it again any time:** Setup, **About**, **Open the setup guide**.

- It starts from your current settings.
- At the end it lists what will change. Nothing is written until you tap **Save**.
- It only writes what you changed. Your layouts, comments and everything else in the file stay.

![A page of the setup guide](images/guide.png)

## Setup

| Tab | What you can change |
|---|---|
| **Temps** | Which temperatures show, which are in the graph, and how long the graph is |
| **Cameras** | Which cameras the Camera card shows |
| **Switches** | What the Lights card can switch |
| **Auto layout** | Which layout goes with which state |
| **Background** | The picture, the color of selected buttons, the clock |
| **About** | Where the settings are, the setup guide, and names the printer doesn't know |

<details>
<summary>Pictures of the tabs</summary>

| | |
|---|---|
| ![Temps](images/setup-temps.png) | ![Switches](images/setup-switches.png) |
| ![Auto layout](images/setup-auto-layout.png) | ![Background](images/setup-background.png) |
| ![About](images/setup-about.png) | |

</details>

Setup saves at once. For commands, macro locks and names of layouts, edit the file: see the [settings reference](settings.md).

## Expanded cards

The ⤢ button in a card's corner works in two steps. The first press **expands** the card where it is: it gets the room it needs, and the cards beside it stay. The second press gives it the whole screen. A third goes back to normal.

| Card | Expanded |
|---|---|
| **Print** | Layer, time left and the time it will be done, the slicer's estimate, filament used and the flow right now. And the objects in the print: **Skip** one that failed and the rest goes on. Needs *Label objects* in the slicer and `[exclude_object]` in printer.cfg |
| **Move** | A map of the bed. Tap a spot, then **Go there**. Bed mesh and Motors off beside the arrows |
| **Tune** | Also pressure advance, speed, acceleration and corner speed, and a button back to the printer.cfg values. The print file may set the speed limits again by itself |
| **Macros** | Every group side by side instead of tabs |
| **AFC** | The filament path |
| **Spools** | A spool's weights and its lane; the list of spools side by side |
| **Temps, Camera, Lights, Console** | Bigger |

![Print, expanded](images/expanded-print.png)

![Move, expanded](images/expanded-move.png)

![Tune, expanded](images/expanded-tune.png)

**A layout can open cards expanded.** In Setup, under **Layouts**, tap a card to switch it between normal and expanded. Or expand cards with ⤢ and save the layout. In the settings file it's the word `expanded` after the card.

![Setup, Layouts](images/setup-layouts.png)

## The console

The Console card shows the latest lines from the printer: what was sent (in bold, also from Mainsail or Fluidd), the answers, and errors in red. Your recent commands sit under it. Tap one, or **Type a command**, to open the keyboard.

As you type, the commands that fit come up beside the keyboard with what each one does. The list is the printer's own, so your macros are in it. Tap one, or tap the typing line to take the first. After a command come its options, and after an option the names the printer knows for it: your fans, heaters, pins, LEDs, sensors, lanes or mesh profiles.

- **Drag the keyboard** by its grip to the other side, or tap the grip. It stays where you leave it.
- **Wide** turns it into one keyboard across the screen, with the suggestions in a row above. **Split** brings the side panel back.
- **abc** types small letters, for names. **#+=** has the other signs.

![The Console card](images/console-card.png)

![The console keyboard, with the commands that fit](images/console-keyboard.png)

![Wide, with the names the printer knows](images/console-wide.png)

Typed commands follow the same rules as the buttons, below. With `--controls no` the card only shows the lines.

## Spools

It opens full screen, by itself. Closing it, or tapping another card's button, brings back the cards you had, or Auto if it was on. Holding a spool to the reader opens it too, and wakes the screen. With `full_screen: no` under [`[spools]`](settings.md#spools) it is a card like the others.

![The Spools card: the lanes at the top, one of them without a spool](images/spools.png)

The Spools card works with [Spoolman](https://github.com/Donkie/Spoolman) through Moonraker, so it needs a `[spoolman]` section in moonraker.conf and nothing else. Spoolman 0.27 or newer also links NFC tags to spools.

- **Your lanes** (with AFC), at the top: each lane and its spool. A lane with filament but **No spool set** stands out, because what it prints isn't counted on any spool. Tap it and pick the spool, or hold the spool to the reader. AFC forgets a lane's spool when you eject it, unless `remember_spool` is on in AFC.
- **All spools:** filter by what is in AFC, not loaded, without a tag, used up, or by material. Tap one to open it.
- **A spool:** what is left, and with AFC, **Load it next**: the next lane you fill gets this spool, so you don't have to set it by hand. A green bar says so, with **Undo**. If another spool was queued (by an earlier tap, a phone scan or a macro), the bar names it, and Undo puts it back. Expanded, it also has the lanes (for a spool you put in by hand), **Weigh it** (the empty spool is taken off), **Wrong spool?** (moves its tag to another spool), [**Change color**](#picking-a-color) and **Used up**.
- **New spool:** pick the filament or make one (brand, material, [color](#picking-a-color)), say how much is on it (full, 750, 500, 250 g, or weigh it), where it goes, and tap its tag. The last step asks whether it is the next spool you're loading, so a new spool goes straight into AFC with no second tap.
- **With one spool on the printer** (no AFC), the same works with Moonraker's active spool, which Spoolman counts the filament on. Tapping a spool, or **Use this spool**, makes it the active one, with **Undo** back to the one before. The home view shows which spool the printer is using, and a new spool asks *Is this the spool you're putting on now?*. During a print it asks first, because the rest of the print would count on the new spool.
- **With another filament changer** (Happy Hare), the card leaves the active spool alone: set the spool in the changer.

### Picking a color

![The maker's colors for a new filament](images/spools-colors.png)

- **The maker's own colors** come first, from the catalog in Spoolman (0.26 or newer). Picking one also fills in its name and the weight of the empty spool. A long list can be narrowed to one color with the dots at the top.
- **Custom** has plain colors, each with its shades from dark to light, and **Hex code** for an exact one. Pick a name for it below. Makers without a list, and older versions of Spoolman, start here.
- **Change color**, on a spool, uses the same page. Spoolman keeps the color on the filament, so its other spools change too; the page names them. With AFC the spool's lane gets the new color as well, after the print if one is running.

### With the NFC reader

With the tophat's [NFC reader](../../nfc/README.md) and its service, hold a spool's tag to the reader:

- **A spool Spoolman knows** opens. With AFC it becomes the next spool loaded; tapping a spool that is already in a lane only shows it. With one spool on the printer it becomes the active spool. If another spool is queued, or in use, the card asks before it replaces it.
- **A tag Spoolman doesn't know** offers **New spool**, **It's a spool I have** (pick it from the list), and **Link it** when the tag holds an old link to a spool. Spoolman links the tag by its serial number; nothing is written to it.

Before it changes anything, the card asks when:

| | |
|---|---|
| The tag belongs to another spool | It names that spool and asks before moving the tag |
| The spool has a tag already | Keep both (one on each side) or replace it |
| The lane has another spool in it | It names that spool, and that AFC will forget it |
| The tag is on a used-up spool | Show it, or put the tag on a new spool |
| A tap would replace the queued spool, or the one in use | It names that spool: keep it, or use the new one |
| A new spool looks like one you have | Same filament, full, never used, no tag: is it the same roll? |

AFC doesn't report its next spool, so the card follows what AFC answers each time it is set, from the screen or anywhere else. After a restart of the screen it reads AFC's last answer back from Moonraker's console history. That history is gone after Moonraker restarts or the Pi reboots, and a Klipper restart makes AFC forget the spool: then it shows as not set.

## What is locked when

| | Printing | Paused |
|---|---|---|
| Home and level | Locked | Locked |
| Moves | Locked | Allowed |
| AFC load, unload, eject | Locked | Allowed |
| Macros | Locked, except the ones you allow | Allowed, except homing, leveling and similar |
| Temperatures | Allowed. Turning one far down asks first | Allowed |
| AFC: which lane takes over when one runs out | Allowed | Allowed |
| Spools: telling AFC which spool is in a lane | Locked | Locked |
| Spools: the next spool to load, adding and weighing spools | Allowed | Allowed |
| Tune, lights, pause | Allowed | Allowed |
| Console | Moves, homing and leveling locked; macros as above | Homing and leveling locked; macros as above |
| STOP | Always | Always |

Right before a move, homing or a lane change, the screen asks the printer once more whether it is printing.

## When the printer sleeps

After Klipper's idle timeout, or 10 seconds without a connection, your picture and a clock take over. A tap brings the cards back, and they stay until you have left the screen alone for 5 minutes (`awake_after_touch` in [the settings](settings.md#background)). Errors are never covered.
