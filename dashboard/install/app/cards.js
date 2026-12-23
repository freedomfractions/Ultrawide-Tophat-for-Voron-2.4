// State, helpers and what each card shows.
const urlParams = new URLSearchParams(location.search),
  LOCAL = window.LOCAL || {},
  FILE = LOCAL.file || 'dashboard.conf';
// Opened through server.py, the page talks to the printer through it. Opened any other way, Moonraker is expected on the same machine.
const printer =
  window.DEMO ||
  new Moonraker(
    urlParams.get('printer') ||
      (LOCAL.proxy ? location.host : (location.hostname || 'localhost') + ':7125'),
    urlParams.has('readonly') || !!LOCAL.readonly,
    urlParams.get('printer') ? '' : LOCAL.web
  );
const $ = (s, e = document) => e.querySelector(s),
  esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const PALETTE = [
  '#e76624',
  '#338ced',
  '#00a888',
  '#d28e05',
  '#e24d8b',
  '#0aac23',
  '#9887ef',
  '#eb6263',
]; // checked for colour-blind separation on the card background, in this order
const ICONS = {
  console: '<path d="M4 6l6 6-6 6M12 18h8"/>',
  grip: '<path d="M9 5v14M15 5v14"/>',
  jup: '<path d="M12 19V6M6 11l6-6 6 6"/>',
  jdown: '<path d="M12 5v13M6 13l6 6 6-6"/>',
  jleft: '<path d="M19 12H6M11 6l-6 6 6 6"/>',
  jright: '<path d="M5 12h13M13 6l6 6-6 6"/>',
  up: '<path d="M5 15l7-7 7 7"/>',
  down: '<path d="M5 9l7 7 7-7"/>',
  warn: '<path d="M12 3L2 20h20zM12 9v5M12 17v.5"/>',
  save: '<path d="M5 3h11l3 3v15H5zM8 3v5h7V3M8 21v-7h8v7"/>',
  print: '<path d="M6 3h12v6H6zM6 18H3V9h18v9h-3M7 14h10v7H7z"/>',
  temps: '<path d="M14 14V5a2 2 0 0 0-4 0v9a4 4 0 1 0 4 0z"/>',
  afc: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="3"/><path d="M12 3v6M4.500 17l5-3M19.500 17l-5-3"/>',
  cam: '<rect x="2" y="6" width="14" height="12" rx="2"/><path d="M16 11l6-4v10l-6-4z"/>',
  set: '<circle cx="12" cy="12" r="3.500"/><path d="M12 2v4M12 18v4M2 12h4M18 12h4M5 5l3 3M16 16l3 3M19 5l-3 3M8 16l-3 3"/>',
  macros: '<path d="M8 6l-6 6 6 6M16 6l6 6-6 6"/>',
  move: '<path d="M12 2v20M2 12h20M9 5l3-3 3 3M9 19l3 3 3-3M5 9l-3 3 3 3M19 9l3 3-3 3"/>',
  tune: '<path d="M4 6h10M18 6h2M4 12h2M10 12h10M4 18h8M16 18h4"/><circle cx="16" cy="6" r="2"/><circle cx="8" cy="12" r="2"/><circle cx="14" cy="18" r="2"/>',
  lights: '<path d="M9 18h6M10 21h4M12 3a6 6 0 0 0-3.500 11V15h7v-1A6 6 0 0 0 12 3z"/>',
  lay: '<rect x="3" y="4" width="7" height="16" rx="1"/><rect x="13" y="4" width="8" height="7" rx="1"/><rect x="13" y="14" width="8" height="6" rx="1"/>',
  stop: '<path d="M8 2h8l6 6v8l-6 6H8l-6-6V8zM12 7v6M12 17v.1"/>',
  x: '<path d="M5 5l14 14M19 5L5 19"/>',
  full: '<path d="M14 4h6v6M10 20H4v-6M20 4l-7 7M4 20l7-7"/>',
  small: '<path d="M20 10h-6V4M4 14h6v6M14 10l7-7M10 14l-7 7"/>',
  dots: '<path d="M5 12h.1M12 12h.1M19 12h.1" stroke-width="4"/>',
  spools:
    '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="2.500"/><path d="M12 3v3M12 18v3M3 12h3M18 12h3"/>',
  nfc: '<path d="M6 8.500a6 6 0 0 1 0 7M9.500 6a10 10 0 0 1 0 12M13 3.500a14 14 0 0 1 0 17"/><rect x="16" y="7" width="5" height="10" rx="1"/>',
  ok: '<path d="M4 12l5 5L20 6"/>',
  back: '<path d="M15 5l-7 7 7 7"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  infinity:
    '<path d="M12 12c-2-2.700-3.500-4-5.500-4a4 4 0 0 0 0 8c2 0 3.500-1.300 5.500-4s3.500-4 5.500-4a4 4 0 0 1 0 8c-2 0-3.500-1.300-5.500-4z"/>',
};
const icon = n => `<svg viewBox="0 0 24 24" aria-hidden="true">${ICONS[n]}</svg>`;
// title, normal width, smallest width, smallest width when expanded
const CARD_SIZES = {
  print: ['Print', 330, 270, 880],
  temps: ['Temps', 380, 300, 640],
  afc: ['AFC', 400, 360, 1040],
  cam: ['Camera', 390, 250, 640],
  macros: ['Macros', 330, 270, 820],
  move: ['Move', 350, 320, 960],
  tune: ['Tune', 330, 300, 940],
  lights: ['Lights', 240, 210, 480],
  console: ['Console', 460, 330, 820],
  spools: ['Spools', 420, 380, 1000],
};

let text = Detect.conf(),
  klipperStatus = {},
  prefs = Conf.parse(text),
  onPrinter = false,
  live = false,
  klippy = '',
  klippyMsg = '';
let open = [],
  cardWidths = {},
  expanded = new Set(),
  full = null,
  layName = '',
  changed = false,
  applied = null,
  arranged = 0,
  context = 'idle',
  popOn = false;
let meta = null,
  files = [],
  cams = [],
  groups = [],
  macroDef = {},
  heatMax = {},
  settings = {},
  hist = {},
  objects = [],
  grp = null,
  pick = null,
  step = '10',
  zstep = '0.01',
  cam = null,
  busy = null,
  spoolman = null;

const state = () => (klipperStatus.print_stats || {}).state || 'standby',
  printing = () => state() == 'printing',
  paused = () => state() == 'paused';
const hoursMinutes = s => {
  s = Math.max(0, Math.round(s / 60));
  return s >= 60 ? `${Math.floor(s / 60)} h ${s % 60} m` : `${s} m`;
};
const path = p => {
  const i = p.indexOf('.');
  let v = i < 0 ? undefined : klipperStatus[p.slice(0, i)];
  for (const k of p.slice(i + 1).split('.')) v = v == null ? v : v[k];
  return v;
};
// A source is a Klipper object ("extruder"), or one value inside it ("nevermore StealthMax.intake_temperature").
const srcObj = s => (/\.[a-z_]+$/.test(s) ? s.slice(0, s.lastIndexOf('.')) : s);
const temp = s => {
  const v =
    srcObj(s.source) == s.source ? (klipperStatus[s.source] || {}).temperature : path(s.source);
  return typeof v == 'number' ? v : null;
};
const target = s => (klipperStatus[s.source] || {}).target;
const isOn = v =>
  Array.isArray(v) ? v.some(isOn) : typeof v == 'number' ? v > 0 : /^(true|1|on)$/i.test(String(v));
const sensor = n => prefs.sensors.find(s => s.name == n),
  colour = n => PALETTE[prefs.sensors.findIndex(s => s.name == n)];
const laneOf = n => klipperStatus['AFC_stepper ' + n] || klipperStatus['AFC_lane ' + n] || {};
const lanes = () =>
  ((klipperStatus.AFC || {}).lanes || []).map(n => ({
    id: n,
    ...laneOf(n),
    n: +(n.match(/\d+$/) || [])[0] || +laneOf(n).lane || n,
  }));
// A lane is the place the spool sits, a tool (T0, T1...) is what the print file asks for. AFC can point any tool at any lane,
// one lane can answer to several tools, and AFC swaps them by itself when a spool runs out. So a lane goes by its own name, with its tools beside it.
const laneShort = x => (lanes().some(l => l.id != x.id && l.n == x.n) ? x.id : String(x.n)); // with several units, numbers repeat
const laneName = x => (isNaN(laneShort(x)) ? laneShort(x) : 'Lane ' + laneShort(x));
const toolsOf = x => {
  const m = []
    .concat(x.map || [])
    .flatMap(s => String(s).split(/[\s,]+/))
    .filter(s => s && s != 'NONE');
  return (m.length ? m : [x.current_map].filter(Boolean)).sort((a, b) =>
    a.localeCompare(b, 'en', { numeric: true })
  );
};
function toolTag(x) {
  const t = toolsOf(x);
  return (
    `<i class="tl ${t.length && !t.includes('T' + lanes().findIndex(l => l.id == x.id)) ? 'mv' : ''}">` +
    `${!t.length ? 'none' : esc(t[0]) + (t.length > 1 ? ' +' + (t.length - 1) : '')}` +
    `</i>`
  );
}
// Cards that make no sense on this printer stay away, also when a layout names them. Until the printer has answered, everything may show.
const has = {
  afc: () => objects.includes('AFC'),
  lights: () => shownSwitches().length > 0,
  cam: () => cams.length > 0,
  macros: () => macroGroups().length > 0,
  spools: () => spoolman != null, // Moonraker has a [spoolman] section
};
const avail = k => !prefs.hide.includes(k) && (!objects.length || !has[k] || has[k]());
const cardsNow = () => open.filter(avail),
  title = k => prefs.titles[k] || CARD_SIZES[k][0];
const shownSwitches = () => prefs.switches.filter(x => !x.found && x.show);
// Macro groups: the ones in the settings file, else Mainsail's, else one list with everything.
const macroGroups = () =>
  prefs.groups.length
    ? prefs.groups
    : groups.length
      ? groups
      : allMacros.length
        ? [
            {
              name: 'All',
              showInStandby: true,
              showInPrinting: true,
              showInPause: true,
              macros: allMacros.map((name, pos) => ({
                name,
                pos,
                showInStandby: true,
                showInPrinting: true,
                showInPause: true,
              })),
            },
          ]
        : [];
let allMacros = [];
// The console: what the printer said, the commands sent from anywhere, and Klipper's own list of commands.
let conLog = [],
  conRecent = [],
  gHelp = {};
// Only the buttons that fit in the row, so none is cut in half. 8.5 px a letter in the 14 px monospace font.
const fit = (xs, room, max = 240) => {
  const o = [];
  for (const x of xs) {
    const w = Math.min(max, 26 + 8.5 * String(x.t ?? x).length);
    if (w > room) break;
    room -= w + 6;
    o.push(x);
  }
  return o;
};
const conLines = n =>
  conLog.length
    ? conLog
        .slice(-n)
        .reverse()
        .map(l => `<div class="${l.k}">${l.k == 's' ? '&gt; ' : ''}${esc(l.t)}</div>`)
        .join('')
    : '<div class="dim">Nothing yet</div>';
const shownCams = () =>
  prefs.cams.map(n => cams.find(c => c.name.toLowerCase() == n.toLowerCase())).filter(Boolean);
const camNow = () => shownCams().find(c => c.name == cam) || shownCams()[0];

// "motion" and "jog" are refused while printing, "home" also while paused. send() checks again with the printer itself.
const locked = k =>
  !live ||
  klippy != 'ready' ||
  ((k == 'motion' || k == 'jog') && printing()) ||
  (k == 'home' && (printing() || paused()));
const gcodeButton = (label, g, kind = '', o = {}) =>
  `<button data-g="${esc(g)}" data-kind="${kind}" data-l="${esc(o.say || label)}" ${o.off || locked(kind) ? 'disabled' : ''} ${o.c ? `class="${o.c}"` : ''}>` +
  `${o.html || esc(label)}</button>`;
const nice = m =>
  m
    .replace(/^set_/, '')
    .replace(/_/g, ' ')
    .toLowerCase()
    .replace(/^./, c => c.toUpperCase())
    .replace(/\bleds?\b/gi, c => (c.length > 3 ? 'LEDs' : 'LED'))
    .replace(/\b(afc|bt|cg28|g32)\b/gi, c => c.toUpperCase());
const fname = f => esc((f || '').replace(/\.gcode$/, ''));
const fileBtn = f =>
  `<button class="file" data-file="${esc(f.path)}" ${printing() || paused() || !live ? 'disabled' : ''}>` +
  `<span class="cut">${fname(f.path)}</span><small>${esc(f.when)}</small>` +
  `</button>`;

// Black filament on a dark bar would look empty, so the fill is drawn as windings, stronger on dark colours.
const dark = c =>
  /^#[0-9a-f]{6}$/i.test(c || '') &&
  [0.3, 0.59, 0.11].reduce((s, w, i) => s + w * parseInt(c.slice(1 + 2 * i, 3 + 2 * i), 16), 0) <
    55;
// One lane. Without a known weight its bar is striped, so it can't be read as a full spool.
function laneInfo(x, moving) {
  const has = x.load || x.prep,
    full = x.initial_weight > 0 ? x.initial_weight : prefs.spool,
    known = has && x.weight > 0 && (x.spool_id != null || x.weight != full),
    low = known && x.weight < prefs.low,
    work = moving && klipperStatus.AFC.current_lane == x.id;
  return {
    has,
    known,
    low,
    work,
    kind: (has ? (known ? '' : 'guess') : 'none') + (dark(x.color) ? ' dk' : ''),
    pc: known ? Math.min(100, Math.max(3, (x.weight / full) * 100)) : 100,
    grams: Math.round(x.weight) + ' g',
    col: /^#[0-9a-f]{6}$/i.test(x.color) ? x.color : '#7d8a93',
    name: esc(laneName(x)),
    cls: `${x.tool_loaded ? 'cur' : ''} ${work ? 'work' : ''} ${pick == x.id ? 'pick' : ''}`,
  };
}
// How different two colours look (CIE76): below 23 or so they could be two makes of the same colour. Plain RGB
// distance calls red and orange alike.
function colorDiff(a, b) {
  const lab = h => {
    const [r, g, l] = [1, 3, 5].map(i => {
      const v = parseInt(h.slice(i, i + 2), 16) / 255;
      return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
    });
    const f = t => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116),
      x = f((0.4124 * r + 0.3576 * g + 0.1805 * l) / 0.9505),
      y = f(0.2126 * r + 0.7152 * g + 0.0722 * l),
      z = f((0.0193 * r + 0.1192 * g + 0.9505 * l) / 1.089);
    return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
  };
  const p = lab(a),
    q = lab(b);
  return Math.hypot(...p.map((v, i) => v - q[i]));
}
// The lane AFC goes on with when this one runs out, and why that might not be what you want.
function nextLane(x) {
  const n = x.runout_lane && lanes().find(l => l.id == x.runout_lane);
  if (!n || n.id == x.id) return null;
  const known = l => l.spool_id && /^#[0-9a-f]{6}$/i.test(l.color || '');
  const why = !(n.prep && n.load)
    ? 'empty'
    : x.material && n.material && x.material != n.material
      ? 'other material'
      : known(x) && known(n) && colorDiff(x.color, n.color) > 23
        ? 'other colour'
        : '';
  return { n, name: laneName(n).replace(/^Lane/, 'lane'), why };
}
function laneBtn(x, moving) {
  const k = laneInfo(x, moving),
    nx = nextLane(x);
  return (
    `<button class="lane ${k.cls}" data-lane="${esc(x.id)}">` +
    `<span class="ln"><b>${k.name}</b><small>${toolTag(x)} ${esc((k.has && x.material) || '')}</small>` +
    `</span><div class="spool ${k.kind}" style="--c:${k.col}">${k.has ? `<i style="height:${k.pc}%"></i>` : ''}` +
    `</div>` +
    `<b class="g ${k.low ? 'low' : ''}">${!k.has ? '&ndash;' : k.known ? k.grams : 'No weight'}` +
    `</b><small class="tag">${k.work ? 'Moving' : x.tool_loaded ? 'In tool' : !k.has ? 'Empty' : k.low ? 'Low' : 'Ready'}` +
    `</small>${lanes().some(nextLane) ? `<small class="nx ${nx && nx.why ? 'low' : ''}">${nx ? 'then ' + esc(nx.name) : '&nbsp;'}</small>` : ''}` +
    `</button>`
  );
}
const afcMoving = () =>
  !['Idle', 'Initialized', 'Error', undefined, null].includes(
    (klipperStatus.AFC || {}).current_state
  );
const afcCmd = (k, x) =>
  (prefs.afc[k] ?? Detect.afcCmds(objects)[k]).replace(
    /\{(number|lane|tool)\}/g,
    (_, f) => ({ number: x.n, lane: x.id, tool: x.current_map || '' })[f]
  );
function afcButtons(c, any) {
  const b = (k, label, x, say, off) => {
      const g = afcCmd(k, x);
      return g ? gcodeButton(label, g, 'motion', { say, off: afcMoving() || off }) : '';
    },
    nm = laneShort(c);
  return (
    b('load', 'Load ' + nm, c, 'Loading lane ' + nm, c.tool_loaded || !c.load) +
    b('unload', 'Unload', any || c, 'Unloading the toolhead', !any) +
    b('eject', 'Eject ' + nm, c, 'Ejecting lane ' + nm, c.tool_loaded || !(c.prep || c.load)) +
    runoutButton(c)
  );
}
// What happens when this lane runs out: AFC goes on with another lane (its "infinite spool"), or pauses the print.
// Only a setting, so it can be changed while printing, but not in the middle of a filament change.
function runoutButton(c) {
  if (lanes().length < 2) return '';
  const nx = nextLane(c),
    tell = `Infinite spool: when ${laneName(c).replace(/^Lane/, 'lane')} runs out, ${nx ? nx.name : 'pause'}`;
  return (
    `<button class="ro ${nx ? (nx.why ? 'low' : '') : 'none'}" aria-label="${esc(tell)}" data-runout="${esc(c.id)}" ${!live || klippy != 'ready' || afcMoving() ? 'disabled' : ''}>` +
    `${icon('infinity')}${nx ? `<span>${esc(laneName(nx.n))}</span>` : ''}</button>`
  );
}
function runoutPop(id) {
  const c = lanes().find(l => l.id == id);
  if (!c) return;
  const now = nextLane(c),
    name = laneName(c).replace(/^Lane/, 'lane'),
    one = (v, art, top, sub, low) =>
      `<button data-v="${esc(v)}" class="${v == (now ? now.n.id : 'NONE') ? 'on' : ''}">${art}<span><b>${esc(top)}</b>` +
      `<small class="${low ? 'low' : ''}">${esc(sub)}</small></span></button>`;
  const others = lanes()
    .filter(l => l.id != id)
    .map(l => {
      const k = laneInfo(l),
        why = nextLane({ ...c, runout_lane: l.id }).why;
      return one(
        l.id,
        `<div class="spool ${k.kind}" style="--c:${k.col}">${k.has ? `<i style="height:${k.pc}%"></i>` : ''}</div>`,
        laneName(l),
        [
          k.has && l.material,
          k.has && k.known && k.grams,
          why && why[0].toUpperCase() + why.slice(1),
        ]
          .filter(Boolean)
          .join(' · ') || 'Ready',
        why
      );
    });
  pop(
    760,
    `<div class="col ro-pop"><div class="r"><b>${icon('infinity')}Infinite spool<small>When ${esc(name)} runs out</small></b>${DONE}</div>` +
      `<div class="scroll ro-list">${one('NONE', '', 'Pause the print', 'And wait for you')}${others.join('')}</div></div>`,
    d => {
      if (!d.v) return;
      shut();
      const to = lanes().find(l => l.id == d.v);
      send(
        `SET_RUNOUT LANE=${id} RUNOUT=${d.v}`,
        '',
        to
          ? `When ${name} runs out: ${laneName(to).replace(/^Lane/, 'lane')}`
          : `When ${name} runs out: pause`
      );
    }
  );
}
function progress() {
  const p = klipperStatus.print_stats || {};
  const v = klipperStatus.virtual_sdcard || {},
    a = (meta && meta.gcode_start_byte) || 0,
    b = meta && meta.gcode_end_byte;
  const f =
    b && v.file_position != null
      ? Math.min(1, Math.max(0, (v.file_position - a) / (b - a)))
      : v.progress || 0;
  const slicer =
      meta && meta.estimated_time ? Math.max(0, meta.estimated_time - p.print_duration) : null,
    byFile = f > 0 ? p.print_duration / f - p.print_duration : 0;
  // The slicer's estimate tends to run long and file progress short, so once there is enough to go on, use the middle.
  const left = slicer == null ? byFile : f < 0.05 ? slicer : (slicer + byFile) / 2;
  return { f, left };
}
// How high the print is. Read only while filament comes out, and as the lowest of the last seconds, so nozzle lifts don't count. Purges during a filament change don't either.
let recentZ = [],
  zNow = null;
function heightIn() {
  const now = Date.now(),
    z = ((klipperStatus.gcode_move || {}).gcode_position || [])[2],
    top = meta && meta.object_height;
  if ((!printing() && !paused()) || context == 'heating') {
    recentZ = [];
    zNow = null;
    return;
  }
  if (
    !printing() ||
    !((klipperStatus.motion_report || {}).live_extruder_velocity > 0.05) ||
    afcMoving() ||
    !(z > 0) ||
    (top && z > top + 0.3)
  )
    return;
  recentZ = [...recentZ.filter(q => q[0] > now - 3000), [now, z]];
  zNow = Math.min(...recentZ.map(q => q[1]));
}
const height = () => {
  const top = meta && meta.object_height;
  return zNow == null
    ? ''
    : top
      ? `Z ${Math.min(zNow, top).toFixed(2)} of ${top.toFixed(2)}`
      : `Z ${zNow.toFixed(2)}`;
};
const partFan = () => prefs.fan ?? Detect.partFan(objects),
  fanTo = (o, p) =>
    o == 'fan'
      ? `M106 S${Math.round(p * 2.55)}`
      : `SET_FAN_SPEED FAN=${o.replace(/^\S+ /, '')} SPEED=${(p / 100).toFixed(2)}`;
// ---------- expanded cards: the same card with room for more
const objName = n => {
  n = String(n);
  const base = n.replace(/_copy_\d+$/i, ''),
    c = n.match(/_copy_(\d+)$/i),
    a = base.replace(/(\.(stl|3mf|obj|step))?(_id_\d+)?$/i, '').replace(/_/g, ' ');
  const many =
    ((klipperStatus.exclude_object || {}).objects || []).filter(
      o => o.name.replace(/_copy_\d+$/i, '') == base
    ).length > 1;
  return a.charAt(0) + a.slice(1).toLowerCase() + (many && c ? ` #${+c[1] + 1}` : '');
};
const doneAt = s =>
  new Date(Date.now() + s * 1000).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
function printBig() {
  const p = klipperStatus.print_stats || {},
    { f, left } = progress(),
    m = meta || {},
    info = p.info || {},
    x = klipperStatus.exclude_object || {},
    obs = x.objects || [],
    gone = x.excluded_objects || [],
    now = x.current_object;
  const lh = m.layer_height,
    z = ((klipperStatus.gcode_move || {}).gcode_position || [])[2],
    layer =
      info.current_layer ||
      (lh && z > 0 ? Math.max(1, Math.round((z - (m.first_layer_height || lh)) / lh) + 1) : 0),
    layers =
      info.total_layer ||
      (lh && m.object_height
        ? Math.round((m.object_height - (m.first_layer_height || lh)) / lh) + 1
        : 0);
  const used =
    m.filament_total && m.filament_weight_total
      ? `${Math.round((p.filament_used / m.filament_total) * m.filament_weight_total)} of ${Math.round(m.filament_weight_total)} g`
      : p.filament_used
        ? `${(p.filament_used / 1000).toFixed(1)} m`
        : '–';
  const mr = klipperStatus.motion_report || {},
    dia = filamentWidth(),
    flow = ((mr.live_extruder_velocity || 0) * Math.PI * dia * dia) / 4;
  const fact = (n, v) => `<div><small>${n}</small><b>${v}</b></div>`,
    left_ = context == 'heating' ? 'Getting ready' : hoursMinutes(left);
  const facts =
    fact('Left', left_) +
    fact('Done at', context == 'heating' ? '–' : doneAt(left)) +
    fact('So far', hoursMinutes(p.total_duration)) +
    fact('Slicer said', m.estimated_time ? hoursMinutes(m.estimated_time) : '–') +
    fact('Filament', used) +
    fact('Flow now', printing() ? `${flow.toFixed(1)} mm³/s` : '–');
  const live = obs.filter(o => !gone.includes(o.name)),
    skip = o =>
      gone.includes(o.name)
        ? '<small>skipped</small>'
        : live.length > 1
          ? `<button data-skip="${esc(o.name)}">Skip</button>`
          : '';
  const list = obs.length
    ? `<small class="dim">${live.length > 1 ? 'Objects: skip one that failed, the rest goes on' : 'Objects'}` +
      `</small><div class="scroll col">${obs
        .map(
          o =>
            `<div class="obj ${gone.includes(o.name) ? 'gone' : ''}"><span class="cut">` +
            `${esc(objName(o.name))}${o.name == now ? ' <i>● now</i>' : ''}</span>${skip(o)}` +
            `</div>`
        )
        .join('')}` +
      `</div>${live.length == 1 && !gone.length ? '<small class="dim">Only one object, so nothing to skip</small>' : ''}`
    : '<small class="dim">No object list in this file. To skip objects, turn on “Label objects” in the slicer and add [exclude_object] to printer.cfg.</small>';
  const act =
    `${paused() ? '<button data-call="printer.print.resume" data-l="Resuming">Resume</button>' : '<button data-call="printer.print.pause" data-l="Pausing">Pause</button>'}` +
    `<button data-add="tune">Tune</button><button data-cancel="1">Cancel</button>`;
  return (
    `<div class="pbig"><div class="col pl"><div class="pt">${m.thumb ? `<img src="${esc(m.thumb)}" alt="">` : '<div class="th"></div>'}` +
    `<div class="facts">` +
    `<div class="pct"><span class="big">${Math.floor(f * 100)}%</span> <span class="dim">` +
    `${layers && layer ? `layer ${Math.min(layer, layers)} of ${layers}` : height() || ''}` +
    `</span>` +
    `</div>${facts}</div></div>
  <div class="bar"><i style="width:${(f * 100).toFixed(1)}%">` +
    `</i></div><div class="cut dim">${fname(p.filename)}</div><div class="r">${act}</div>` +
    `</div><div class="col objs">${list}</div></div>`
  );
}
// The nozzle in use. On a printer with more than one, SET_PRESSURE_ADVANCE and the flow both go by this one.
const activeExtruder = () => (klipperStatus.toolhead || {}).extruder || 'extruder';
const filamentWidth = () => {
  const s = settings || {};
  return +(s[activeExtruder()] || s.extruder || {}).filament_diameter || 1.75;
};
// The bed seen from above. A tap picks a spot, Go there moves the toolhead to it.
let spot = null;
// Klipper's own axis limits work for every kind of printer. stepper_x and stepper_y are only there on some.
const bedBox = () => {
  const t = klipperStatus.toolhead || {},
    lo = t.axis_minimum || [],
    hi = t.axis_maximum || [];
  if (+hi[0] > +lo[0] && +hi[1] > +lo[1]) return [+lo[0], +hi[0], +lo[1], +hi[1]];
  const sx = settings.stepper_x || {},
    sy = settings.stepper_y || {};
  return [
    +sx.position_min || 0,
    +sx.position_max || 350,
    +sy.position_min || 0,
    +sy.position_max || 350,
  ];
};
function moveBig(j, big) {
  const h = (klipperStatus.toolhead || {}).homed_axes || '',
    [x0, x1, y0, y1] = bedBox(),
    pos = (klipperStatus.toolhead || {}).position || [],
    xy = h.includes('x') && h.includes('y'),
    pc = (v, a, b) => Math.min(100, Math.max(0, ((v - a) / (b - a)) * 100));
  const dot =
      xy && pos.length
        ? `<i class="me" style="left:${pc(pos[0], x0, x1)}%;top:${100 - pc(pos[1], y0, y1)}%"></i>`
        : '',
    pk = spot
      ? `<i class="pk" style="left:${pc(spot[0], x0, x1)}%;top:${100 - pc(spot[1], y0, y1)}%"></i>`
      : '';
  const go = spot
    ? gcodeButton(
        'Go there',
        `SAVE_GCODE_STATE NAME=_dash\nG90\nG1 X${spot[0]} Y${spot[1]} F6000\nRESTORE_GCODE_STATE NAME=_dash`,
        'motion',
        { say: `To X ${spot[0]} Y ${spot[1]}`, off: !xy, c: 'go' }
      )
    : '<button disabled>Go there</button>';
  const p = (klipperStatus.gcode_move || {}).gcode_position || [],
    w = Math.round(Math.min(210, (210 * (x1 - x0)) / (y1 - y0)));
  return (
    `<div class="tabs">${['0.1', '1', '10', '50'].map(s => `<button data-step="${s}" class="${s == step ? 'on' : ''}">${s} mm</button>`).join('')}` +
    `</div>
  <div class="mbig"><button class="bed" data-bed="1" style="width:${w}px" aria-label="The bed: tap a spot" ${xy ? '' : 'disabled'}>` +
    `${[25, 50, 75].map(v => `<i class="gx" style="left:${v}%"></i><i class="gy" style="top:${v}%"></i>`).join('')}${dot}${pk}` +
    `<small>${xy ? 'tap a spot' : 'home first'}</small>` +
    `</button>
  <div class="col mspot"><small class="dim">${spot ? `Picked X ${spot[0]} Y ${spot[1]}` : 'Pick a spot on the bed'}` +
    `</small>${go}<button data-spot="center" ${xy ? '' : 'disabled'}>Center</button>` +
    `</div>
  ${j}<div class="col mbtn">${big}${gcodeButton('Bed mesh', 'BED_MESH_CALIBRATE', 'home', { say: 'Bed mesh', off: h.length < 3 })}${gcodeButton('Motors off', 'M84', 'home', { say: 'Motors off' })}` +
    `</div>` +
    `</div>`
  );
}
// Tune with room: also pressure advance and the speed limits, which the print file may set again by itself.
function tuneBig(rows) {
  const t = klipperStatus.toolhead || {},
    e = klipperStatus[activeExtruder()] || klipperStatus.extruder || {},
    cfg = settings.printer || {},
    ce = settings[activeExtruder()] || settings.extruder || {},
    n = v => (v == null ? '–' : +v),
    pa = +(e.pressure_advance || 0);
  const r = (name, v, dn, up, sub) =>
    `<div class="r tune"><span>${name}<small>${sub}</small>` +
    `</span>${gcodeButton('−', dn, '', { say: `${name} down` })}<b>${v}</b>` +
    `${gcodeButton('+', up, '', { say: `${name} up` })}</div>`;
  const vel = +t.max_velocity || 0,
    acc = +t.max_accel || 0,
    scv = +t.square_corner_velocity || 0;
  const right =
    r(
      'Pressure advance',
      pa.toFixed(3),
      `SET_PRESSURE_ADVANCE ADVANCE=${Math.max(0, pa - 0.002).toFixed(3)}`,
      `SET_PRESSURE_ADVANCE ADVANCE=${(pa + 0.002).toFixed(3)}`,
      `printer.cfg ${n(ce.pressure_advance)}`
    ) +
    r(
      'Max speed',
      Math.round(vel),
      `SET_VELOCITY_LIMIT VELOCITY=${Math.max(25, vel - 25)}`,
      `SET_VELOCITY_LIMIT VELOCITY=${vel + 25}`,
      `mm/s, printer.cfg ${n(cfg.max_velocity)}`
    ) +
    r(
      'Acceleration',
      Math.round(acc),
      `SET_VELOCITY_LIMIT ACCEL=${Math.max(500, acc - 500)}`,
      `SET_VELOCITY_LIMIT ACCEL=${acc + 500}`,
      `mm/s², printer.cfg ${n(cfg.max_accel)}`
    ) +
    r(
      'Corner speed',
      scv.toFixed(1),
      `SET_VELOCITY_LIMIT SQUARE_CORNER_VELOCITY=${Math.max(1, scv - 1)}`,
      `SET_VELOCITY_LIMIT SQUARE_CORNER_VELOCITY=${scv + 1}`,
      `mm/s, printer.cfg ${n(cfg.square_corner_velocity)}`
    );
  const back = cfg.max_velocity
    ? `SET_PRESSURE_ADVANCE ADVANCE=${ce.pressure_advance || 0}\nSET_VELOCITY_LIMIT VELOCITY=${cfg.max_velocity} ACCEL=${cfg.max_accel} SQUARE_CORNER_VELOCITY=${cfg.square_corner_velocity ?? 5}`
    : '';
  return (
    `<div class="tbig"><div class="col">${rows}</div><div class="col">${right}</div>` +
    `</div><div class="r tfoot"><small class="dim">The print file may set speed limits again by itself.</small>` +
    `${back ? gcodeButton('Back to printer.cfg values', back, '', { say: 'Back to printer.cfg values' }) : ''}` +
    `</div>`
  );
}
const CARD_VIEWS = {
  print(x, big) {
    const p = klipperStatus.print_stats || {};
    if (big && (printing() || paused())) return printBig();
    if (printing() || paused()) {
      const { f, left } = progress();
      return (
        `<div class="now">${
          (meta && meta.thumb) || paused()
            ? `<div class="th ${paused() ? 'tv' : ''}">${meta && meta.thumb ? `<img src="${esc(meta.thumb)}" alt="">` : ''}` +
              `</div>`
            : ''
        }` +
        `<div><div class="big">${Math.floor(f * 100)}%</div>` +
        `<div style="margin-top:8px">${context == 'heating' ? 'Getting ready' : left > 60 ? '~' + hoursMinutes(left) + ' left' : 'Almost done'}` +
        `</div><div class="dim">${hoursMinutes(p.total_duration)} so far</div>${height() ? `<div class="dim z">${height()}</div>` : ''}` +
        `</div>` +
        `</div><div class="bar"><i style="width:${(f * 100).toFixed(1)}%"></i></div>` +
        `<div class="cut">${fname(p.filename)}</div><div class="r">${paused() ? '<button data-call="printer.print.resume" data-l="Resuming">Resume</button>' : '<button data-call="printer.print.pause" data-l="Pausing">Pause</button>'}` +
        `<button data-add="tune">Tune</button>` +
        `<button data-cancel="1">Cancel</button></div>`
      );
    }
    const fin = context == 'finished';
    return (
      (fin
        ? `<div style="padding:0 2px 4px"><div style="font-size:24px;font-weight:bold">Finished in <span style="white-space:nowrap">` +
          `${hoursMinutes(p.total_duration)}</span>` +
          `</div><div class="dim cut">${fname(p.filename)}</div></div>`
        : '<div class="dim">Latest files</div>') +
      files
        .slice(0, fin ? 2 : 3)
        .map(fileBtn)
        .join('') +
      '<button data-files="1">All files</button>'
    );
  },
  afc(width) {
    const l = lanes();
    if (!l.length) return '<div class="empty">No AFC found</div>';
    if (!l.some(x => x.id == pick)) pick = (l.find(x => x.tool_loaded) || l[0]).id;
    const c = l.find(x => x.id == pick),
      any = l.find(x => x.tool_loaded);
    // The path has room for four lanes. Several units: it shows one at a time, the one with the picked lane.
    // A unit with more than four lanes gets the plain lanes instead.
    const units = [...new Set(l.map(x => x.hub || ''))],
      mine = l.length > PATH_LANES ? l.filter(x => (x.hub || '') == (c.hub || '')) : l;
    if (width >= PATH_MIN && mine.length <= PATH_LANES)
      return afcPath(
        mine,
        c,
        any,
        width,
        units.length > 1 && mine.length < l.length
          ? l.find(x => (x.hub || '') == units[(units.indexOf(c.hub || '') + 1) % units.length])
          : null
      );
    const moving = afcMoving();
    if (l.length > 5)
      return (
        `<div class="scroll many">${l.map(x => laneRow(x, moving, 1)).join('')}` +
        `</div><div class="r">${afcButtons(c, any)}</div>`
      );
    return (
      `<div class="lanes">${l.map(x => laneBtn(x, moving)).join('')}</div><div class="r">` +
      `${afcButtons(c, any)}</div>`
    );
  },
  macros(x, big) {
    const k = printing() ? 'showInPrinting' : paused() ? 'showInPause' : 'showInStandby',
      g = macroGroups().filter(x => x[k]);
    if (!g.length) return '<div class="empty">No macro groups for this state</div>';
    const list = a =>
      `${a.macros
        .filter(m => m[k])
        .map(m => {
          const off = macroLocked(m.name) || locked('') ? 'disabled' : '',
            more = (macroDef[m.name.toLowerCase()] || []).length;
          return (
            `<div><button data-mac="${esc(m.name)}" ${off}>${esc(nice(m.name))}</button>` +
            `${
              more
                ? `<button class="more" data-params="${esc(m.name)}" aria-label="${esc(nice(m.name))} options" ${off}>` +
                  `${icon('dots')}</button>`
                : ''
            }` +
            `</div>`
          );
        })
        .join('')}`;
    if (big)
      return (
        `<div class="scroll"><div class="mgrid">${g.map(a => `<div class="col"><small class="dim"><b>${esc(a.name)}</b></small><div class="mac">${list(a)}</div></div>`).join('')}` +
        `</div></div>`
      );
    const a = g.find(x => x.name == grp) || g[0];
    return (
      `<div class="tabs">${g.map(x => `<button data-grp="${esc(x.name)}" class="cut ${x == a ? 'on' : ''}">${esc(x.name)}</button>`).join('')}` +
      `</div><div class="mac">${list(a)}</div>`
    );
  },
  move(x, ex) {
    const h = (klipperStatus.toolhead || {}).homed_axes || '',
      auto = Detect.level(objects),
      lv = prefs.level == null ? auto : [prefs.levelName || 'Level', prefs.level];
    // X and Y like the arrow keys of a keyboard, Z apart from them, and what starts a long move in a row of its own.
    const j = (a, s, way) =>
      gcodeButton(
        '',
        `SAVE_GCODE_STATE NAME=_dash\nG91\nG1 ${a}${s * step} F${a == 'Z' ? 900 : 6000}\nRESTORE_GCODE_STATE NAME=_dash`,
        'jog',
        {
          say: `${a} ${s > 0 ? '+' : '−'}${step} mm`,
          off: !h.includes(a.toLowerCase()),
          c: 'j' + way,
          html: icon('j' + way) + `<span>${a}${s > 0 ? '+' : '−'}</span>`,
        }
      );
    const big =
      (prefs.home ? gcodeButton('Home', prefs.home, 'home', { say: 'Homing', c: 'cut' }) : '') +
      (lv && lv[1]
        ? gcodeButton(lv[0], lv[1], 'home', { say: 'Levelling', off: h.length < 3, c: 'cut' })
        : '');
    if (ex)
      return moveBig(
        `<div class="jog"><div class="xy">${j('Y', 1, 'up')}${j('X', -1, 'left')}${j('Y', -1, 'down')}${j('X', 1, 'right')}` +
          `</div>` +
          `<div class="z">${j('Z', 1, 'up')}${j('Z', -1, 'down')}</div></div>`,
        big
      );
    return (
      `<div class="tabs">${['0.1', '1', '10', '50'].map(s => `<button data-step="${s}" class="${s == step ? 'on' : ''}">${s} mm</button>`).join('')}` +
      `</div><div class="jog"><div class="xy">${j('Y', 1, 'up')}${j('X', -1, 'left')}${j('Y', -1, 'down')}${j('X', 1, 'right')}` +
      `</div>` +
      `<div class="z">${j('Z', 1, 'up')}${j('Z', -1, 'down')}</div></div>${big ? `<div class="jhome">${big}</div>` : ''}`
    );
  },
  // Z offset leads during the first layer, with a choice of step, because that is when it matters.
  tune(x, big) {
    const g = klipperStatus.gcode_move || {},
      pc = x => Math.min(100, Math.max(0, x)),
      sp = Math.round((g.speed_factor ?? 1) * 100),
      fl = Math.round((g.extrude_factor ?? 1) * 100),
      pf = partFan(),
      fan = Math.round(((klipperStatus[pf] || {}).speed || 0) * 100),
      z = (g.homing_origin || [0, 0, 0])[2] || 0,
      first = context == 'first_layer';
    const row = (n, v, a, b, da = 'down', ub = 'up') =>
      `<div class="r tune"><span>${n}</span>${gcodeButton('−', a, '', { say: `${n} ${da}` })}` +
      `<b>${v}</b>${gcodeButton('+', b, '', { say: `${n} ${ub}` })}</div>`;
    const zr = row(
      'Z offset',
      z.toFixed(3),
      `SET_GCODE_OFFSET Z_ADJUST=-${first ? zstep : '0.01'} MOVE=1`,
      `SET_GCODE_OFFSET Z_ADJUST=${first ? zstep : '0.01'} MOVE=1`,
      'closer to the bed',
      'further from the bed'
    );
    const rest = [
      row('Flow', fl + '%', `M221 S${Math.max(50, fl - 1)}`, `M221 S${fl + 1}`),
      row('Speed', sp + '%', `M220 S${Math.max(10, sp - 5)}`, `M220 S${sp + 5}`),
      ...(pf ? [row('Fan', fan + '%', fanTo(pf, pc(fan - 10)), fanTo(pf, pc(fan + 10)))] : []),
    ];
    if (big) return tuneBig(zr + rest.join(''));
    return first
      ? zr +
          `<div class="tabs">${['0.005', '0.01', '0.025', '0.05'].map(s => `<button data-zstep="${s}" class="${s == zstep ? 'on' : ''}">${s}</button>`).join('')}` +
          `</div>` +
          rest.slice(0, 2).join('')
      : rest.join('') + zr;
  },
  console(x) {
    return (
      `<div class="clog">${conLines(80)}</div>` +
      (printer.ro
        ? ''
        : `<button class="cin" data-con="">${icon('console')}<span>Type a command…</span>` +
          `</button><div class="crec">${fit(conRecent.slice(0, 8), (x || 460) - 24)
            .map(c => `<button data-con="${esc(c)}" class="cut">${esc(c)}</button>`)
            .join('')}` +
          `</div>`)
    );
  },
  spools(x) {
    return spoolsView(x);
  },
  lights() {
    return (
      shownSwitches()
        .map(x => {
          const on = isOn(path(x.state || ''));
          return gcodeButton(x.name, on ? x.off : x.on, '', {
            say: `${x.name} ${on ? 'off' : 'on'}`,
            c: 'sw',
            html: `<span>${esc(x.name)}</span><b class="${on ? 'on-t' : 'dim'}">${on ? 'On' : 'Off'}</b>`,
          });
        })
        .join('') || '<div class="empty">Turn some on in Setup</div>'
    );
  },
};
const lockP = m => Conf.glob(prefs.lockPrint, m) && !Conf.glob(prefs.okPrint, m),
  lockH = m => Conf.glob(prefs.lockPause, m) && !Conf.glob(prefs.okPause, m);
const macroLocked = m => (printing() ? lockP(m) : paused() ? lockH(m) : false);

// ---------- temperatures: big buttons for heaters, plain numbers for the rest, one graph
let cross = null;
function setHTML(el, h) {
  if (el._h !== h) {
    el._h = h;
    el.innerHTML = h;
  }
}
function drawTemps(el, wide) {
  if (!el._b) {
    el.innerHTML =
      '<div class="tp"><div class="side"><div class="heat"></div><div class="sens"></div></div><div class="gr"><canvas></canvas></div></div>';
    el._b = 1;
    graphTouch($('canvas', el));
  }
  const dot = s =>
      `<i class="dot ${prefs.graph.includes(s.name) && colour(s.name) ? '' : 'no'}" style="background:${colour(s.name) || 'none'}">` +
      `</i>`,
    deg = v => (v == null ? '–' : Math.round(v) + '°');
  const sh = prefs.sensors.filter(s => prefs.show.includes(s.name) || prefs.graph.includes(s.name)),
    heat = sh.filter(s => target(s) != null),
    rest = sh.filter(s => !heat.includes(s));
  $('.heat', el).classList.toggle('more3', heat.length > 2 && !wide);
  setHTML(
    $('.heat', el),
    heat
      .map(
        s =>
          `<button data-pad="${esc(s.name)}" ${locked('') ? 'disabled' : ''}>${dot(s)}<span>${esc(s.name)}<br>` +
          `<small>${target(s) > 0 ? 'set ' + Math.round(target(s)) : 'off'}</small>` +
          `</span><b>${deg(temp(s))}</b></button>`
      )
      .join('')
  );
  setHTML(
    $('.sens', el),
    rest
      .map(s => `<div>${dot(s)}<span class="dim">${esc(s.name)}</span><b>${deg(temp(s))}</b></div>`)
      .join('')
  );
  $('.gr', el).style.display = prefs.graph.length ? '' : 'none';
  el.parentNode.classList.toggle('wide', wide);
  graph($('canvas', el));
}
function graphTouch(c) {
  const at = e => {
      const r = c.getBoundingClientRect();
      cross = (e.clientX - r.left) / r.width;
      graph(c);
    },
    off = () => {
      cross = null;
      graph(c);
    };
  c.addEventListener('pointerdown', e => {
    if (pointers.size < 2) at(e);
  });
  c.addEventListener('pointermove', e => {
    if (cross != null || e.pointerType == 'mouse') at(e);
  });
  for (const n of ['pointerup', 'pointercancel', 'pointerleave']) c.addEventListener(n, off);
}
function graph(c) {
  const W = c.clientWidth,
    H = c.clientHeight;
  if (W < 40 || H < 30) return;
  const key = [
    W,
    H,
    cross,
    prefs.graph,
    prefs.minutes,
    Math.floor(Date.now() / 1000),
    ...prefs.graph.map(n => target(sensor(n) || {})),
  ].join();
  if (c._k === key) return;
  c._k = key; // redraw once a second, or when something about it changed
  const d = window.devicePixelRatio || 1;
  if (c.width != Math.round(W * d) || c.height != Math.round(H * d)) {
    c.width = Math.round(W * d);
    c.height = Math.round(H * d);
  }
  const g = c.getContext('2d');
  g.setTransform(d, 0, 0, d, 0, 0);
  g.clearRect(0, 0, W, H);
  g.font = '12px "DejaVu Sans",Verdana,sans-serif';
  const now = Date.now(),
    span = prefs.minutes * 60000,
    t0 = now - span,
    ser = prefs.graph
      .map(sensor)
      .filter(s => s && colour(s.name))
      .map(s => ({ s, c: colour(s.name), p: (hist[s.source] || []).filter(q => q[0] >= t0) }));
  let lo = Infinity,
    hi = -Infinity;
  for (const x of ser) {
    for (const q of x.p) {
      if (q[1] < lo) lo = q[1];
      if (q[1] > hi) hi = q[1];
    }
    const t = target(x.s);
    if (t > 0 && x.p.length) {
      hi = Math.max(hi, t);
      lo = Math.min(lo, t);
    }
  }
  if (hi < lo) {
    g.fillStyle = '#9aa6ae';
    g.fillText('Collecting temperatures', 8, H / 2);
    return;
  }
  if (hi - lo < 10) {
    const m = (hi + lo) / 2;
    lo = m - 5;
    hi = m + 5;
  }
  const st = [2, 5, 10, 20, 50, 100, 200].find(x => (hi - lo) / x <= (H > 140 ? 5 : 3)) || 200;
  lo = Math.floor(lo / st) * st;
  hi = Math.ceil((hi + (hi - lo) * 0.04) / st) * st;
  const l = 34,
    r = 6,
    t = 8,
    b = 18,
    X = v => l + ((v - t0) / span) * (W - l - r),
    Y = v => t + ((hi - v) / (hi - lo)) * (H - t - b);
  g.lineWidth = 1;
  g.strokeStyle = '#313a41';
  g.fillStyle = '#9aa6ae';
  g.textBaseline = 'middle';
  g.textAlign = 'right';
  for (let v = lo; v <= hi + 0.01; v += st) {
    const y = Math.round(Y(v)) + 0.5;
    g.beginPath();
    g.moveTo(l, y);
    g.lineTo(W - r, y);
    g.stroke();
    g.fillText(v, l - 6, y);
  }
  g.textBaseline = 'alphabetic';
  g.textAlign = 'left';
  g.fillText(`${prefs.minutes} min ago`, l, H - 3);
  g.textAlign = 'right';
  g.fillText('now', W - r, H - 3);
  for (const x of ser) {
    const tg = target(x.s);
    if (!(tg > 0) || !x.p.length) continue;
    g.save();
    g.setLineDash([6, 4]);
    g.lineWidth = 1.5;
    g.strokeStyle = '#9aa6ae';
    g.beginPath();
    g.moveTo(l, Y(tg));
    g.lineTo(W - r, Y(tg));
    g.stroke();
    g.restore();
    if (W > 300 && H > 100)
      g.fillText(`${x.s.name} set ${Math.round(tg)}`, W - r - 4, Y(tg) + (Y(tg) < 24 ? 16 : -6));
  }
  g.lineJoin = g.lineCap = 'round';
  for (const x of ser) {
    if (!x.p.length) continue;
    g.lineWidth = 2;
    g.strokeStyle = x.c;
    g.beginPath();
    const k = Math.max(1, Math.floor(x.p.length / ((W - l) / 1.5)));
    x.p.forEach((q, i) => {
      if (i % k && i < x.p.length - 1) return;
      g[i ? 'lineTo' : 'moveTo'](X(q[0]), Y(q[1]));
    });
    g.stroke();
    const e = x.p[x.p.length - 1];
    g.beginPath();
    g.arc(X(e[0]) - 2, Y(e[1]), 4, 0, 7);
    g.fillStyle = x.c;
    g.fill();
    g.strokeStyle = '#191e22';
    g.stroke();
  }
  if (cross != null) {
    const px = Math.min(W - r, Math.max(l, cross * W)),
      tm = t0 + ((px - l) / (W - l - r)) * span;
    const rows = ser
      .map(x => {
        let q = null;
        for (const z of x.p) if (!q || Math.abs(z[0] - tm) < Math.abs(q[0] - tm)) q = z;
        return q && Math.abs(q[0] - tm) < 5000 && [x.s.name, q[1].toFixed(1) + '°', x.c];
      })
      .filter(Boolean);
    g.strokeStyle = '#eef1f2';
    g.lineWidth = 1;
    g.beginPath();
    g.moveTo(px, t);
    g.lineTo(px, H - b);
    g.stroke();
    const bw = 168,
      bh = 22 + rows.length * 18,
      bx = px + bw + 12 > W ? Math.max(2, px - bw - 10) : px + 10,
      by = Math.max(0, Math.min(t, H - bh));
    g.fillStyle = '#2f3a42';
    g.fillRect(bx, by, bw, bh);
    g.textAlign = 'left';
    g.fillStyle = '#9aa6ae';
    g.fillText(((now - tm) / 60000).toFixed(1) + ' min ago', bx + 8, by + 15);
    rows.forEach((q, i) => {
      const y = by + 33 + i * 18;
      g.fillStyle = q[2];
      g.beginPath();
      g.arc(bx + 13, y - 4, 4, 0, 7);
      g.fill();
      g.fillStyle = '#eef1f2';
      g.textAlign = 'left';
      g.fillText(q[0], bx + 24, y);
      g.textAlign = 'right';
      g.fillText(q[1], bx + bw - 8, y);
    });
  }
}
