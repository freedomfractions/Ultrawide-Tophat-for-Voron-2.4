# Example settings

Complete `dashboard.conf` files, to read or to start from.

| File | Printer |
|---|---|
| [`voron-2.4-box-turtle.conf`](voron-2.4-box-turtle.conf) | Voron 2.4 with a Box Turtle, two filters and a nozzle camera. In daily use; every section is explained |
| [`enclosed-corexy.conf`](enclosed-corexy.conf) | Enclosed printer without a filament changer: chamber, exhaust fan, case light |
| [`bedslinger.conf`](bedslinger.conf) | Small open printer: nozzle, bed, one camera. The shortest useful file |
| [`two-nozzles.conf`](two-nozzles.conf) | Two extruders, own homing macro, own macro groups |

Only the first one runs on a real printer. The other three show how it is written: their names are made up.

**You rarely need to copy one.** The screen writes a complete file for your own printer: Setup, **About**, **Open the setup guide**. If you do start from an example:

1. Copy it next to `printer.cfg` and call it `dashboard.conf`.
2. Change every `source`, `on`, `off` and `state` to names from your own Klipper config.
3. On the screen, open Setup, **About**. It lists the names your printer doesn't have.

What every option does is in the [settings reference](../../docs/settings.md).
