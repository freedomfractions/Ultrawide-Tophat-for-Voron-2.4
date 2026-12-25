// node test/unit.js
const assert = require('assert'),
  fs = require('fs'),
  path = require('path');
const Conf = require('../app/config.js'),
  Context = require('../app/context.js'),
  Detect = require('../app/detect.js'),
  def = fs.readFileSync(path.join(__dirname, '../examples/voron-2.4-box-turtle.conf'), 'utf8');
let n = 0;
const t = (name, f) => {
  f();
  n++;
  console.log('ok', name);
};

t('default file has no warnings', () => {
  const c = Conf.parse(def);
  assert.deepEqual(c.warn, []);
  assert.equal(c.when.first_layer, 'First layer');
  assert(c.layouts['First layer'].some(x => x[0] == 'tune'));
  assert(!c.layouts.Printing.some(x => x[0] == 'tune'));
  assert.deepEqual(c.cams, ['Nozzle Camera']);
  assert.equal(c.low, 100);
});
t('a layout can open cards expanded', () => {
  const c = Conf.parse('[layout Path]\ncards: afc expanded, cam 270, print 400 expanded');
  assert.deepEqual(c.layouts.Path, [
    ['afc', 0, true],
    ['cam', 270],
    ['print', 400, true],
  ]);
  assert.deepEqual(c.warn, []);
  assert(Conf.parse('[layout X]\ncards: afc wide').warn[0].includes('afc wide'));
});
t('camera slow-down: on by default, and its settings are read', () => {
  assert.deepEqual(Conf.parse(def).ease, { on: true, cpu: 70, temp: 75 });
  assert.deepEqual(
    Conf.parse('[cameras]\nslow_down: no\nslow_down_cpu: 60\nslow_down_temp: 70').ease,
    { on: false, cpu: 60, temp: 70 }
  );
});
t('set changes one line and keeps the comment', () => {
  const o = Conf.set(def, 'dashboard', 'auto_layout', 'no'),
    a = def.split('\n'),
    b = o.split('\n');
  assert.equal(a.length, b.length);
  const d = b.filter((l, i) => l != a[i]);
  assert.equal(d.length, 1);
  assert(/^auto_layout: no\s+# switch/.test(d[0]));
  assert.equal(Conf.parse(o).auto, false);
});
t('set adds a missing option and a missing section', () => {
  let o = Conf.set('[temps]\nshow: a\n\n[x]\ny: 1\n', 'temps', 'graph', 'a');
  assert.equal(o, '[temps]\nshow: a\ngraph: a\n\n[x]\ny: 1\n');
  o = Conf.set(def, 'layout My layout 1', 'cards', 'print 300, cam 400');
  assert.deepEqual(Conf.parse(o).layouts['My layout 1'], [
    ['print', 300],
    ['cam', 400],
  ]);
});
t('Windows line endings survive', () => {
  const o = Conf.set(def.replace(/\n/g, '\r\n'), 'temps', 'graph_minutes', '5');
  assert(!/[^\r]\n/.test(o));
  assert.equal(Conf.parse(o).minutes, 5);
  assert.deepEqual(Conf.parse(o).warn, []);
});
t('an emptied list stays empty', () => {
  const c = Conf.parse(Conf.set(def, 'temps', 'graph', ''));
  assert.deepEqual(c.graph, []);
  assert.deepEqual(c.warn, []);
});
t('mistakes are reported, not fatal', () => {
  const c = Conf.parse(
    'garbage\n[when]\nidle: Nope\n[layout A]\ncards: print, banana\n[temps]\nshow: Ghost\n'
  );
  assert.equal(c.warn.length, 4);
  assert.deepEqual(c.layouts.A, [['print', 0]]);
  assert.equal(c.when.idle, null);
});
t('an empty file still gives a usable screen', () =>
  assert(Conf.parse('').layouts.Printing.length)
);
t('a layout with no cards is fine', () => {
  const c = Conf.parse('[layout Bare]\ncards: none\n[background]\nimage: pics/a b.jpg  # mine\n');
  assert.deepEqual(c.layouts.Bare, []);
  assert.deepEqual(c.warn, []);
  assert.equal(c.bg, 'pics/a b.jpg');
  assert.equal(Conf.parse(def).bg, 'columns');
  assert.equal(Conf.parse(def).under, 25);
  assert.equal(Conf.parse(def).accent, 'gray');
  assert.equal(Conf.parse('[dashboard]\naccent: Red').accent, 'red');
  assert(Conf.parse('[dashboard]\naccent: pink').warn.length);
  assert.equal(Conf.parse('[background]\nimage: none').bg, '');
});
t('macro locks', () => {
  const c = Conf.parse(def);
  for (const m of ['BT_CHANGE_TOOL', 'G32', 'PARKBED', 'Cooldown', 'BLOBIFIER_CLEAN'])
    assert(Conf.glob(c.lockPrint, m), m);
  for (const m of ['SB_LEDS', 'SET_PAUSE_AT_LAYER']) assert(!Conf.glob(c.lockPrint, m), m);
});

const S = (o = {}) => ({
  webhooks: { state: 'ready' },
  AFC: { current_state: 'Idle', error_state: false },
  print_stats: { state: 'standby', filename: '', print_duration: 0 },
  gcode_move: { gcode_position: [0, 0, 40, 0] },
  virtual_sdcard: { progress: 0 },
  extruder: { target: 0 },
  heater_bed: { target: 0 },
  ...o,
});
const pr = (pd, z, prog = 0.001, more = {}) =>
  S({
    print_stats: { state: 'printing', filename: 'a', print_duration: pd },
    gcode_move: { gcode_position: [0, 0, z, 0] },
    virtual_sdcard: { progress: prog },
    ...more,
  });
t('a whole print, start to finish', () => {
  const c = new Context(),
    s = 1000;
  assert.equal(c.update(S(), 0), 'idle');
  assert.equal(c.update(S({ heater_bed: { target: 110 } }), 0), 'heating');
  assert.equal(c.update(pr(0, 0.1), 1 * s), 'heating'); // probing low before any filament: still getting ready
  assert.equal(c.update(pr(5, 12), 2 * s), 'heating'); // start purge up high
  assert.equal(c.update(pr(20, 0.25), 10 * s), 'first_layer');
  assert.equal(c.update(pr(30, 0.65), 20 * s), 'first_layer'); // Z hop
  assert.equal(c.update(pr(60, 0.25), 40 * s), 'first_layer');
  assert.equal(c.update(pr(80, 0.45), 60 * s), 'first_layer');
  assert.equal(c.update(pr(95, 0.45), 71 * s), 'printing'); // 30 s without first-layer height
  assert.equal(
    c.update(
      S({ print_stats: { state: 'complete', filename: 'a', print_duration: 500 } }),
      600 * s
    ),
    'finished'
  );
  assert.equal(
    c.update(
      S({ print_stats: { state: 'complete', filename: 'a', print_duration: 500 } }),
      600 * s + 21 * 60 * s
    ),
    'idle'
  );
});
t('screen started in the middle of a print', () =>
  assert.equal(new Context().update(pr(20000, 25, 0.7), 0), 'printing')
);
t("loads and unloads show the path at print start, mid-print and in AFC's own pause", () => {
  const b = { AFC: { current_state: 'Loading' } },
    c = new Context(),
    q = o => S({ print_stats: { state: 'paused', filename: 'a', print_duration: 5000 }, ...o });
  assert.equal(
    new Context().update(
      S({ print_stats: { state: 'printing', filename: 'a', print_duration: 0 }, ...b }),
      1e5
    ),
    'filament'
  );
  assert.equal(c.update(pr(20000, 25, 0.7), 1e5), 'printing');
  assert.equal(c.update(q(b), 1.1e5), 'filament');
  assert.equal(c.update(q(), 1.14e5), 'filament');
  assert.equal(c.update(q(), 1.3e5), 'paused');
  assert.equal(
    c.update(q({ AFC: { current_state: 'Loading', error_state: true } }), 1.4e5),
    'problem'
  );
});
t('filament changes mid-print can be left out', () => {
  const b = { AFC: { current_state: 'Loading' } };
  assert.equal(new Context().update(pr(20000, 25, 0.7, b), 1e5, { swap: false }), 'printing');
  assert.equal(new Context().update(pr(20000, 25, 0.7, b), 1e5), 'filament');
});
t('loading filament while idle, with a few seconds of linger', () => {
  const c = new Context();
  assert.equal(c.update(S({ AFC: { current_state: 'Ejecting' } }), 1e5), 'filament');
  assert.equal(c.update(S(), 1e5 + 4000), 'filament');
  assert.equal(c.update(S(), 1e5 + 9000), 'idle');
});
t('paused, AFC error, Klipper stopped', () => {
  assert.equal(new Context().update(S({ print_stats: { state: 'paused' } }), 0), 'paused');
  assert.equal(new Context().update(S({ AFC: { error_state: true } }), 0), 'problem');
  assert.equal(new Context().update(S({ webhooks: { state: 'shutdown' } }), 0), 'problem');
});

// ---------- what is found on other people's printers
const set = {
  'output_pin psu': {},
  'output_pin case_light': { scale: 255 },
  'output_pin fixed': { static_value: 1 },
  'neopixel strip': { color_order: ['GRBW'] },
  'gcode_macro m600': {},
  'gcode_macro g28': { rename_existing: 'G28.1' },
};
const odd = [
  'extruder',
  'extruder1',
  'heater_bed',
  'heater_generic Chamber',
  'temperature_sensor my[odd], name #1',
  'temperature_sensor x',
  'temperature_sensor X',
  'temperature_sensor VOC',
  'z_tilt',
  'fan_generic part_fan',
  'fan_generic exhaust',
  'output_pin psu',
  'output_pin case_light',
  'output_pin fixed',
  'output_pin _hidden',
  'neopixel strip',
  'led a_b',
  'gcode_macro M600',
  'gcode_macro _x',
  'gcode_macro T0',
  'gcode_macro G28',
  'gcode_macro PAUSE',
];
t('finds sensors whatever they are called', () => {
  const s = Detect.sensors(odd);
  assert.deepEqual(
    s.map(x => x.name),
    ['Nozzle', 'Nozzle 2', 'Bed', 'Chamber', 'My odd name 1', 'X', 'X 2']
  );
});
t('finds switches, and only lights and fans are switched on unasked', () => {
  const s = Detect.switches(odd, set),
    b = n => s.find(x => x.name == n);
  assert.deepEqual(
    s.map(x => x.name),
    ['Exhaust', 'Psu', 'Case light', 'Strip', 'A b']
  );
  assert.equal(b('Psu').sure, false);
  assert.equal(b('Case light').on, 'SET_PIN PIN=case_light VALUE=255');
  assert(b('Strip').on.endsWith('WHITE=1'));
  assert(!b('A b').on.includes('WHITE'));
});
t('strips run by led_effect are switched through their effects', () => {
  const st = (n, leds, layers, auto = 'False', err = 'False') => [
      'led_effect ' + n,
      { leds: '\n' + leds, layers: '\n' + layers, autostart: auto, run_on_error: err },
    ],
    fx = Object.fromEntries([
      st('set_case_leds_camera', 'neopixel:case_leds', 'static 0 0 top (0.5,0.5,0.5)'),
      st('set_case_leds', 'neopixel:case_leds', 'static 0 0 top (1.0, 1.0, 1.0)', 'True'),
      st('change', 'neopixel:case_leds', 'breathing 3 1 top (0,0,1)'),
      st('alarm', 'neopixel:case_leds', 'static 0 0 top (1,0,0)', 'False', 'True'),
      st('set_nozzle_leds', 'neopixel:sb_leds (9,10)', 'static 0 0 top (0,0,0,1)'),
      st('rainbow', 'neopixel:sb_leds (1-8)', 'gradient 1 1 add (1,0,0),(0,1,0)', 'True'),
      st('glow', 'neopixel:ring', 'breathing 3 1 top (1,0,0)', 'True'),
    ]);
  const o = [
      'neopixel sb_leds',
      'neopixel case_leds',
      'neopixel ring',
      'neopixel plain',
      ...Object.keys(fx),
    ],
    s = Detect.switches(o, fx),
    q = n => s.find(x => x.name == n);
  assert.deepEqual(
    s.map(x => x.name),
    ['Nozzle leds', 'Case leds', 'Ring', 'Plain']
  );
  assert.equal(q('Case leds').on, 'SET_LED_EFFECT EFFECT=set_case_leds');
  assert.equal(q('Case leds').off, 'STOP_LED_EFFECTS LEDS="neopixel:case_leds"');
  assert.equal(q('Case leds').state, 'led_effect set_case_leds.enabled');
  assert.equal(q('Nozzle leds').off, 'STOP_LED_EFFECTS LEDS="neopixel:sb_leds (9,10)"');
  assert(q('Plain').on.startsWith('SET_LED LED=plain'));
  const c = Conf.parse(Detect.conf({ objects: o, settings: fx }));
  assert.deepEqual(c.warn, []);
  assert.equal(
    c.switches.find(x => x.name == 'Nozzle leds').off,
    'STOP_LED_EFFECTS LEDS="neopixel:sb_leds (9,10)"'
  );
});
t('Print keeps its place and size in every layout', () => {
  for (const afc of [0, 1])
    for (const cam of [0, 1])
      for (const lit of [0, 1]) {
        const l = Conf.parse(
          Detect.conf({
            objects: [
              'extruder',
              'heater_bed',
              ...(afc ? ['AFC'] : []),
              ...(lit ? ['neopixel a'] : []),
            ],
            settings: {},
            cams: cam ? [{ name: 'Nozzle' }] : [],
          })
        ).layouts;
        let n = 0;
        for (const k in l) {
          const i = l[k].findIndex(x => x[0] == 'print');
          if (i < 0) continue;
          n++;
          assert.equal(i, 0, k);
          assert.equal(l[k][0][1], 330);
          assert.equal(
            l[k].reduce((a, x) => a + x[1], 0),
            1500,
            k
          );
        }
        assert.equal(n, afc ? 7 : 6);
      }
});
t('renaming a sensor or switch changes its section and the Temps lists, and nothing else', () => {
  const o =
    '# Bed here\r\n[temps]\r\nshow: Nozzle, Bed, Bedside  # Bed\r\ngraph: Bed\r\n\r\n[sensor  Bed]\r\nsource: heater_bed\r\n\r\n[switch Bed]\r\non: BED\r\noff: X\r\n';
  const n = Conf.rename(o, 'sensor', 'Bed', 'Build $& plate');
  assert.equal(
    n,
    o
      .replace('Nozzle, Bed, Bedside', 'Nozzle, Build $$& plate, Bedside')
      .replace('graph: Bed', 'graph: Build $$& plate')
      .replace('[sensor  Bed]', '[sensor Build $$& plate]')
  );
  assert.equal(Conf.rename(o, 'switch', 'bed', 'Lamp'), o.replace('[switch Bed]', '[switch Lamp]'));
});
t('levelling, part fan and macros', () => {
  assert.equal(Detect.level(odd)[1], 'Z_TILT_ADJUST');
  assert.equal(Detect.level([]), null);
  assert.equal(Detect.partFan(odd), 'fan_generic part_fan');
  assert.equal(Detect.partFan(['fan', 'fan_generic part_fan']), 'fan');
  assert.deepEqual(Detect.macros(odd, set), ['M600']);
});
t('the file made for any printer reads back clean', () => {
  for (const o of [
    [],
    ['extruder'],
    odd,
    ['extruder', 'heater_bed', 'AFC', 'gcode_macro BT_CHANGE_TOOL', 'quad_gantry_level', 'fan'],
  ])
    for (const cams of [[], [{ name: 'Cam 1' }]]) {
      const c = Conf.parse(Detect.conf({ objects: o, settings: set, cams }));
      assert.deepEqual(c.warn, []);
      assert(!c.switches.some(x => x.name == 'Psu'));
      assert(c.show.length <= 6);
      for (const k in c.when) assert(c.when[k] === null || c.layouts[c.when[k]]);
    }
});
t('every macro starts locked while printing, and allow wins', () => {
  const c = Conf.parse(
    Detect.conf({ objects: odd }).replace('allow_while_printing:', 'allow_while_printing: M600')
  );
  assert(Conf.glob(c.lockPrint, 'ANY'));
  assert(Conf.glob(c.okPrint, 'M600'));
});
t('AFC commands name the lane itself, so a second unit works', () => {
  const c = Detect.afcCmds();
  assert.equal(c.load, 'CHANGE_TOOL LANE={lane}');
  assert.equal(c.eject, 'LANE_UNLOAD LANE={lane}');
});
t('a nozzle camera is picked before the others', () => {
  const show = n => Conf.parse(Detect.conf({ cams: n.map(name => ({ name })) })).cams.join();
  assert.equal(show(['Interior Camera', 'Nozzle Camera']), 'Nozzle Camera');
  assert.equal(show(['Lid', 'Door']), 'Lid');
  assert.equal(show([]), '');
});
t('buttons, titles, hidden cards and macro groups', () => {
  const c = Conf.parse(
    '[buttons]\nhome: MY_HOME\nlevel: none\n[titles]\nafc: Filament\nnope: x\n[dashboard]\nhide: Macros\n[macro_group A b]\nmacros: X, Y\nshow_while: paused\n[afc]\nload: LOAD {lane}\neject: none\n'
  );
  assert.equal(c.home, 'MY_HOME');
  assert.equal(c.level, '');
  assert.equal(c.titles.afc, 'Filament');
  assert.deepEqual(c.hide, ['macros']);
  assert.equal(c.groups[0].macros.length, 2);
  assert(!c.groups[0].showInPrinting && c.groups[0].showInPause);
  assert.equal(c.afc.eject, '');
  assert.equal(c.afc.unload, null);
  assert.equal(c.warn.length, 1);
});
// ---- the filament's tip
{
  const Trip = require('../app/trip.js'),
    set = (o = {}) => ({
      afc: {
        long_moves_speed: 125,
        long_moves_accel: 250,
        short_moves_speed: 50,
        short_moves_accel: 300,
        rev_long_moves_speed_factor: 1.2,
        homing_enabled: true,
        tool_max_unload_attempts: 4,
        ...o,
      },
      'afc_hub turtle_1': {
        hub_clear_move_dis: 65,
        afc_bowden_length: 1741.5,
        afc_unload_bowden_length: 1741.5,
      },
    });
  const rig = (o = {}) => {
    Trip.reset();
    const r = {
      T: 100,
      ok: true,
      set: set(),
      L: [1, 2].map(n => ({
        id: 'lane' + n,
        unit: 'Turtle_1',
        hub: 'Turtle_1',
        extruder: 'extruder',
        endstops: 'hub',
        load: true,
        prep: true,
        loaded_to_hub: true,
        tool_loaded: false,
      })),
      status: {
        AFC: { current_state: 'Idle', current_lane: null, error_state: false },
        extruder: { target: 265, temperature: 265 },
        'AFC_hub Turtle_1': { state: false, afc_bowden_length: 1741.5 },
        'AFC_extruder extruder': {
          tool_start: 'a',
          tool_end: 'b',
          tool_start_status: false,
          tool_end_status: false,
          tool_stn: 15,
          tool_load_speed: 25,
          tool_stn_unload: 105.9,
        },
      },
      ...o,
      go(dt = 0, sw, afc) {
        r.T += dt;
        if (sw != null) {
          r.status['AFC_hub Turtle_1'].state = sw[0] == '1';
          r.status['AFC_extruder extruder'].tool_start_status = sw[1] == '1';
          r.status['AFC_extruder extruder'].tool_end_status = sw[2] == '1';
        }
        if (afc) Object.assign(r.status.AFC, afc);
        Trip.see({
          status: r.status,
          set: r.set,
          lanes: r.L,
          moving: !['Idle', 'Error', 'Initialized'].includes(r.status.AFC.current_state),
          ok: r.ok,
          t: r.T,
        });
        return r;
      },
      at: () => Trip.at(r.T),
      say: () => {
        const t = Trip.tell(x => x);
        return t ? t.say + ' / ' + t.why.join(' ') : null;
      },
    };
    return r;
  };
  const load = { current_state: 'Loading', current_lane: 'lane1' },
    unload = { current_state: 'Unloading', current_lane: 'lane1' },
    err = { current_state: 'Error', error_state: true },
    idle = { current_state: 'Idle', current_lane: null };
  const near = (a, b, e = 0.01) => assert(Math.abs(a - b) < e, `${a} is not ${b}`);
  t('tip: a whole load, stretch by stretch', () => {
    const r = rig().go();
    assert.equal(r.at(), null);
    r.go(1, '000', load);
    assert.equal(r.at().kind, 'feed');
    near(r.at().n, 0.62);
    r.go(1.4);
    assert(r.at().n > 0.97 && r.at().n < 1);
    r.go(0.3, '100');
    assert.equal(r.at().kind, 'main');
    near(r.at().n, 0);
    r.go(7.216);
    near(r.at().n, 0.5);
    r.go(7.6);
    near(r.at().n, 0.97);
    r.go(0.1, '110');
    assert.equal(r.at(), null, 'the gears are not known yet');
    r.go(2.2, '111');
    assert.equal(r.at().kind, 'tail');
    r.go(0.3);
    near(r.at().n, 0.5, 0.02);
    r.L[0].tool_loaded = true;
    r.go(20, null, idle);
    assert.equal(r.at(), null);
    assert.equal(r.say(), null);
    const g = rig().go().go(1, '000', load).go(1, '100').go(14, '110');
    assert.equal(g.at().kind, 'gears', 'remembered from the first load');
    g.go(1.1);
    near(g.at().n, 0.5, 0.02);
  });
  t('tip: an unload goes back to the lane, and parks', () => {
    const r = rig();
    r.L[0].tool_loaded = true;
    r.go(0, '111').go(1, null, unload).go(8, '110').go(0.3, '100');
    assert.equal(r.at().kind, 'main');
    near(r.at().n, 1);
    r.go(7.216);
    near(r.at().n, 0.5);
    r.go(7);
    r.go(0.2, '000');
    assert.equal(r.at().kind, 'park');
    near(r.at().n, 1);
    r.L[0].tool_loaded = false;
    r.go(0.74, null, idle);
    assert.equal(r.at().lane, 'lane1');
    near(r.at().n, 0.81, 0.02);
    r.go(0.7);
    near(r.at().n, 0.62, 0.01);
    r.go(0.5);
    assert.equal(r.at(), null);
    assert.equal(r.say(), null);
  });
  t('tip: waits for the nozzle to be hot', () => {
    const r = rig().go();
    r.status.extruder = { target: 265, temperature: 200 };
    r.go(0, '000', load).go(20);
    assert.equal(r.at(), null);
    r.status.extruder.temperature = 262;
    r.go(1);
    assert.equal(r.at().kind, 'feed');
  });
  t('tip: lengths and speeds', () => {
    const x = rig().L[0],
      b = (L, dir, o = {}, h = {}) =>
        (
          Trip.bowden(
            { AFC: {}, 'AFC_hub Turtle_1': { afc_bowden_length: L } },
            { ...set(o), 'afc_hub turtle_1': h },
            x,
            dir
          ) || {}
        ).T;
    near(b(1741.5, 1), 14.432);
    near(b(1741.5, -1), 14.432);
    near(b(2000, 1), 16.5);
    near(b(1741.5, -1, { homing_enabled: false }), 12.21);
    near(b(1741.5, -1, {}, { afc_bowden_length: 1741.5, afc_unload_bowden_length: 1500 }), 12.5);
    near(b(40, 1), 0.8);
    for (const L of [0, 900, 1725]) assert.equal(b(L, 1), undefined);
    assert.equal(b(1500, 1, { long_moves_speed: null }), undefined);
  });
  t('tip: no length, no tip, and no claims', () => {
    const r = rig();
    r.status['AFC_hub Turtle_1'].afc_bowden_length = 900;
    r.go().go(0, '000', load).go(1, '100').go(5);
    assert.equal(r.at(), null);
    r.go(1, null, err);
    assert(/somewhere between/.test(r.say()));
  });
  t('tip: far too late', () => {
    const r = rig().go().go(0, '000', load).go(1, '100').go(19);
    assert(r.at());
    assert(!Trip.late(r.T));
    r.go(2);
    assert.equal(r.at(), null);
    assert(Trip.late(r.T));
    r.go(3, '110');
    assert(!Trip.late(r.T));
  });
  t('tip: a flickering hub switch does not start it over', () => {
    const r = rig().go().go(0, '000', load).go(1, '100').go(0.3, '000').go(0.3, '100').go(6.616);
    near(r.at().n, 0.5);
  });
  t('fault: stopped halfway, both ways', () => {
    let r = rig().go().go(0, '000', load).go(1, '100').go(5.21, null, err);
    assert(
      r
        .say()
        .startsWith('lane1 stopped on its way in / Its tip is about 620 mm past the hub, of 1740.'),
      r.say()
    );
    r = rig();
    r.L[0].tool_loaded = true;
    r.go(0, '111').go(1, null, unload).go(1, '100').go(5.21, null, err);
    assert(/way back .* about 1120 mm past/.test(r.say()), r.say());
  });
  t('fault: fed all of it, or pulled all of it back', () => {
    let r = rig().go().go(0, '000', load).go(1, '100').go(30, null, err);
    assert(/didn't reach the toolhead .* fed all 1740 mm/.test(r.say()), r.say());
    r = rig();
    r.L[0].tool_loaded = true;
    r.go(0, '111').go(1, null, unload).go(1, '100').go(30, null, err);
    assert(/didn't clear the hub .* all 1740 mm/.test(r.say()), r.say());
  });
  t('fault: never got to the hub, or past the gears', () => {
    assert(/isn't in the hub/.test(rig().go().go(0, '000', load).go(9, null, err).say()));
    assert(
      /stopped at the extruder .* not Out/.test(
        rig().go().go(0, '000', load).go(1, '100').go(14, '110').go(9, null, err).say()
      )
    );
  });
  t('fault: the toolhead switch stays on when unloading', () => {
    const r = rig();
    r.L[0].tool_loaded = true;
    r.go(0, '111').go(1, null, unload).go(8, '110').go(9, null, err);
    assert(/^Toolhead In still sees filament .* back about 420 mm/.test(r.say()), r.say());
  });
  t('fault: a piece left in the toolhead', () => {
    const r = rig().go(0, '010');
    assert(/^Toolhead In sees filament .*piece left behind/.test(r.say()), r.say());
    assert(Trip.bad.tin && !Trip.bad.tout);
    r.go(1, null, load).go(1, '110');
    assert.equal(r.at().kind, 'main', 'the hub does not make it look arrived');
    r.go(1, null, err);
    assert(/isn't loaded \/ Toolhead In was on before/.test(r.say()), r.say());
    r.go(1, '000', idle);
    r.status.AFC.error_state = false;
    r.go(1).go(4);
    assert.equal(r.say(), null, 'gone once it is cleared');
    const l = rig();
    l.L[0].tool_loaded = true;
    l.go(0, '011');
    assert.equal(l.say(), null, 'not while a lane is loaded');
  });
  t('fault: Klipper stops mid-way, and the guess survives the restart', () => {
    const r = rig().go().go(0, '000', load).go(1, '100').go(5);
    r.ok = false;
    r.go(0.21);
    assert(/620 mm/.test(r.say()), r.say());
    Trip.see({ status: {}, set: {}, lanes: [], moving: false, ok: false, t: r.T });
    r.ok = true;
    r.status.AFC = { current_state: 'Initialized', current_lane: null, error_state: false };
    r.go(20, '000').go(1, '100').go(10);
    assert(/620 mm/.test(r.say()));
    r.go(5, '000').go(4);
    assert.equal(r.say(), null);
  });
  t('fault: sentences fit next to the path', () => {
    for (const [sw, st, o] of [
      ['100', load],
      ['110', load],
      ['000', load],
      ['111', load],
    ]) {
      const r = rig().go().go(0, '000', load).go(1, sw).go(30, null, err),
        x = Trip.tell(() => 'Lane 3 (T3)');
      assert(x.say.length < 42, x.say);
      for (const w of x.why) assert(w.length < 60, w);
    }
  });
}
{
  const C = require('../app/colors.js'),
    row = (name, color_hex, o = {}) => ({
      id: name + (o.id || ''),
      manufacturer: 'Polymaker',
      name,
      material: 'ABS',
      weight: 1000,
      diameter: 1.75,
      color_hex,
      ...o,
    });
  t('colors: a hex code gets the name a person would give it', () => {
    for (const [hex, name] of Object.entries({
      474648: 'Dark Gray',
      '8C8D93': 'Gray',
      '000000': 'Black',
      '16161A': 'Black',
      FFFFFF: 'White',
      '003276': 'Dark Blue',
      E42424: 'Red',
    }))
      assert.equal(C.colorLike(hex).name, name, hex);
    assert.equal(C.colorLike('2B2B2B').family, 'Black');
    assert.equal(C.colorLike('4A4A4A').family, 'Gray');
    assert.equal(C.colorLike('FFFFFF').family, 'White');
    assert.notEqual(C.colorLike('F0EBE8').family, 'Clear');
  });
  t('colors: every plain color is one of its own shades, and all are real colors', () => {
    for (const [n, h] of C.COLORS) {
      assert(
        C.shades(n).some(x => x[0] == n && x[1] == h),
        n
      );
      for (const x of C.shades(n)) assert(/^[0-9A-F]{6}$/.test(x[1]), x.join());
      assert.equal(new Set(C.shades(n).map(x => x[1])).size, C.shades(n).length, n);
    }
  });
  t("colors: the maker's list has one of each, for 1.75 mm, without the words they share", () => {
    const l = C.makerColors(
      [
        row('PolyLite™ White', 'F0EBE8'),
        row('PolyLite™ Dark Grey', '474648', { weight: 3000, id: 3 }),
        row('PolyLite™ Dark Grey', '474648'),
        row('PolyLite™ Dark Grey', '474648', { diameter: 2.85, id: 285 }),
        row('PolyLite™ Red', 'F3442B80'),
        row('PolyLite™ Pine', '112233', { material: 'ASA' }),
        row('PolyLite™ No color', null),
        row('Black', '000000', { manufacturer: 'Sunlu' }),
      ],
      'polymaker',
      'ABS'
    );
    assert.deepEqual(
      l.map(c => c.short),
      ['Dark Gray', 'White', 'Red']
    );
    assert.equal(l[1].family, 'White'); // the maker says so, the color is a little warm
    assert.equal(l[0].name, 'PolyLite Dark Gray');
    assert.equal(l[0].weight, 1000);
    assert.equal(l[2].hex, 'F3442B');
  });
  t('colors: two colors in one filament, and a single color keeps its whole name', () => {
    const [c, ...more] = C.makerColors(
      [
        row('Dual Flamingo', null, {
          color_hexes: ['EAADBD', 'ED2F2E'],
          multi_color_direction: 'coaxial',
        }),
      ],
      'Polymaker',
      'ABS'
    );
    assert.equal(more.length, 0);
    assert.deepEqual(
      [c.short, c.hexes, c.along],
      ['Dual Flamingo', ['EAADBD', 'ED2F2E'], 'coaxial']
    );
  });
  t('colors: makers as people write them', () => {
    const rows = [
      row('Jade', '00AA66', { manufacturer: 'Bambu Lab', material: 'PLA' }),
      row('Teal', '00AAAA', { manufacturer: '3D-Fuel', material: 'PLA+' }),
      row('Lime', 'AAFF00', { manufacturer: 'eSUN', material: 'PLA-CF' }),
    ];
    const of = (m, mat = 'PLA') => C.makerColors(rows, m, mat).map(c => c.name);
    assert.deepEqual(of('Bambu'), ['Jade']);
    assert.deepEqual(of('3D Fuel'), ['Teal']);
    assert.deepEqual(of('ESUN Filament'), ['Lime']);
    assert.deepEqual(of('Gizmodorks'), []);
    assert.deepEqual(of('eS'), []);
    assert.deepEqual(of(''), []);
    assert.deepEqual(of('Bambu Lab', 'PL'), []);
  });
  t('colors: American spelling', () => {
    assert.equal(C.american('PolyLite™ Dark Grey'), 'PolyLite Dark Gray');
    assert.equal(C.american('GREY / Greyish / Greyhound'), 'GRAY / Grayish / Greyhound');
  });
}
t('the old spelling of gray still works', () => {
  const c = Conf.parse('[dashboard]\naccent: grey');
  assert.equal(c.accent, 'gray');
  assert.deepEqual(c.warn, []);
});
console.log(n, 'passed');
