# Ultrawide dashboard

![The screen during a print](docs/images/printing.png)

A dashboard for a wide touchscreen on any Klipper printer. It draws straight to the screen, so the board needs no desktop.

It was made for the [Voron Ultrawide Tophat](../README.md), a printed top that holds a Waveshare 11.9" screen, but it works without it.

## What the dashboard does

- **Cards** for the print, temperatures, camera, macros, moves, tuning, lights and an AFC filament changer. Drag, resize and pinch them.
- **Follows the printer.** The cards change by themselves when it heats up, starts the first layer, pauses, or has a problem.
- **Sets itself up.** It finds your sensors, lights, fans, cameras and macros, then asks a few questions on the screen.
- **Everything can be changed.** Every name, command and layout is in one file that you edit in Mainsail or Fluidd.
- **Careful by default.** STOP has to be held, and moves and macros are locked while printing.

| | |
|---|---|
| ![First layer](docs/images/first-layer.png) | ![Paused](docs/images/paused.png) |
| First layer: Z offset and a big camera picture | Paused: Resume is where Pause was |
| ![Filament path](docs/images/filament-path.png) | ![Asleep](docs/images/asleep.png) |
| Loading a lane: the filament's path | Asleep: your picture and a clock |

## Start here

On the board with the screen:

```bash
sudo apt install git
git clone https://github.com/freedomfractions/Voron-Ultrawide-Tophat.git ~/voron-ultrawide
~/voron-ultrawide/dashboard/install/install.sh
```

The installer asks for the printer's address, which way to turn the picture, and whether the screen may control the printer. The screen asks the rest.

**Want to see it first?** Download [`install/demo/voron-dash-demo.html`](install/demo/voron-dash-demo.html) and open it in a browser. It has a pretend printer and needs no hardware.

## Guides

| Guide | For |
|---|---|
| [Install](docs/install.md) | What you need, installing, updating, removing |
| [Using the screen](docs/screen.md) | Cards, layouts, Setup and the setup guide |
| [Settings reference](docs/settings.md) | Every option, what it does, and what happens without it |
| [Recipes](docs/recipes.md) | Ready-made pieces to copy: lights, fans, macros, layouts and more |
| [Filament changer](docs/filament-changer.md) | AFC lanes, spool weights, rollover, the filament path |
| [Troubleshooting](docs/troubleshooting.md) | When something doesn't work |
| [Example files](install/examples/README.md) | Complete settings files for four kinds of printer |
| [For developers](docs/developers.md) | How it is built, and how to test a change |
| [The tophat](../README.md) | The printed parts: what to print, what to buy, how to build it |

## How far it has been tested

On one printer (Voron 2.4 with a Box Turtle), one screen (Waveshare 11.9", 1480x320) and one screen board (Raspberry Pi 3 with Raspberry Pi OS Trixie, with and without a desktop). Other printers have only been tried with the pretend ones in the demo. If yours works, or doesn't, please open an issue.

## Credits

The background pictures were rendered for this project, so they come under the same license as the code.

## License

GPL-3.0, the same as Klipper and AFC. See [LICENSE](../LICENSE).
