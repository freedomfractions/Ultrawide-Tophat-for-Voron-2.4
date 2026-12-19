# For developers

Plain HTML, CSS and JavaScript. There is nothing to compile and there are no packages to install. Run the commands on this page from the `dashboard/install` folder.

## Where things are

| | |
|---|---|
| `index.html`, `app/` | The page |
| `app/config.js` | Reads `dashboard.conf`, and changes single values without touching the rest |
| `app/detect.js` | Finds the hardware and writes the first settings file |
| `app/guide.js` | The setup guide |
| `app/context.js` | Decides what the printer is doing: idle, heating, first layer and so on |
| `app/moonraker.js` | The connection to the printer |
| `app/trip.js` | Works out where the tip of the filament is, and what went wrong. No drawing, so it is tested without a browser |
| `app/cards.js`, `app/path.js` | Drawing the cards and the filament path |
| `app/app.js` | Touch, layouts, Setup, and sending commands |
| `server.py` | Hands out the page and passes requests on to Moonraker |
| `install.sh`, `uninstall.sh`, `pi/` | Putting it on a board and taking it off |
| `demo/` | The pretend printer |
| `examples/` | Example settings |

## Try a change

Open `demo/ultrawide-dash-demo.html` in a browser. It is one file, with a pretend printer whose state you pick under the screen. Add one of these to the address for another printer:

| | |
|---|---|
| `#basic` | Two nozzles, no filament changer, nothing set up yet |
| `#bare` | Hardly anything |
| `#big` | Two AFC units |

After a change in `app/`, `demo/` or the Box Turtle example, build it again:

```bash
python build.py
```

### With a real printer

`server.py` only needs Python. Make a `test.conf`:

```ini
[screen]
moonraker: 192.168.1.20:7125
controls: no
```

```bash
python server.py test.conf
```

Then open `http://127.0.0.1:7199`. **Keep `controls: no` while you develop**, so nothing can reach the printer by accident.

You can add these to the page's address:

| | |
|---|---|
| `?readonly` | Never send anything |
| `?kiosk` | Hide the pointer, as on the touchscreen |
| `?printer=192.168.1.20:7125` | Connect straight to a Moonraker |

## Tests

| Command | What it checks |
|---|---|
| `node test/unit.js` | Reading and writing settings, finding hardware, printer states |
| `node test/docs.js` | Every example and link in these guides, and that no option is left out |
| `node test/browser.mjs shots` | Clicks through the demo in Chrome and saves pictures in `shots` |
| `node test/docs-shots.mjs` | Makes the pictures for these guides again |

They need Node 22 or newer. The last two also need Chrome and a fresh `python build.py`. Set `CHROME` to its path if it isn't found. `npm test` runs the first two.

The code is formatted with [Prettier](https://prettier.io): `npm install` once, then `npm run format`.

## Good to know

- **Adding an option:** read it in `parse()` in `config.js` with a default, so old files keep working. Then add it to [settings.md](settings.md), or `test/docs.js` fails.
- **Changing the file:** always through `save()`, with a list of `[section, option, value]`. It reads the file again first and only touches those lines.
- **Sending to the printer:** through `send()`. For anything that moves, give it a kind, such as `'motion'`. It then asks the printer for its state right before sending.
- **Names from the printer** go through `esc()` before they end up in the page.
- **The page must stay light.** It is drawn on a Raspberry Pi 3. Moving parts only use `transform` and `opacity`.
- **The server only listens on the board itself**, and refuses requests from other web pages.
