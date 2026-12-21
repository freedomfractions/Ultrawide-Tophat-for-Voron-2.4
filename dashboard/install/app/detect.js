// Looks at what Klipper reports and works out sensors, switches and buttons, so nothing has to be typed in to get started.
// The names people give their hardware differ on every printer, so only Klipper's own object types are relied on here.
const Detect = (() => {
  const bare = o => o.replace(/^\S+ /, ''),
    pretty = s => {
      const t = s.replace(/_+/g, ' ').trim();
      return t ? t[0].toUpperCase() + t.slice(1) : s;
    };
  const unique = list => {
    const n = {};
    for (const x of list) {
      const k = x.name.toLowerCase();
      if (n[k]) x.name += ` ${++n[k]}`;
      else n[k] = 1;
    }
    return list;
  };
  // A name becomes a section title or part of a comma list in the file, so the characters that mean something there are dropped.
  const clean = s =>
    pretty(s)
      .replace(/[\[\],#]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  function sensors(objects) {
    const out = [],
      add = (source, name, quick = []) => out.push({ name, source, quick });
    for (const o of objects.filter(o => /^extruder\d*$/.test(o)).sort())
      add(o, o == 'extruder' ? 'Nozzle' : `Nozzle ${+o.slice(8) + 1}`, [210, 250]);
    if (objects.includes('heater_bed')) add('heater_bed', 'Bed', [60, 100]);
    for (const o of objects) {
      if (/VOC/i.test(o)) continue; // an air-quality index, not a temperature
      if (/^heater_generic /.test(o)) add(o, clean(bare(o)));
    }
    for (const o of objects) {
      if (/VOC/i.test(o)) continue;
      if (/^temperature_(sensor|fan) /.test(o)) add(o, clean(bare(o)));
      if (/^nevermore /.test(o)) {
        add(o + '.intake_temperature', clean(bare(o)) + ' intake');
        add(o + '.exhaust_temperature', clean(bare(o)) + ' exhaust');
      }
    }
    return unique(out);
  }
  // sure = safe to put on the screen unasked. Other pins could be anything, a power supply for example, so those are only offered.
  // Strips run by the led_effect add-on: a plain SET_LED is painted over at once, so those are switched through their effects.
  // An effect that is one steady colour is a light. Off stops everything on the same LEDs, and nothing on others.
  function ledEffects(objects, settings, strip) {
    const all = objects
      .filter(o => /^led_effect /.test(o))
      .map(o => {
        const s = settings[o.toLowerCase()] || settings[o] || {},
          rows = k =>
            String(s[k] || '')
              .split('\n')
              .map(x => x.trim())
              .filter(Boolean);
        return {
          n: bare(o),
          leds: rows('leds'),
          layers: rows('layers'),
          auto: /^true$/i.test(s.autostart),
          err: /^true$/i.test(s.run_on_error),
        };
      })
      .filter(
        e =>
          !e.err &&
          e.leds.length == 1 &&
          e.leds[0].replace(/\s*\(.*/, '').toLowerCase() == strip.replace(' ', ':').toLowerCase()
      )
      .sort((a, b) => b.auto - a.auto);
    const still = all.filter(e => e.layers.length == 1 && /^static\s/i.test(e.layers[0])),
      use = still.length ? still : all.filter(e => e.auto).slice(0, 1),
      seen = {};
    return use
      .filter(e => !seen[e.leds[0]] && (seen[e.leds[0]] = 1))
      .map(e => ({
        name: clean(still.length ? e.n.replace(/^set_/i, '') : bare(strip)),
        on: `SET_LED_EFFECT EFFECT=${e.n}`,
        off: `STOP_LED_EFFECTS LEDS="${e.leds[0]}"`,
        state: `led_effect ${e.n}.enabled`,
        sure: true,
      }));
  }
  function switches(objects, settings = {}) {
    const out = [],
      cf = o => settings[o.toLowerCase()] || settings[o] || {},
      light = /light|led|lamp|lumi/i;
    for (const o of objects) {
      const n = bare(o);
      if (/^_/.test(n)) continue;
      if (/^(neopixel|dotstar|led|pca9533|pca9632) /.test(o)) {
        const fx = ledEffects(objects, settings, o);
        if (fx.length) {
          out.push(...fx);
          continue;
        }
        const w =
          /W/i.test([].concat(cf(o).color_order || '').join()) || cf(o).white_pin ? ' WHITE=1' : '';
        out.push({
          name: clean(n),
          on: `SET_LED LED=${n} RED=1 GREEN=1 BLUE=1${w}`,
          off: `SET_LED LED=${n} RED=0 GREEN=0 BLUE=0${w && ' WHITE=0'}`,
          state: `${o}.color_data`,
          sure: true,
        });
      } else if (/^fan_generic /.test(o) && o != partFan(objects))
        out.push({
          name: clean(n),
          on: `SET_FAN_SPEED FAN=${n} SPEED=1`,
          off: `SET_FAN_SPEED FAN=${n} SPEED=0`,
          state: `${o}.speed`,
          sure: true,
        });
      else if (/^output_pin /.test(o) && cf(o).static_value == null) {
        const s = +cf(o).scale || 1;
        out.push({
          name: clean(n),
          on: `SET_PIN PIN=${n} VALUE=${s}`,
          off: `SET_PIN PIN=${n} VALUE=0`,
          state: `${o}.value`,
          sure: light.test(n),
        });
      }
    }
    return unique(out);
  }
  const partFan = objects =>
    objects.includes('fan')
      ? 'fan'
      : objects.find(o => /^fan_generic .*(part|cooling|blower)/i.test(o)) || '';
  const level = objects =>
    objects.includes('quad_gantry_level')
      ? ['QGL', 'QUAD_GANTRY_LEVEL']
      : objects.some(o => /^z_tilt(_ng)?$/.test(o))
        ? ['Z tilt', 'Z_TILT_ADJUST']
        : null;
  // AFC's own commands with the lane's real name. The BT_ macros take a number, which is not enough with more than one unit.
  const afcCmds = () => ({
    load: 'CHANGE_TOOL LANE={lane}',
    unload: 'TOOL_UNLOAD',
    eject: 'LANE_UNLOAD LANE={lane}',
  });
  // Macros worth a button when the web interface has no groups: not hidden, not built into every printer.
  const macros = (objects, settings = {}) =>
    objects
      .filter(o => /^gcode_macro /i.test(o))
      .map(o => o.slice(12))
      .filter(
        n =>
          !/^(_|T\d+$|(PAUSE|RESUME|CANCEL_PRINT|PRINT_START|START_PRINT|PRINT_END|END_PRINT|SET_PAUSE_NEXT_LAYER|SET_PAUSE_AT_LAYER|SET_PRINT_STATS_INFO)$)/i.test(
            n
          ) && !(settings['gcode_macro ' + n.toLowerCase()] || {}).rename_existing
      )
      .sort();

  // The settings file a new printer starts with.
  function conf({ objects = [], settings = {}, cams = [] } = {}) {
    const s = sensors(objects),
      sw = switches(objects, settings).filter(x => x.sure),
      afc = objects.includes('AFC'),
      cam = cams.length > 0,
      lv = level(objects),
      pf = partFan(objects),
      cmd = afcCmds(objects);
    const main = s.filter(x => /^(extruder\d*|heater_bed|heater_generic .*)$/.test(x.source)),
      more = s
        .filter(x => !main.includes(x) && /chamber|enclosure|toolhead/i.test(x.name))
        .slice(0, 2);
    const shown = [...main, ...more]
        .slice(0, 6)
        .map(x => x.name)
        .join(', '),
      graph = main
        .slice(0, 4)
        .map(x => x.name)
        .join(', '),
      c = (...a) => a.filter(Boolean).join(', '),
      yes = (x, t) => (x ? t : '');
    // Print comes first and takes the same share in every layout that has it, so Pause and Resume stay under the same finger.
    const row = (...a) => {
      const r = a.filter(Boolean).map(x => x.split(' ')),
        sum = r.reduce((n, x) => n + +x[1], 0);
      let left = 1170;
      return [
        'print 330',
        ...r.map(([k, n], i) => {
          const v = i == r.length - 1 ? left : Math.round((n * 1170) / sum);
          left -= v;
          return `${k} ${v}`;
        }),
      ].join(', ');
    };
    return `# Dashboard settings
#
# Edit this in Mainsail or Fluidd. The screen picks up a saved change by itself, no restart needed.
# The Setup button on the screen writes to this same file and leaves your comments alone.
# The names and commands below were found on this printer. Change any of them.

[dashboard]
auto_layout: yes              # switch layouts by itself when the printer's state changes
hold_after_arranging: 60      # seconds to leave your cards alone after you move, resize or pick a layout
layout_during_toolchange: yes # show the filament layout for loads and unloads during a print too. no = leave the cards alone then
finished_minutes: 20          # how long "finished" lasts before it counts as idle
stop_hold: 1                  # seconds the red STOP button must be held (0 = a single tap)
accent: grey                  # selected buttons: grey, red or blue
hide: none                    # cards you never want, for example: macros, lights

# Your own names for the cards. Leave one out to keep the normal name.
[titles]
# afc: Filament
# lights: Lights and fans

# ---------------------------------------------------------------- which layout when
# Pick a layout for each state. "stay" means leave whatever is on the screen.

[when]
idle: Idle
heating: Warm up
first_layer: First layer
printing: Printing
filament: ${afc ? 'Filament path' : 'stay'}
paused: Paused
finished: Finished
problem: ${afc ? 'Problem' : 'stay'}

# ---------------------------------------------------------------- layouts
# Cards: print, temps, afc, cam, macros, move, tune, lights, console, spools
# The number after a card is its share of the width. Leave it out for the normal size.
# "expanded" after a card opens it with room for more, for example: afc expanded, cam
# Cards this printer can't use are left out by themselves.
# Print is always first and 330 of 1500, so it stays in one spot when the layout switches and Resume is where Pause was.

[layout Idle]
cards: ${row('temps 408', 'move 376', 'macros 386')}

[layout Warm up]
cards: ${row('temps 720', yes(cam, 'cam 450'))}

# Tune is here for the Z offset. It goes away again once the first layer is done.
[layout First layer]
cards: ${row('tune 400', yes(cam, 'cam 770'), yes(!cam, 'temps 770'))}

[layout Printing]
cards: ${row('temps 375', yes(afc, 'afc 425'), yes(cam, 'cam 370'), yes(!afc && !cam, 'tune 360'))}

[layout Paused]
cards: ${row('temps 360', yes(afc, 'afc 440'), yes(cam, 'cam 370'), yes(!afc, 'move 380'))}

[layout Finished]
cards: ${row('temps 450', yes(sw.length, 'lights 290'), yes(cam, 'cam 430'))}
${
  afc
    ? `
# A wide AFC card (1040 or more) shows the filament path with every switch.
[layout Filament path]
cards: ${c('afc 1070', yes(cam, 'cam 260'))}

[layout Problem]
cards: ${row('afc 620', yes(cam, 'cam 550'), yes(!cam, 'temps 550'))}
`
    : ''
}
# No cards at all, just the background.
[layout Background]
cards: none

# ---------------------------------------------------------------- background
# Shown when no cards are open. Upload a picture next to this file, then pick it in Setup or name it here,
# with its folder if it is in one. Any size works, it is cropped to fill.

[background]
# Built in: columns, landscape, magma, nozzle, turbine, city, satin, gyroid, carbon, spool, strands
image: columns                # one of those, none (hexagons), or a picture of your own
clock: yes                    # time, date and what the printer is doing
behind_cards: 25              # the same picture, faint, behind the cards too: 25 is faint, 50 medium, 100 strong, 0 is off
when_asleep: yes              # also show it when Klipper's idle timeout has passed, or the connection is lost. Tap to get the cards back
awake_after_touch: 300        # seconds the cards stay after your last touch, while the printer sleeps

# ---------------------------------------------------------------- temperatures
# show = number on the Temps card.  graph = line on the graph.

[temps]
show: ${shown}
graph: ${graph}
graph_minutes: 10

# One section per sensor. The title is the name on the screen, so call it what you like (and use the same name above).
# source = the Klipper section, or one value inside it, like: nevermore Filter.intake_temperature
# quick = the one-tap temperatures on the keypad, for heaters. Up to three.
# The first eight listed get a graph colour, in this order.
${s
  .map(
    x => `
[sensor ${x.name}]
source: ${x.source}${x.quick.length ? `\nquick: ${x.quick.join(', ')}` : ''}
`
  )
  .join('')}
# ---------------------------------------------------------------- buttons
# The G-code behind the fixed buttons. "none" removes a button.

[buttons]
home: G28
level: ${lv ? lv[1] : 'none'}
level_name: ${lv ? lv[0] : 'Level'}

[tune]
part_fan: ${pf || 'none'}                 # the Klipper section of the part cooling fan

# ---------------------------------------------------------------- AFC filament changer
# {lane} is the lane's Klipper name (the safe choice), {number} its number and {tool} its T command. Unload means the lane in the toolhead.
# Weights come from Spoolman through AFC. A lane with no known weight shows a striped bar.

[afc]
load: ${cmd.load}
unload: ${cmd.unload}
eject: ${cmd.eject}
full_spool: 1000              # grams in a full spool, used only when Spoolman has no starting weight
low_spool: 100                # grams left when a lane is marked low
buffer_name: Buffer           # what the filament path calls it

# ---------------------------------------------------------------- cameras
# Names as they appear in Mainsail or Fluidd. The first one is shown first.

[cameras]
show: ${(cams.find(x => /nozzle|tool ?head/i.test(x.name)) || cams[0] || { name: '' }).name}
pictures_per_second: 2        # 0 = full video, which is too much for a small board
slow_down: yes                # fewer pictures while the printer's board is busy, hot or throttling

# ---------------------------------------------------------------- console
[console]
keyboard: right               # the keyboard's side: right or left. Drag it by its grip to move it
keyboard_size: half           # half leaves room for suggestions and the printer's answers, full = phone style

[spools]
full_screen: yes              # the Spools card takes the whole screen; closing it brings back the cards you had

# ---------------------------------------------------------------- macros
# Groups made in Mainsail are used as they are. Without any, all macros are listed.
# Or make your own groups here (remove the # marks). show_while can be: idle, printing, paused
#
# [macro_group Filament]
# macros: LOAD_FILAMENT, UNLOAD_FILAMENT
# show_while: idle, paused

# Locked macros are greyed out. * matches anything. "allow" wins over "lock".
# Everything starts locked while printing, because a macro could move the toolhead. Allow the ones you know are safe.
[macros]
lock_while_printing: *
allow_while_printing:
lock_while_paused: *HOME*, G28*, G32, *LEVEL*, *QGL*, *TILT*, *MESH*, *CALIBRAT*, *TEST*, *START*, *COOL*DOWN*, *SOAK*, *DELAYED*
allow_while_paused:

# ---------------------------------------------------------------- lights, fans and other switches
# on and off = the G-code to send.  state = the Klipper value that says whether it is on.
# More that were found on this printer are offered in Setup, under Switches.
${sw
  .map(
    x => `
[switch ${x.name}]
on: ${x.on}
off: ${x.off}
state: ${x.state}
`
  )
  .join('')}`;
  }
  return { sensors, switches, partFan, level, afcCmds, macros, conf };
})();
if (typeof module != 'undefined') module.exports = Detect;
