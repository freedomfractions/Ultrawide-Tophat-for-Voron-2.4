# Recipes

Pieces to copy into `dashboard.conf`. Change the names to the ones in your own Klipper config. Save the file, and the screen follows.

**On this page:**
[Lights](#lights) ·
[Fans and pins](#fans-and-pins) ·
[Temperatures](#temperatures) ·
[Macros](#macros) ·
[Home and level](#home-and-level) ·
[Layouts](#layouts) ·
[Background](#background) ·
[More than one command](#more-than-one-command) ·
[Two screens](#two-screens) ·
[Two nozzles](#two-nozzles)

## Lights

**LEDs, full white:**

```ini
[switch Case light]
on: SET_LED LED=case_leds RED=1 GREEN=1 BLUE=1
off: SET_LED LED=case_leds RED=0 GREEN=0 BLUE=0
state: neopixel case_leds.color_data
```

For LEDs with a white channel (RGBW), add `WHITE=1` to `on` and `WHITE=0` to `off`.

**LEDs at a third, warm white:**

```ini
[switch Soft light]
on: SET_LED LED=case_leds RED=0.33 GREEN=0.25 BLUE=0.15
off: SET_LED LED=case_leds RED=0 GREEN=0 BLUE=0
state: neopixel case_leds.color_data
```

**LEDs that run the [LED effects](https://github.com/julianschill/klipper-led_effect) add-on.** A plain `SET_LED` does nothing there, because the running effect paints over it. Switch the effect:

```ini
[switch Case light]
on: SET_LED_EFFECT EFFECT=case_light
off: STOP_LED_EFFECTS LEDS="neopixel:case_leds"
state: led_effect case_light.enabled
```

The screen sets this up by itself when you have an effect with one `static` layer.

**A light on a pin:**

```ini
[switch Case light]
on: SET_PIN PIN=case_light VALUE=1
off: SET_PIN PIN=case_light VALUE=0
state: output_pin case_light.value
```

## Fans and pins

**A fan you control yourself** (`[fan_generic exhaust]` in Klipper):

```ini
[switch Exhaust]
on: SET_FAN_SPEED FAN=exhaust SPEED=0.6
off: SET_FAN_SPEED FAN=exhaust SPEED=0
state: fan_generic exhaust.speed
```

**A filter with two speeds.** Two switches for one fan; both show On while it runs:

```ini
[switch Filter quiet]
on: SET_FAN_SPEED FAN=nevermore SPEED=0.4
off: SET_FAN_SPEED FAN=nevermore SPEED=0
state: fan_generic nevermore.speed

[switch Filter full]
on: SET_FAN_SPEED FAN=nevermore SPEED=1
off: SET_FAN_SPEED FAN=nevermore SPEED=0
state: fan_generic nevermore.speed
```

> **Be careful with pins.** A pin can be a power supply. The screen never puts one on the Lights card by itself, except when its name says it is a light.

## Temperatures

**Your printer's board and the Raspberry Pi** (`[temperature_sensor ...]` in Klipper):

```ini
[sensor Raspberry Pi]
source: temperature_sensor raspberry_pi

[sensor Mainboard]
source: temperature_sensor mcu_temp
```

**A heated chamber.** It gets a keypad, like the bed:

```ini
[sensor Chamber]
source: heater_generic chamber
quick: 60, 45
```

Then add the names to `show` and `graph` in your `[temps]` section.

## Macros

**Your own groups:**

```ini
[macro_group Start]
macros: HEAT_SOAK, CLEAN_NOZZLE, BED_MESH_CALIBRATE
show_while: idle

[macro_group Filament]
macros: LOAD_FILAMENT, UNLOAD_FILAMENT, M600
show_while: idle, paused
```

As soon as one `[macro_group]` is in the file, the groups from Mainsail are no longer used.

**Allow a macro during a print.** Only do this if it never moves the toolhead:

```ini
[macros]
lock_while_printing: *
allow_while_printing: CASE_LIGHT, SET_FILTER_SPEED
```

**A macro with options.** If it reads `params.SOMETHING`, the Macros card shows three dots next to it. Tap them to fill in numbers:

```ini
[gcode_macro LOAD_FILAMENT]
gcode:
    {% set length = params.LENGTH|default(50)|float %}
    M83
    G1 E{length} F300
```

## Home and level

**Your own homing macro:**

```ini
[buttons]
home: MY_HOME
```

**A bed mesh instead of leveling:**

```ini
[buttons]
level: BED_MESH_CALIBRATE
level_name: Mesh
```

**No level button:**

```ini
[buttons]
level: none
```

## Layouts

**The same cards for the whole print, without switching:**

```ini
[when]
idle: Idle
heating: Printing
first_layer: Printing
printing: Printing
paused: Printing
finished: Printing
```

**A big camera during the print:**

```ini
[layout Printing]
cards: print 330, cam 1170
```

**A calm screen when nothing is going on:**

```ini
[layout Background]
cards: none

[when]
idle: Background
```

**Make one with your fingers:** arrange the cards, go to the page with the layouts, tap **Save**. It is called "My layout 1". Change the name in the file, in its `[layout ...]` line.

**Leave my cards alone for longer:**

```ini
[dashboard]
hold_after_arranging: 600
```

## Background

1. In Mainsail or Fluidd, upload a picture to the folder with `printer.cfg`.
2. On the screen: Setup, **Background**, and tap it.

Or in the file:

```ini
[background]
image: pictures/ridge.jpg
behind_cards: 25
clock: yes
```

1480x320 is big enough; the picture is cropped to fill. Dark, calm pictures keep the cards easy to read.

## More than one command

G-code in `dashboard.conf` has to fit on one line. For anything longer, make a macro in Klipper and use its name:

```ini
[gcode_macro EVENING_LIGHT_ON]
variable_enabled: 0
gcode:
    SET_LED LED=case_leds RED=0.3 GREEN=0.1 BLUE=0
    SET_PIN PIN=logo VALUE=0
    SET_GCODE_VARIABLE MACRO=EVENING_LIGHT_ON VARIABLE=enabled VALUE=1

[gcode_macro EVENING_LIGHT_OFF]
gcode:
    SET_LED LED=case_leds RED=0 GREEN=0 BLUE=0
    SET_GCODE_VARIABLE MACRO=EVENING_LIGHT_ON VARIABLE=enabled VALUE=0
```

```ini
[switch Evening light]
on: EVENING_LIGHT_ON
off: EVENING_LIGHT_OFF
state: gcode_macro EVENING_LIGHT_ON.enabled
```

The variable remembers whether it is on, which also works for things Klipper doesn't report.

## Two screens

Each screen can have its own settings. On the second screen's board, in `~/.config/ultrawide-dash/screen.conf`:

```ini
[screen]
settings_file: dashboard-2.conf
```

Restart it with `sudo systemctl restart ultrawide-dash ultrawide-dash-screen`. Then create the file from that screen: Setup, **About**.

With the same `settings_file`, two screens always show the same settings.

## Two nozzles

```ini
[temps]
show: Left, Right, Bed
graph: Left, Right, Bed

[sensor Left]
source: extruder
quick: 250, 210

[sensor Right]
source: extruder1
quick: 250, 210

[sensor Bed]
source: heater_bed
quick: 100, 60
```
