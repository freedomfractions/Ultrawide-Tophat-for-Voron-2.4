# Troubleshooting

**First look at Setup, About.** It lists lines it can't read and names your printer doesn't have.

**On this page:**
[The screen](#the-screen) ·
[The connection](#the-connection) ·
[The cards](#the-cards) ·
[Buttons](#buttons) ·
[Reading the logs](#reading-the-logs) ·
[Asking for help](#asking-for-help)

## The screen

### The picture is sideways or upside down

```bash
~/voron-ultrawide/dashboard/install/install.sh --yes --rotate 270
```

Try 0, 90, 180 or 270. The touch turns with it.

### Touches land in the wrong place

Run the line above again with the right number, then restart the board. If it stays wrong, the touch may have been turned somewhere else too, for example by an old screen setup in `/etc/udev/rules.d` or in the board's `config.txt`.

### The screen stays black

1. Is it running? `systemctl status ultrawide-dash-screen`
2. What does it say? See [Reading the logs](#reading-the-logs).
3. Some boards can't draw with the normal browser, cog. Install the other one:

   ```bash
   sudo apt install cage chromium wlr-randr
   ```

   It takes over by itself after three failed starts. To always use it, set `engine: chromium` in `~/.config/ultrawide-dash/screen.conf` and restart the screen. It needs more memory.
4. On an older system without cage, such as Bullseye, run the installer again with `--engine x11`. It uses a bare X display, like KlipperScreen.

### Two screens: the dashboard is on the wrong one

The installer picks the biggest screen. Run it again and give the other one, or set `output:` in `~/.config/ultrawide-dash/screen.conf` (the names are in `/sys/class/drm`, for example `HDMI-A-1` or `DSI-1`) and restart the screen. With engine `x11` the other screen is switched off, and so is its touch panel if it is the official Raspberry Pi one.

### The desktop or KlipperScreen is gone

That is on purpose, because only one program can use the screen. They are still installed, and [removing the dashboard](install.md#remove) brings them back.

## The connection

### "Can't reach the printer"

The screen keeps trying and reconnects by itself. If it doesn't:

1. Is the printer on, and does Mainsail or Fluidd work?
2. Did the printer get another address? Run `install.sh` again and type the new one.
3. From the screen's board, with your printer's address: `curl http://192.168.1.20:7125/server/info`. No answer means the problem is in the network or in Moonraker.

### "Moonraker wants an API key"

Moonraker doesn't know the screen's board. [Two ways to solve it.](install.md#if-the-printer-is-on-another-board)

### No camera picture

- Does the camera work in Mainsail or Fluidd? The screen uses the same address.
- Does Mainsail run on another port than 80? Then set `web` in [screen.conf](settings.md#screenconf), for example `web: http://192.168.1.20:81`.
- Cameras that only send WebRTC or HLS video don't work. The camera needs to offer pictures (a snapshot address) or an MJPEG stream.

## The cards

### A card is missing

- Cards your printer can't use don't show up: AFC without AFC, Camera without a camera, Lights without a switch.
- It may be in `hide`. Run the [setup guide](screen.md#the-setup-guide) and look at the last page.

### A temperature shows a dash

Its `source` doesn't exist. It has to be the section name from your Klipper config, such as `temperature_sensor chamber`, not only `chamber`.

### My changes in the file do nothing

- Is it called `dashboard.conf`, and is it in the same folder as `printer.cfg`?
- Is this screen using another file? See `settings_file` in [screen.conf](settings.md#screenconf).
- Does a comment after a value have a space before the `#`?
- Is the section in the file twice? Only the first one counts.

### The layout switches while I'm using it

Tap a layout on the second page of the left side: it stays until you tap Auto. Or raise [`hold_after_arranging`](settings.md#dashboard).

### The time left looks wrong

It starts from the slicer's estimate. If the print file has none, it can only go by how much of the file is done.

## Buttons

### A button is grey

See [what is locked when](screen.md#what-is-locked-when). The level button is also grey until the printer is homed.

### A light doesn't react

Type the command from `on` in the Mainsail console. If that does nothing either, the command is wrong.

Does the light blink on and go off again, or not change at all? Then an LED effect is probably painting over it. Use the [recipe for LED effects](recipes.md#lights).

### A switch always says Off

Its `state` is missing or wrong. [How to find the right one.](settings.md#switch-name)

### "Read-only mode"

The screen was installed as look-only. To change that: `install.sh --yes --controls yes`

### Everything is locked during a print

That is on purpose, because a macro can move the toolhead into your print. [How to allow one.](recipes.md#macros)

### A printer with more than one tool

This hasn't been tried on a real toolchanger or IDEX printer yet.

- **Temperatures:** each nozzle gets its own line, called Nozzle, Nozzle 2 and so on. Rename them in `[sensor ...]`.
- **Picking a tool:** there is no tool button. `T0`, `T1` and the like are left out of the macro lists on purpose, so a tap can't swap tools by accident. Put them in a group of your own with `[macro_group ...]`, or type them in the console.
- **Part fan:** only one. Set it with `part_fan:` under `[tune]`.
- **Tune card:** pressure advance and the flow figure follow the nozzle Klipper says is in use.

If something on your printer looks wrong, please open an issue and say which kind of printer it is.

## Reading the logs

On the screen's board:

```bash
journalctl -u ultrawide-dash-screen -b     # the screen
journalctl -u ultrawide-dash -b            # the page and the connection
```

To restart both, which doesn't affect the printer:

```bash
sudo systemctl restart ultrawide-dash ultrawide-dash-screen
```

## Asking for help

Open an issue and tell us:

- your printer, your screen and the board behind it
- the system on that board: `cat /etc/os-release`
- what you see, with a photo if you can
- the last 50 lines of the first log: `journalctl -u ultrawide-dash-screen -b -n 50`
- your `dashboard.conf`, if it is about a card

**Leave out `screen.conf`.** It can hold your Moonraker API key.
