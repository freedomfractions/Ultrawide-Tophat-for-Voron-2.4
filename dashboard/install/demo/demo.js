// A pretend printer with the same interface as Moonraker. Nothing here uses the network.
window.DEMO = (() => {
  const D = structuredClone(DEMO_DATA),
    KIND = location.hash.slice(1);
  let conf = KIND ? null : DEFAULT_CONF;
  // #basic = a plain printer with two nozzles, no filament changer and nothing set up.  #big = two AFC units with other names, no buffer.  #bare = hardly anything.
  if (KIND) {
    const s = D.status,
      keep = /^(webhooks|print_stats|virtual_sdcard|gcode_move|toolhead|extruder|heater_bed)$/;
    if (KIND != 'big') for (const k in s) if (!keep.test(k)) delete s[k];
    const mac = (...n) => {
      D.settings = Object.fromEntries(
        Object.entries(D.settings).filter(([k]) => !/^gcode_macro/.test(k))
      );
      for (const m of n) {
        D.settings['gcode_macro ' + m.toLowerCase()] = { gcode: '' };
        s['gcode_macro ' + m] = {};
      }
    };
    if (KIND == 'bare') {
      delete s.heater_bed;
      D.webcams = [];
      D.macros = null;
      mac();
    }
    if (KIND == 'basic') {
      Object.assign(s, {
        extruder1: { temperature: 31, target: 0 },
        z_tilt: { applied: false },
        'fan_generic part_cooling': { speed: 0.4 },
        'fan_generic exhaust': { speed: 0 },
        'output_pin psu': { value: 1 },
        'output_pin case_light': { value: 0 },
        'neopixel bar_1': { color_data: [[0, 0, 0, 0]] },
        'temperature_sensor chamber_ntc': { temperature: 38 },
        'temperature_fan mcu_fan': { temperature: 41, target: 45 },
      });
      D.settings['neopixel bar_1'] = { color_order: ['GRBW'] };
      D.settings['output_pin psu'] = {};
      D.settings['output_pin case_light'] = { scale: 255 };
      D.webcams = [];
      D.macros = null;
      mac(
        'LOAD_FILAMENT',
        'UNLOAD_FILAMENT',
        'PAUSE',
        'T0',
        '_HELPER',
        'PRINT_START',
        'Clean_Nozzle'
      );
    }
    if (KIND == 'big') {
      const old = [1, 2, 3, 4].map(i => s['AFC_stepper lane' + i]),
        names = ['A1', 'A2', 'A3', 'A4', 'B1', 'B2', 'B3', 'B4'];
      for (const k in s)
        if (/^AFC_|^filament_switch|^neopixel|^gcode_macro BT_/.test(k)) delete s[k];
      names.forEach(
        (n, i) =>
          (s['AFC_lane ' + n] = {
            ...old[i % 4],
            name: n,
            unit: i < 4 ? 'Left' : 'Right',
            hub: i < 4 ? 'hub_left' : 'hub_right',
            extruder: 'extruder',
            buffer: null,
            lane: (i % 4) + 1,
            map: ['T' + i],
            current_map: 'T' + i,
            tool_loaded: i == 5,
          })
      );
      Object.assign(s, {
        'AFC_hub hub_left': { state: false },
        'AFC_hub hub_right': { state: true },
        'AFC_extruder extruder': {
          tool_start: 'PA1',
          tool_end: null,
          tool_start_status: true,
          tool_end_status: false,
        },
      });
      Object.assign(s.AFC, {
        lanes: names,
        hubs: ['hub_left', 'hub_right'],
        buffers: [],
        extruders: ['extruder'],
      });
    }
  }
  const st = D.status,
    h = {};
  let scene = 'printing',
    clock = null;
  const emit = (e, ...a) => h[e] && h[e](...a),
    push = o => {
      for (const k in o) st[k] = { ...st[k], ...o[k] };
      emit('notify_status_update', structuredClone(o));
    };
  // A pretend Spoolman (made-up spools; lanes 1-4 hold #10, #6, #9, #11 as in data.json) and a pretend NFC reader.
  const V = [
    [1, 'Sunlu', 129],
    [2, 'Polymaker', 140],
    [3, 'Inland', 221],
    [4, 'Prusament', 201],
  ].map(([id, name, w]) => ({ id, name, empty_spool_weight: w, extra: {} }));
  const FIL = [
    [1, 1, 'Black ABS', 'ABS', '000000'],
    [2, 1, 'Red ABS', 'ABS', 'E42424'],
    [3, 2, 'PolyLite ABS Teal', 'ABS', '049DB3'],
    [4, 3, 'ABS Natural', 'ABS', 'EDE6D6'],
    [5, 2, 'PolyLite PLA White', 'PLA', 'F2F2F2'],
    [6, 4, 'PETG Galaxy Black', 'PETG', '2B2B33'],
    [7, 2, 'PolyLite ASA Orange', 'ASA', 'F07A1E'],
  ].map(([id, v, name, material, color_hex]) => ({
    id,
    vendor: V[v - 1],
    name,
    material,
    color_hex,
    density: 1.04,
    diameter: 1.75,
    weight: 1000,
    settings_extruder_temp: material == 'PLA' ? 215 : material == 'PETG' ? 245 : 260,
    settings_bed_temp: material == 'PLA' ? 60 : material == 'PETG' ? 80 : 105,
  }));
  const day = n => new Date(Date.now() - n * 864e5).toISOString();
  const SPOOLS = [
    [10, 3, 582, 2, ['04A1B2C3D4E5F6']],
    [6, 2, 882, 1, []],
    [9, 1, 136, 0, ['04C3D2E1F0A9B8']],
    [11, 1, 205, 0, ['0488776655443B']],
    [2, 4, 955, 30, ['04D2D2E1F0A9C1']],
    [3, 5, 740, 12, []],
    [4, 7, 1000, null, []],
    [5, 2, 0, 60, ['04FF00112233AA'], true],
  ].map(([id, f, g, used, tags, archived]) => ({
    id,
    filament: FIL[f - 1],
    initial_weight: 1000,
    remaining_weight: g,
    used_weight: 1000 - g,
    remaining_length: g * 400,
    first_used: used == null ? null : day(used + 5),
    last_used: used == null ? null : day(used),
    location: 'Storage',
    archived: !!archived,
    tags: tags.map(uid => ({ uid, format: 'ntag', added: day(40) })),
  }));
  // A small piece of the catalog Spoolman carries (names and colors from SpoolmanDB, MIT license)
  const CATALOG = [
    [
      'Polymaker',
      'ABS',
      140,
      'PolyLite Black:16161A|PolyLite Blue:003276|PolyLite Dark Grey:474648|PolyLite Dark Purple:292036|PolyLite Galaxy Black:474648|PolyLite Galaxy Dark Grey:474648|PolyLite Galaxy Orange:F57517|PolyLite Galaxy Purple:6545A5|PolyLite Galaxy Teal:2DCCD3|PolyLite Gold:BD6200|PolyLite Green:479161|PolyLite Grey:8C8D93|PolyLite Light Blue:8EDBEB|PolyLite Lime:C4D100|PolyLite Metallic Blue:043371|PolyLite Metallic Green:3D441E|PolyLite Natural:E2E0C9|PolyLite Neon Green:77F0A2|PolyLite Neon Magenta:F6162E|PolyLite Neon Orange:FE602B|PolyLite Neon Yellow:FFC001|PolyLite Orange:F57517|PolyLite Pink:FFA7C4|PolyLite Purple:6545A5|PolyLite Red:F3442B|PolyLite Teal:01ACBA|PolyLite White:F0EBE8|PolyLite Yellow:EDA900',
    ],
    [
      'Sunlu',
      'ABS',
      129,
      'Black:000000|Blue (Klein Blue):1729AB|FR Black:000000|FR Natural:F6F2E8|Green:1DAA27|Grey:75787B|Red:BC2726|White:FFFFFF',
    ],
    [
      'Polymaker',
      'PLA',
      140,
      'PolyLite CosPLA Version A:B1B1B1|PolyLite CosPLA Version B:B1B1B1|PolyLite Aqua Blue:39B9DB|PolyLite Azure Blue:0066D9|PolyLite Beige:C6AD74|PolyLite Black:08090D|PolyLite Blue:003776|PolyLite Brown:55331A|PolyLite Cream:E5C8A2|PolyLite Dark Blue:041B3D|PolyLite Green:06924D|PolyLite Grey:8C9099|PolyLite Jungle Green:446B20|PolyLite LW Black:4C4E56|PolyLite LW Bright Green:D0ED03|PolyLite LW Bright Orange:FA8423|PolyLite LW Bright Red:E81313|PolyLite LW Bright Yellow:FAD61B|PolyLite LW Grey:A2AAAD|PolyLite LW White:E1DCCD|PolyLite LW Wood:D2A273|PolyLite Lemon Yellow:F1D335|PolyLite Lime Green:DEDE00|PolyLite Magenta:F2306E|PolyLite Natural:E8E6D0|PolyLite Olive Green:857C00|PolyLite Orange:F67405|PolyLite Pink:F2306E|PolyLite Polymaker Teal:4CC0C7|PolyLite Purple:6C47B2|PolyLite Red:E72F1D|PolyLite Steel Grey:616469|PolyLite Stone Blue:40719A|PolyLite White:E2DEDB|PolyLite Wine Red:E0191E|PolyLite Yellow:F3B400|Panchroma Dual Camouflage (Dark Green-Brown):5F6244/795A4D|Panchroma Dual Chameleon (Teal-Yellow):61BCC3/F3C432|Panchroma Dual Flamingo (Pink-Red):EAADBD/ED2F2E|Panchroma Dual Foggy Orange (Grey-Orange):8A8C94/F88B17|Panchroma Dual Foggy Purple (Grey-Purple):8A8C94/9572BF|Panchroma Dual Glacier Blue (Ice-Blue):A4D0DF/0163A6',
    ],
  ].flatMap(([manufacturer, material, spool_weight, all]) =>
    all.split('|').map(x => {
      const [name, hex] = x.split(':'),
        many = hex.split('/');
      return {
        id: `${manufacturer}_${material}_${name}`.toLowerCase().replace(/[^a-z0-9]+/g, ''),
        manufacturer,
        name,
        material,
        density: material == 'PLA' ? 1.24 : 1.12,
        weight: 1000,
        spool_weight,
        diameter: 1.75,
        ...(many[1] ? { color_hexes: many, multi_color_direction: 'coaxial' } : { color_hex: hex }),
      };
    })
  );
  let next = null, // AFC's next spool
    active = null; // Moonraker's active spool
  const nope = (status_code, message) => ({ response: null, error: { status_code, message } });
  const spoolmanCall = (method, path, body, query) => {
    let m;
    const ok = response => ({ response: structuredClone(response), error: null });
    if (method == 'GET' && path == '/v1/spool') return ok(SPOOLS);
    if (method == 'GET' && path == '/v1/filament') return ok(FIL);
    if (method == 'GET' && path == '/v1/vendor') return ok(V);
    if (method == 'GET' && path == '/v1/location') return ok(['Storage', 'Dry box']);
    if (method == 'GET' && path == '/v1/external/filament/search') {
      const q = new URLSearchParams(query),
        o = +q.get('offset');
      return ok(
        CATALOG.filter(x =>
          q
            .get('query')
            .toLowerCase()
            .split(' ')
            .every(w => `${x.manufacturer} ${x.name} ${x.material}`.toLowerCase().includes(w))
        ).slice(o, o + +q.get('limit'))
      );
    }
    if ((m = path.match(/^\/v1\/filament\/(\d+)$/)) && method == 'PATCH')
      return ok(Object.assign(FIL[m[1] - 1], body));
    if (method == 'POST' && path == '/v1/filament') {
      const f = { ...body, id: FIL.length + 1, vendor: V.find(v => v.id == body.vendor_id) };
      FIL.push(f);
      return ok(f);
    }
    if (method == 'POST' && path == '/v1/spool') {
      const s = {
        ...body,
        id: Math.max(...SPOOLS.map(x => x.id)) + 1,
        filament: FIL.find(f => f.id == body.filament_id),
        used_weight: 0,
        archived: false,
        tags: [],
      };
      SPOOLS.push(s);
      return ok(s);
    }
    if ((m = path.match(/^\/v1\/spool\/(\d+)(\/tag(?:\/(\w+))?)?$/))) {
      const s = SPOOLS.find(x => x.id == m[1]);
      if (!s) return nope(404, 'No such spool');
      if (method == 'PATCH') {
        if (body.remaining_weight != null && !(body.initial_weight || s.initial_weight))
          return nope(400, 'remaining_weight can only be used if initial_weight is set.');
        return ok(Object.assign(s, body));
      }
      if (method == 'POST' && m[2]) {
        const h = SPOOLS.find(x => x.tags.some(t => t.uid == body.uid));
        if (h && h != s) return nope(409, `Tag ${body.uid} is linked to spool ${h.id}`);
        const fh = FIL.find(x => (x.tags || []).some(t => t.uid == body.uid));
        if (fh) return nope(409, `Tag ${body.uid} is linked to filament ${fh.id}`);
        if (!h) s.tags.push({ uid: body.uid, format: body.format, added: day(0) });
        return ok(s);
      }
      if (method == 'DELETE' && m[3]) {
        s.tags = s.tags.filter(t => t.uid != m[3]);
        return ok(null);
      }
    }
    if ((m = path.match(/^\/v1\/filament\/(\d+)\/tag(?:\/(\w+))?$/))) {
      const f = FIL.find(x => x.id == m[1]);
      f.tags = (f.tags || []).filter(t => t.uid != m[2]);
      if (method == 'POST') f.tags.push({ uid: body.uid, format: body.format });
      return ok(null);
    }
    return nope(404, 'Not in the demo');
  };
  // What the reader service sends for a tag: its contents and Spoolman's answer.
  const tagEvent = (uid, content, type = 'ntag215') => {
    const s = SPOOLS.find(x => x.tags.some(t => t.uid == uid));
    return {
      agent: 'tophat-nfc',
      event: 'tag',
      data: {
        uid,
        tech: type == 'ntag215' ? 'nfc-a' : 'nfc-v',
        type,
        ndef_status: content ? 'ok' : 'empty',
        records: [],
        content: content || null,
        spoolman: {
          matched_spool_id: s ? s.id : null,
          spool: s ? structuredClone(s) : null,
          matched_filament_id: null,
          filament: null,
          decoded: null,
        },
        time: Date.now() / 1000,
      },
    };
  };
  const F = D.meta.filename,
    wait = ms => new Promise(r => setTimeout(r, ms));
  // Each scene sets the same values the real printer reports.
  const HUB = 'AFC_hub Turtle_1',
    EX = 'AFC_extruder extruder',
    BUF = 'AFC_buffer Turtle_1',
    SWX = 'filament_switch_sensor Turtle_1_expanded',
    SWC = 'filament_switch_sensor Turtle_1_compressed';
  // Who is in the toolhead, and what each switch sees.
  const sens = (lane, hub = 1, i = 1, o = 1, inTool = 1) => ({
    [HUB]: { state: !!hub },
    [EX]: { tool_start_status: !!i, tool_end_status: !!o, lane_loaded: inTool ? lane : null },
    [BUF]: { active_lane: inTool ? lane : null, enabled: !!inTool },
    ...Object.fromEntries(
      [1, 2, 3, 4].map(n => [
        'AFC_stepper lane' + n,
        {
          prep: true,
          load: true,
          loaded_to_hub: true,
          tool_loaded: !!inTool && lane == 'lane' + n,
        },
      ])
    ),
  });
  if (!KIND)
    D.settings.afc = {
      long_moves_speed: 125,
      long_moves_accel: 250,
      short_moves_speed: 50,
      short_moves_accel: 300,
      tool_max_unload_attempts: 4,
      homing_enabled: true,
    };
  if (!KIND) D.settings['afc_hub turtle_1'] = { hub_clear_move_dis: 65 };
  // as long as the real thing: the hub's length at that speed, and a little extra
  const trip = () => wait((((st[HUB] || {}).afc_bowden_length || 400) / 125 + 0.95) * 1000);
  const base = {
    idle_timeout: { state: 'Ready' },
    webhooks: { state: 'ready', state_message: 'Printer is ready' },
    AFC: {
      current_state: 'Idle',
      current_lane: null,
      error_state: false,
      message: { message: '', type: '' },
    },
  };
  const P = (pd, prog, state = 'printing') => ({
    print_stats: { state, filename: F, print_duration: pd, total_duration: pd + 412 },
    virtual_sdcard: {
      progress: prog,
      file_position: Math.round(
        D.meta.gcode_start_byte + prog * (D.meta.gcode_end_byte - D.meta.gcode_start_byte)
      ),
    },
  });
  const T = (n, b) => ({ extruder: { target: n }, heater_bed: { target: b } }),
    Z = z => ({ gcode_move: { gcode_position: [176, 168, z, 0] } }),
    homed = x => ({ toolhead: { homed_axes: x ? 'xyz' : '' } });
  const X = {
    asleep: {
      ...P(0, 0, 'standby'),
      ...T(0, 0),
      ...Z(40),
      ...homed(0),
      idle_timeout: { state: 'Idle' },
    },
    idle: { ...P(0, 0, 'standby'), ...T(0, 0), ...Z(40), ...homed(0) },
    heating: { ...P(0, 0), ...T(150, 110), ...Z(40), ...homed(1) },
    first_layer: { ...P(240, 0.012), ...T(265, 110), ...Z(0.25), ...homed(1) },
    printing: { ...P(27826, 0.73), ...T(265, 108), ...Z(25.45), ...homed(1) },
    filament: {
      ...P(0, 0, 'standby'),
      ...T(265, 0),
      ...Z(40),
      ...homed(1),
      ...sens('lane2', 1, 0, 0, 0),
      AFC: { current_state: 'Loading', current_lane: 'lane2', error_state: false },
    },
    runout: {
      ...P(27826, 0.73, 'paused'),
      ...T(265, 108),
      ...Z(30),
      ...homed(1),
      'AFC_stepper lane4': { prep: false, load: false, tool_loaded: true },
    },
    paused: { ...P(27826, 0.73, 'paused'), ...T(265, 108), ...Z(30), ...homed(1) },
    finished: { ...P(38117, 1, 'complete'), ...T(0, 0), ...Z(80), ...homed(1) },
    problem: {
      ...P(27826, 0.73, 'paused'),
      ...T(265, 108),
      ...Z(30),
      ...homed(1),
      AFC: {
        current_state: 'Error',
        current_lane: 'lane2',
        error_state: true,
        message: {
          message: 'lane2 did not reach the toolhead sensor (example message)',
          type: 'error',
        },
      },
    },
  };
  const track = {
    extruder: D.status.extruder.temperature,
    heater_bed: (D.status.heater_bed || {}).temperature,
  };
  setInterval(() => {
    const o = {};
    for (const k in track) {
      if (!st[k]) continue;
      const t = st[k].target || 30;
      track[k] += (t - track[k]) * (k == 'extruder' ? 0.06 : 0.02);
      o[k] = { temperature: +(track[k] + Math.sin(Date.now() / 4000) * 0.2).toFixed(2) };
    }
    push(o);
  }, 1000);
  // the buffer drifts between its two ends while printing
  if (!KIND) {
    st['AFC_stepper lane4'].runout_lane = 'lane3';
  } else
    for (const k in st)
      if (/^AFC_(lane|stepper) /.test(k))
        st[k].runout_lane = { A1: 'A2', B2: 'B3' }[st[k].name] || null;
  st.idle_timeout = { state: 'Ready' };
  st.motion_report = { live_extruder_velocity: 0 };
  let xt = 0;
  setInterval(() => {
    const v =
      st.print_stats.state == 'printing' && st.extruder.target > 200
        ? ++xt % 14 == 0
          ? -20
          : 5 + 3 * Math.sin(xt / 9)
        : 0;
    if (v || st.motion_report.live_extruder_velocity)
      push({ motion_report: { live_extruder_velocity: v } });
  }, 250);
  let bt = 0;
  setInterval(() => {
    if (st.print_stats.state != 'printing' || !(st[BUF] || {}).active_lane) return;
    bt = (bt + 1) % 12;
    push({ [SWX]: { filament_detected: bt == 5 }, [SWC]: { filament_detected: bt == 11 } });
    if (bt == 5) push({ [BUF]: { state: 'Trailing', multiplier: 0.95 } });
    if (bt == 11) push({ [BUF]: { state: 'Advancing', multiplier: 1.05 } });
  }, 1000);
  return {
    host: 'demo, no printer connected',
    kind: 'Demo',
    ro: false,
    log: [],
    on(e, f) {
      h[e] = f;
      return this;
    },
    connect() {
      setTimeout(() => emit('open'), 50);
    },
    scene(n) {
      scene = n;
      const only = o =>
        Object.fromEntries(
          Object.entries(o).filter(([k]) => !KIND || (k in st && !/^AFC_/.test(k)))
        );
      push(only({ ...sens('lane4'), ...structuredClone(base) }));
      push(only(structuredClone(X[n])));
    },
    get sceneName() {
      return scene;
    },
    get conf() {
      return conf;
    },
    push,
    emit,
    spoolman(mode) {
      // on | offline | none
      for (const l of st.AFC.lanes) {
        const d = DEMO_DATA.status['AFC_stepper ' + l];
        push({
          ['AFC_stepper ' + l]:
            mode == 'none'
              ? { spool_id: null, weight: 0, initial_weight: 0, material: '', color: '#FFFFFF' }
              : {
                  spool_id: d.spool_id,
                  weight: d.weight,
                  initial_weight: d.initial_weight,
                  material: d.material,
                  color: d.color,
                },
        });
      }
      emit('notify_spoolman_status_changed', {
        spoolman_connected: mode == 'none' ? null : mode == 'on',
      });
    },
    async rpc(m, p = {}) {
      await wait(5);
      if (m == 'server.info') return { klippy_state: 'ready' };
      if (m == 'server.webcams.list') return { webcams: D.webcams };
      if (m == 'server.spoolman.status') {
        if (KIND == 'bare') throw new Error('Method not found'); // no [spoolman] in moonraker.conf
        return { spoolman_connected: true };
      }
      if (m == 'server.spoolman.proxy') {
        const r = spoolmanCall(p.request_method, p.path, p.body, p.query);
        if (p.request_method != 'GET') {
          this.log.push(
            `Spoolman ${p.request_method} ${p.path}${p.body ? ' ' + JSON.stringify(p.body) : ''}`
          );
          emit('demo_log');
        }
        return r;
      }
      if (m == 'server.spoolman.get_spool_id') return { spool_id: active };
      if (m == 'server.spoolman.post_spool_id') {
        active = p.spool_id || null;
        this.log.push(`Moonraker active spool: ${active ? '#' + active : 'none'}`);
        emit('demo_log');
        emit('notify_active_spool_set', { spool_id: active });
        return { spool_id: active };
      }
      if (m == 'server.extensions.list')
        return { agents: [{ name: 'tophat-nfc', version: 'demo', type: 'agent', url: '' }] };
      if (m == 'server.extensions.request' && p.method == 'status')
        return { version: 'demo', reader: { connected: true, port: 'demo' }, tags: [] };
      if (m == 'machine.update.status')
        return {
          version_info: { 'ultrawide-dash': { version: 'v1.0.0', remote_version: 'v1.0.0' } },
        };
      if (m == 'server.database.get_item') {
        if (!D.macros) throw new Error('not found');
        return { value: D.macros };
      }
      if (m == 'server.temperature_store') return D.store;
      if (m == 'printer.gcode.help') return structuredClone(D.help || {});
      if (m == 'server.gcode_store') return { gcode_store: structuredClone(D.console || []) };
      if (m == 'server.files.list' && p.root == 'config')
        return ['dashboard.conf', 'printer.cfg', 'pictures/ridge.jpg'].map(path => ({ path }));
      if (m == 'server.files.list') return structuredClone(D.files);
      if (m == 'server.files.metadata') return { ...D.meta, filename: p.filename };
      if (m == 'printer.objects.list')
        return {
          objects: [
            ...new Set([
              ...Object.keys(st),
              ...(KIND
                ? []
                : Object.keys(D.settings).filter(
                    k => /^gcode_macro /.test(k) && !Object.keys(st).some(o => o.toLowerCase() == k)
                  )),
            ]),
          ],
        };
      if (m == 'printer.objects.subscribe') return { status: structuredClone(st) };
      if (m == 'printer.objects.query')
        return {
          status: p.objects.configfile
            ? { configfile: { settings: D.settings } }
            : structuredClone(st),
        };
      this.log.push(m + (p.script ? ': ' + p.script : p.filename ? ': ' + p.filename : ''));
      emit('demo_log');
      const on = {
        'printer.print.pause': 'paused',
        'printer.print.resume': 'printing',
        'printer.print.cancel': 'idle',
        'printer.print.start': 'heating',
      }[m];
      if (on) {
        this.scene(on);
        emit('demo_scene');
        return 'ok';
      }
      if (m == 'printer.emergency_stop') {
        push({
          webhooks: { state: 'shutdown', state_message: 'Shutdown due to the STOP button (demo)' },
        });
        return 'ok';
      }
      if (m == 'printer.firmware_restart') {
        this.scene('idle');
        emit('demo_scene');
        return 'ok';
      }
      if (m == 'printer.gcode.script') await this.gcode(p.script);
      return 'ok';
    },
    tap(uid, content, type) {
      emit('notify_agent_event', tagEvent(uid, content, type));
    },
    // A spool put into a lane: AFC gives it the next spool ID, if one was set.
    fill(lane) {
      const s = next && SPOOLS.find(x => x.id == next);
      push({
        ['AFC_stepper ' + lane]: s
          ? {
              prep: true,
              load: true,
              spool_id: s.id,
              weight: s.remaining_weight,
              initial_weight: s.initial_weight,
              material: s.filament.material,
              color: '#' + s.filament.color_hex,
            }
          : { prep: true, load: true, spool_id: null, weight: 0, material: '', color: '#FFFFFF' },
      });
      this.log.push(`AFC: spool put into ${lane}${s ? `, it gets #${s.id}` : ', no spool ID'}`);
      next = null;
      emit('demo_log');
    },
    async gcode(g) {
      let x;
      if (!g.includes('\n')) {
        const c = g.split(/\s/)[0].toUpperCase();
        if (D.help && !D.help[c]) emit('notify_gcode_response', `!! Unknown command:"${c}"`);
        else if (c == 'QUERY_PROBE') emit('notify_gcode_response', '// probe: open');
        else if (c == 'AFC_STATS')
          emit('notify_gcode_response', '// AFC: 412 tool changes, 0 errors (demo)');
      }
      const gm = o => push({ gcode_move: o });
      if ((x = g.match(/Z_ADJUST=(-?[\d.]+)/))) {
        const z = st.gcode_move.homing_origin;
        gm({ homing_origin: [0, 0, +(z[2] + +x[1]).toFixed(4), 0] });
      }
      if ((x = g.match(/^M220 S(\d+)/))) gm({ speed_factor: x[1] / 100 });
      if ((x = g.match(/^M221 S(\d+)/))) gm({ extrude_factor: x[1] / 100 });
      if ((x = g.match(/^M106 S(\d+)/))) push({ fan: { speed: x[1] / 255 } });
      if ((x = g.match(/HEATER=(\S+) TARGET=([\d.]+)/))) push({ [x[1]]: { target: +x[2] } });
      if ((x = g.match(/^EXCLUDE_OBJECT NAME=(\S+)/)))
        push({
          exclude_object: { excluded_objects: [...st.exclude_object.excluded_objects, x[1]] },
        });
      if ((x = g.match(/ADVANCE=([\d.]+)/))) push({ extruder: { pressure_advance: +x[1] } });
      for (const [k, f] of [
        ['VELOCITY', 'max_velocity'],
        ['ACCEL', 'max_accel'],
        ['SQUARE_CORNER_VELOCITY', 'square_corner_velocity'],
      ])
        if ((x = g.match(new RegExp('\\b' + k + '=([\\d.]+)')))) push({ toolhead: { [f]: +x[1] } });
      if ((x = g.match(/FAN=(\S+) SPEED=(\d)/)))
        push({ ['fan_generic ' + x[1]]: { speed: +x[2] } });
      if ((x = g.match(/^SB_LEDS STATE=(\d)/))) push({ 'gcode_macro SB_LEDS': { enabled: +x[1] } });
      if ((x = g.match(/^set_case_leds_(on|off)/)))
        push({ 'neopixel case_leds': { color_data: [[x[1] == 'on' ? 1 : 0, 0, 0, 0]] } });
      if (g == 'G28') push({ toolhead: { homed_axes: 'xyz' } });
      if ((x = g.match(/^SET_NEXT_SPOOL_ID(?: SPOOL_ID=(\d+))?/))) {
        const was = next;
        next = x[1] ? +x[1] : null;
        // what AFC answers (AFC_spool.py)
        const say = was
          ? `Spool ID '${was}' being overwritten for next load: '${next}'`
          : `Spool ID set for next load: '${next}'`;
        (D.console = D.console || []).push({
          message: say,
          time: Date.now() / 1000,
          type: 'response',
        });
        emit('notify_gcode_response', say);
      }
      if ((x = g.match(/^SET_RUNOUT LANE=(\S+) RUNOUT=(\S+)/)))
        push({ ['AFC_stepper ' + x[1]]: { runout_lane: x[2] == 'NONE' ? null : x[2] } });
      if ((x = g.match(/^SET_SPOOL_ID LANE=(\S+) SPOOL_ID=(\d+)/))) {
        const s = SPOOLS.find(y => y.id == x[2]);
        push({
          ['AFC_stepper ' + x[1]]: {
            spool_id: s.id,
            weight: s.remaining_weight,
            initial_weight: s.initial_weight,
            material: s.filament.material,
            color: '#' + s.filament.color_hex,
          },
        });
      }
      for (const y of g.matchAll(/^SET_COLOR LANE=(\S+) COLOR=(\w{6})/gm))
        push({ ['AFC_stepper ' + y[1]]: { color: '#' + y[2] } });
      if ((x = g.match(/G1 ([XYZ])(-?[\d.]+)/))) {
        const q = [...st.gcode_move.gcode_position];
        q['XYZ'.indexOf(x[1])] += +x[2];
        gm({ gcode_position: q });
      }
      if ((x = g.match(/^(CHANGE_TOOL|TOOL_UNLOAD|LANE_UNLOAD)(?: LANE=(\w+))?/))) {
        const L = st.AFC.lanes,
          id = x[2] || 'lane' + (L.findIndex(l => st['AFC_stepper ' + l].tool_loaded) + 1);
        push({
          AFC: {
            current_state:
              x[1] == 'LANE_UNLOAD' ? 'Ejecting' : x[1] == 'TOOL_UNLOAD' ? 'Unloading' : 'Loading',
            current_lane: id,
          },
        });
        const old = L.find(l => st['AFC_stepper ' + l].tool_loaded),
          go = async (...a) => {
            push(sens(...a));
            await wait(900);
          };
        if (x[1] != 'LANE_UNLOAD' && old) {
          push({ AFC: { current_state: 'Unloading', current_lane: old } });
          await go(old, 1, 1, 0, 0);
          push(sens(old, 1, 0, 0, 0));
          await trip();
          push(sens(old, 0, 0, 0, 0));
          await wait(1700);
        }
        if (x[1] == 'CHANGE_TOOL') {
          push({ AFC: { current_state: 'Loading', current_lane: id } });
          push(sens(id, 0, 0, 0, 0));
          await wait(1700);
          push(sens(id, 1, 0, 0, 0));
          await trip();
          push(sens(id, 1, 1, 0, 0));
          await wait(2200);
          await go(id, 1, 1, 1, 0);
          await go(id);
        }
        if (x[1] == 'LANE_UNLOAD') push({ ['AFC_stepper ' + id]: { load: false, prep: false } });
        push({ AFC: { current_state: 'Idle', current_lane: null } });
      }
    },
    url(u) {
      return DEMO_IMG[
        /webcam2/.test(u) ? 'noz' : /lane(\d)/.test(u) ? 'l' + u.match(/lane(\d)/)[1] : 'int'
      ];
    },
    file(p) {
      return DEMO_IMG['bg_' + p.replace(/^.*\//, '').replace(/\.\w+$/, '')] || 'missing.jpg';
    },
    thumb() {
      return DEMO_IMG.thumb;
    },
    async read() {
      return conf;
    },
    async write(n, t) {
      conf = t;
      this.log.push('saved ' + n);
      emit('demo_conf');
      emit('demo_log');
      setTimeout(() => emit('notify_filelist_changed', { item: { root: 'config', path: n } }), 50);
    },
  };
})();
