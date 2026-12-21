# Settings reference

There are two files:

| File | Where | What is in it |
|---|---|---|
| **`dashboard.conf`** | On the printer, next to `printer.cfg` | What the cards show. Almost everything. |
| **`screen.conf`** | On the screen's board, in `~/.config/ultrawide-dash/` | This screen only: printer address, control or look-only. [See below.](#screenconf) |

Until `dashboard.conf` exists, the screen uses what it finds on the printer. To create it, go through the [setup guide](screen.md#the-setup-guide), or tap Setup, **About**, **Create the file now**. You get a complete file with your own sensors, lights and commands in it, which is the best place to start.

Edit it in Mainsail or Fluidd. **The screen follows as soon as you save**, with no restart.

**Sections:**
[dashboard](#dashboard) ·
[titles](#titles) ·
[when](#when) ·
[layout](#layout-name) ·
[background](#background) ·
[temps](#temps) ·
[sensor](#sensor-name) ·
[buttons](#buttons) ·
[tune](#tune) ·
[afc](#afc) ·
[spools](#spools) ·
[cameras](#cameras) ·
[macros](#macros) ·
[macro_group](#macro_group-name) ·
[switch](#switch-name)

## How the file works

```ini
# A comment on its own line
[dashboard]
stop_hold: 1                  # a comment after a value needs a space before the #
accent: red
```

- One option per line. `:` and `=` both work.
- Capitals don't matter in section names, options and the names you refer to.
- Lists are separated by commas, so a name can't contain one.
- `yes`, `true`, `on` and `1` mean yes. Anything else means no.
- Numbers outside the allowed range are moved to the nearest allowed one.
- G-code must fit on one line. For more, [make a macro](recipes.md#more-than-one-command) and use its name.

**Made a mistake?** The screen shows a message and goes on with the rest. Setup, **About** lists every problem, including names your printer doesn't have.

**"Without it"** in the tables below is what happens when you leave the option out of the file.

## [dashboard]

| Option | Values | Without it | What it does |
|---|---|---|---|
| `auto_layout` | yes, no | yes | Start in Auto, so the layout follows the printer |
| `hold_after_arranging` | 0 to 3600 seconds | 60 | How long Auto leaves your cards alone after you move or resize one |
| `layout_during_toolchange` | yes, no | yes | Show the `filament` layout for loads and unloads during a print too |
| `finished_minutes` | 0 to 1440 | 20 | How long a finished print counts as "finished" |
| `stop_hold` | 0 to 5 seconds | 1 | How long STOP must be held. `0` = a single tap |
| `accent` | grey, red, blue | grey | Color of selected buttons |
| `hide` | cards, or none | none | Cards you never want to see |

```ini
[dashboard]
stop_hold: 0.5
accent: red
hide: macros, lights
```

## [titles]

Your own names for the cards. The option is the card: `print`, `temps`, `afc`, `cam`, `macros`, `move`, `tune`, `lights`, `console` or `spools`.

```ini
[titles]
afc: Filament
lights: Lights and fans
```

## [when]

Which layout goes with which state. `stay` means: don't switch, which is also what happens without the option.

| Option | When |
|---|---|
| `idle` | Nothing going on, all heaters off |
| `heating` | A print is starting, or a heater is on without a print |
| `first_layer` | The nozzle is at the height of the first layer |
| `printing` | After the first layer |
| `filament` | AFC is busy with a lane |
| `paused` | The print is paused |
| `finished` | The first minutes after a print, see `finished_minutes` |
| `problem` | AFC reports an error, or Klipper stopped |

```ini
[when]
printing: Printing
paused: Printing
finished: stay
```

## [layout *name*]

One section for each layout. The name is what you see on the screen and what `[when]` refers to.

| Option | Values |
|---|---|
| `cards` | Cards from left to right, each with its share of the width, and `expanded` after the ones that open expanded. `none` = only the background |

| Card | Normal | Smallest | Expanded, at least | Shows up when |
|---|---|---|---|---|
| `print` | 330 | 270 | 880 | Always |
| `temps` | 380 | 300 | 640 | Always |
| `afc` | 400 | 360 | 1040 | The printer has AFC |
| `cam` | 390 | 250 | 640 | A camera is set up in Mainsail or Fluidd |
| `macros` | 330 | 270 | 820 | There are macros |
| `move` | 350 | 320 | 960 | Always |
| `tune` | 330 | 300 | 940 | Always |
| `lights` | 240 | 210 | 480 | There is at least one switch to show |
| `console` | 460 | 330 | 820 | Always |

```ini
[layout Printing]
cards: print 330, temps 500, cam 670

[layout Just the picture]
cards: none

[layout Watch the filament]
cards: afc expanded, cam
```

- **The numbers are shares, not pixels.** `print 1, temps 2` makes Temps twice as wide as Print. Without a number, a card gets its normal size.
- A card never gets smaller than its smallest size. If they don't all fit, you can swipe sideways.
- **`expanded`** opens a card with room for more: the filament path, the objects of the print, the bed map. It is never narrower than its expanded size. You can also set it in Setup, under Layouts, or with the ⤢ button and then Save. [What each card shows expanded](screen.md#expanded-cards).
- A card that doesn't show up gives its room to the others.
- **Keep Print in one place:** put it first and give it the same share of the total everywhere. The layouts that come with it use 330 out of 1500. Resume is then exactly where Pause was.

## [background]

The picture shows when no cards are open and when the printer sleeps. It can also shine through the cards.

| Option | Values | Without it | What it does |
|---|---|---|---|
| `image` | A [built-in picture](#built-in-pictures), `none`, or a file | none | `none` is a plain pattern. A file is named from the folder with `printer.cfg`, like `pictures/ridge.jpg` |
| `clock` | yes, no | yes | Time, date, and what the printer is doing |
| `behind_cards` | 0 to 100 | 0 | How strongly the picture shows behind the cards. 25 is faint, 0 is off |
| `when_asleep` | yes, no | yes | Show the picture after Klipper's idle timeout, or when the connection is lost |
| `awake_after_touch` | 30 to 3600 seconds | 300 | How long the cards stay after you last touch the screen, while the printer sleeps |

```ini
[background]
image: pictures/ridge.jpg
behind_cards: 25
```

Pictures can be png, jpg, webp or gif. They are cropped to fill.

### Built-in pictures

Use the name under the picture: `columns`, `landscape`, `magma`, `nozzle`, `turbine`, `city`, `satin`, `gyroid`, `carbon`, `spool` or `strands`.

![The built-in pictures](images/backgrounds.jpg)

## [temps]

| Option | Values | Without it | What it does |
|---|---|---|---|
| `show` | sensor names | nothing | Numbers on the Temps card |
| `graph` | sensor names | nothing | Lines in the graph |
| `graph_minutes` | 1 to 20 | 10 | Length of the graph |

The names are those of your `[sensor ...]` sections.

## [sensor *name*]

One section for each temperature. The name is what you see on the screen.

| Option | Values | What it does |
|---|---|---|
| `source` | Klipper's name | Required. Where the temperature comes from |
| `quick` | temperatures | One-tap temperatures on the keypad, for heaters. The first three are shown |

```ini
[temps]
show: Nozzle, Bed, Chamber
graph: Nozzle, Bed

[sensor Nozzle]
source: extruder
quick: 265, 220

[sensor Bed]
source: heater_bed
quick: 110, 60

[sensor Chamber]
source: temperature_sensor chamber_ntc
```

- **`source` is the section name in your Klipper config**, without the brackets: `extruder`, `heater_bed`, `heater_generic chamber`, `temperature_sensor my_sensor`, `temperature_fan exhaust`.
- It can also be one value inside a section, after a dot: `nevermore Filter.intake_temperature`.
- Anything Klipper can heat gets a keypad. The highest you can set is 5 degrees under its `max_temp`.
- The first eight sensors in the file get a color for the graph, in that order.

## [buttons]

The two big buttons on the Move card.

| Option | Values | Without it | What it does |
|---|---|---|---|
| `home` | G-code, or none | `G28` | The Home button |
| `level` | G-code, or none | found by itself | Quad gantry level or Z tilt, if your printer has one |
| `level_name` | text | Level | What the button says |

```ini
[buttons]
home: G28
level: QUAD_GANTRY_LEVEL
level_name: QGL
```

`none` removes the button. Both stay locked during a print, and the level button waits until the printer is homed.

## [tune]

| Option | Values | Without it | What it does |
|---|---|---|---|
| `part_fan` | Klipper's name, or none | found by itself | The fan the Tune card changes |

```ini
[tune]
part_fan: fan_generic part_cooling
```

## [afc]

Only for printers with AFC. More about it in [Filament changer](filament-changer.md).

| Option | Values | Without it | What it does |
|---|---|---|---|
| `load` | G-code, or none | `CHANGE_TOOL LANE={lane}` | The Load button |
| `unload` | G-code, or none | `TOOL_UNLOAD` | The Unload button |
| `eject` | G-code, or none | `LANE_UNLOAD LANE={lane}` | The Eject button |
| `full_spool` | 50 to 10000 grams | 1000 | A full spool, if Spoolman doesn't know the starting weight |
| `low_spool` | 0 to 5000 grams | 100 | Under this, a lane is marked low |
| `buffer_name` | text | Buffer | What the filament path calls the buffer |
| `buffer_full_sensor` | Klipper's name | `filament_switch_sensor <buffer>_compressed` | The switch at the buffer's full end |
| `buffer_empty_sensor` | Klipper's name | `filament_switch_sensor <buffer>_expanded` | The switch at the buffer's empty end |

In the three commands you can use:

| | Becomes | Example |
|---|---|---|
| `{lane}` | The lane's name in Klipper | `lane2` |
| `{number}` | Its number | `2` |
| `{tool}` | Its tool | `T1` |

`{lane}` is the safe choice. Numbers repeat when you have more than one unit, and AFC can give a tool to another lane.

## [cameras]

| Option | Values | Without it | What it does |
|---|---|---|---|
| `show` | camera names | none | Cameras on the Camera card. The first is shown first |
| `pictures_per_second` | 0 to 15 | 2 | `0` = full video, which is a lot for a small board |
| `slow_down` | yes, no | yes | Fewer pictures while the printer's board is busy, so the camera can never starve Klipper. See below |
| `slow_down_cpu` | 20 to 100 | 70 | Busy = the board's CPU above this many percent for 10 seconds |
| `slow_down_temp` | 50 to 90 | 75 | Or the board this hot, in °C. Throttling (low voltage or heat) always counts |

```ini
[cameras]
show: Nozzle Camera, Interior Camera
pictures_per_second: 2
```

The names are the ones in Mainsail or Fluidd. Mirroring and rotation set there are used here too.

While the printer's board is busy, the camera goes down one step every 10 seconds: full video, then 5, 2 and 1 picture a second. It never goes above `pictures_per_second`. After 2 calm minutes (CPU under 50 %, 5 °C below the limit, no throttling) it goes back up one step. If it gets busy again soon after, the next wait is twice as long. The camera card's title says so meanwhile, for example *5/s, Pi busy*. It watches the board Moonraker runs on, also when the screen is on another board.

## [console]

| Option | Values | Without it | What it does |
|---|---|---|---|
| `keyboard` | right, left | right | Which side the console keyboard sits on. Dragging it by its grip changes this |
| `keyboard_size` | half, full | half | `half` leaves room beside it for suggestions and the printer's answers. `full` is a keyboard across the whole screen, like a phone's. The **Wide** and **Split** key changes this |

```ini
[console]
keyboard: left
keyboard_size: half
```

## [spools]

The [Spools card](screen.md#spools), shown when Moonraker has a `[spoolman]` section.

| Option | Values | Without it | What it does |
|---|---|---|---|
| `full_screen` | yes, no | yes | The card opens alone and takes the whole screen. Closing it, or tapping another card, brings back the cards you had, or Auto if it was on. A spool held to the reader opens it too. `no` makes it a card like the others |

```ini
[spools]
full_screen: no
```

## [macros]

Which macros are greyed out while printing or paused.

| Option | Values | Without it | What it does |
|---|---|---|---|
| `lock_while_printing` | macro names | **nothing is locked** | Greyed out during a print |
| `allow_while_printing` | macro names | nothing | Exceptions to that |
| `lock_while_paused` | macro names | **nothing is locked** | Greyed out while paused |
| `allow_while_paused` | macro names | nothing | Exceptions to that |

`*` stands for anything, so `BT_*` is every macro that starts with BT_. `allow` wins over `lock`.

```ini
[macros]
lock_while_printing: *
allow_while_printing: CASE_LIGHT, SET_FILTER_SPEED
lock_while_paused: *HOME*, G28*, *LEVEL*, *CALIBRAT*
```

> **Keep `lock_while_printing: *`.** Any macro could move the toolhead into your print, and the screen can't see what a macro does. The file the screen makes has this line in it. If you write a file from scratch, put it in yourself.

## [macro_group *name*]

Tabs on the Macros card.

| Option | Values | Without it |
|---|---|---|
| `macros` | macro names, in order | empty |
| `show_while` | `idle`, `printing`, `paused` | all three |

```ini
[macro_group Filament]
macros: LOAD_FILAMENT, UNLOAD_FILAMENT
show_while: idle, paused
```

The screen uses the first of these it finds:

1. The groups in this file.
2. The macro groups you made in Mainsail.
3. One list with every macro. Macros whose name starts with `_`, and ones like `PRINT_START` and `PAUSE`, are left out.

## [switch *name*]

One button on the Lights card. The name is what you see.

| Option | Values | Without it | What it does |
|---|---|---|---|
| `on` | G-code | Required | Sent to switch it on |
| `off` | G-code | Required | Sent to switch it off |
| `state` | a Klipper value | always shows Off | Tells the button whether it is on |
| `show` | yes, no | yes | `no` keeps the section but hides the button |

```ini
[switch Exhaust fan]
on: SET_FAN_SPEED FAN=exhaust SPEED=1
off: SET_FAN_SPEED FAN=exhaust SPEED=0
state: fan_generic exhaust.speed
```

**`state`** is a Klipper section, a dot, and a value in it. The switch is on when that value is above 0, or is `True`, `on` or `1`. For a list, one such value is enough. Without `state`, the button can only ever switch on.

| For | `state` |
|---|---|
| A fan | `fan_generic exhaust.speed` |
| A pin | `output_pin relay.value` |
| LEDs | `neopixel case_leds.color_data` |
| An LED effect | `led_effect case_light.enabled` |
| A variable in a macro | `gcode_macro MY_LIGHT.enabled` |

To see what your printer reports, open this in a browser, with your printer's address and section: `http://192.168.1.20:7125/printer/objects/query?fan_generic exhaust`

More examples in [Recipes](recipes.md#lights).

## screen.conf

On the screen's board: `~/.config/ultrawide-dash/screen.conf`. The installer writes it.

| Option | Values | Without it | What it does |
|---|---|---|---|
| `moonraker` | address and port | `127.0.0.1:7125` | Where the printer is |
| `api_key` | text | empty | Only if Moonraker wants one. It stays on this board and never reaches the page |
| `web` | web address | same machine as Moonraker | Where camera pictures come from. Add a port if Mainsail uses one: `http://192.168.1.20:81` |
| `settings_file` | file name | `dashboard.conf` | Which settings this screen uses. See [two screens](recipes.md#two-screens) |
| `controls` | yes, no | yes | `no` = look-only |
| `rotation` | 0, 90, 180, 270 | 0 | Change this with `install.sh --rotate`, which also turns the touch |
| `port` | number | 7199 | The page's own port on this board |
| `output` | screen name | the biggest one | With more than one screen: which one shows the dashboard, as `/sys/class/drm` names it, for example `HDMI-A-1`. With engine `x11` the others are switched off |
| `engine` | `cog`, `chromium`, `x11` | found by the installer | Which browser draws the screen. `x11` is Chromium on a bare X display, for older systems such as Bullseye. See [Troubleshooting](troubleshooting.md#the-screen-stays-black) |

After a change:

```bash
sudo systemctl restart ultrawide-dash ultrawide-dash-screen
```
