# Install

## What you need

- A Klipper printer with Moonraker, and Mainsail or Fluidd.
- A touchscreen, connected to a board. That can be the printer's own board or a second one on the same network.
- On that board: Raspberry Pi OS or another Debian-based system. Bookworm (12) or newer is best, and a Lite system without a desktop. On Bullseye (11), as on older MainsailOS images, the installer draws the screen with Chromium on a bare X display instead, the way KlipperScreen does (engine `x11`). That works, but uses more memory.

The screen was designed for 1480x320. Other sizes open, but the cards are made for a screen 320 pixels high, and nothing else has been tested.

## One board or two?

| | Printer's own board | A second board |
|---|---|---|
| Extra hardware | None | A small board, such as a Pi 3 |
| If the screen's board hangs | Could affect the print | The print goes on |
| Updates | Offered in Mainsail or Fluidd | By hand, see [Update](#update) |

On the printer's own board the dashboard runs at a lower priority than Klipper. On a Raspberry Pi 3 it uses about 15 % of the board while printing, with a camera picture twice a second.

## Install it

Log in on the board with the screen, as your normal user, not root:

```bash
sudo apt install git
git clone https://github.com/freedomfractions/Ultrawide-Tophat-for-Voron-2.4.git ~/voron-ultrawide
~/voron-ultrawide/dashboard/install/install.sh
```

It asks:

1. **The printer's address.** Press Enter if Klipper runs on this same board. Otherwise type its IP address, for example `192.168.1.20`.
2. **How far to turn the picture.** It suggests 90 for a screen that is taller than wide.
3. **May this screen control the printer?** "No" makes it look-only. You can change it later.
4. **Turn the startup text too?** Only asked on a Raspberry Pi, and only if the picture is turned.

It may also ask for your password, and whether to switch off KlipperScreen or a desktop that uses the same screen. They stay installed, and [removing the dashboard](#remove) brings them back.

The dashboard is on the screen within a minute. On a new printer it then offers the [setup guide](screen.md#the-setup-guide).

> It won't install on the printer's own board while a print is running.

### Without questions

Anything you leave out is filled in with what the installer finds:

```bash
./install.sh --yes --printer 192.168.1.20 --rotate 90 --controls yes
```

| Option | What it does |
|---|---|
| `--printer ADDRESS` | Where Moonraker is, for example `127.0.0.1:7125` |
| `--api-key KEY` | Only if your Moonraker asks for one |
| `--rotate N` | 0, 90, 180 or 270 |
| `--controls yes\|no` | `no` = the screen can only look |
| `--boot-rotate yes\|no` | Also turn the startup text (Raspberry Pi only) |
| `--replace-klipperscreen yes\|no` | Switch KlipperScreen off if it runs here |
| `--updates yes\|no` | Offer updates in Mainsail and Fluidd |
| `--engine NAME` | `cog`, `chromium` or `x11`. Found by itself; give it only to choose another |
| `--yes` | Ask nothing |

You can run the installer again at any time. It starts from your earlier answers and never touches `dashboard.conf`.

## If the printer is on another board

Moonraker has to accept the screen's board. If the installer says it wants an API key, you can either give it the key, or add the screen's address to `moonraker.conf` on the printer:

```ini
[authorization]
trusted_clients:
    192.168.1.21
```

Add the line to the section you already have, and restart Moonraker when the printer is idle.

## Turn the picture

```bash
~/voron-ultrawide/dashboard/install/install.sh --yes --rotate 270
```

Use 0, 90, 180 or 270. This turns the touch with it, so don't change `rotation` in the file by hand.

## Look-only

```bash
~/voron-ultrawide/dashboard/install/install.sh --yes --controls no
```

The screen then shows everything but sends nothing, not even STOP. It can't save settings either. `--controls yes` switches it back on.

## Update

Installed on the printer's own board, and you said yes to updates? Then they show up in Mainsail or Fluidd.

Otherwise, on the screen's board:

```bash
cd ~/voron-ultrawide && git pull
sudo systemctl restart ultrawide-dash
```

The screen restarts along with it.

## Remove

```bash
~/voron-ultrawide/dashboard/install/uninstall.sh
```

This brings back the desktop, KlipperScreen and the normal startup text. Your settings stay: `~/.config/ultrawide-dash` on this board and `dashboard.conf` on the printer. At the end it tells you how to remove the rest.

## What it changes on your board

- Two services: `ultrawide-dash` (hands out the page) and `ultrawide-dash-screen` (the screen).
- A rule that turns the touch: `/etc/udev/rules.d/99-ultrawide-dash-touch.rules`.
- The board starts without a desktop.
- If you agreed: two settings at the end of the boot line, and an update section in `moonraker.conf`. A copy of `moonraker.conf` is kept as `moonraker.conf.before-ultrawide-dash`.
- A few packages, mainly the browser `cog`.

The page itself can only be opened on the board, not from the network.
