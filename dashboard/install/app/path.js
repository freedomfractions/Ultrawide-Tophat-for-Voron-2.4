// The wide AFC card: spools on the left, then the filament's path through every switch to the nozzle.
// Filament is drawn only where the switches say it is. Between two switches that disagree its tip could be anywhere,
// so that stretch shows a short stub while nothing moves. While AFC is feeding, see trip.js.
const bufSw = (n, end) =>
  prefs.afc[end] || `filament_switch_sensor ${n}_${end == 'full' ? 'compressed' : 'expanded'}`;
// While the extruder turns, marks run along the loaded filament at its real speed, and back when it is pulled out.
// The printer reports that speed four times a second, so it is smoothed a little.
// A retraction is over in a few hundredths of a second: one reading that happens to hit it is skipped, two in a row are real.
// They sit on a layer of their own, at 20 pictures a second: redrawing everything each time kept one core of a Pi 3 busy.
const FLOW = { raw: 0, last: 0, v: 0, at: 0, t: 0, id: 0, gap: 32, scale: 12 }; // gap = pixels between two marks, scale = pixels per mm of filament
const flowRaw = () => (live ? FLOW.raw : 0),
  flowIn = v => {
    const odd = x => x < -0.5 || x > 25;
    if (!odd(v) || odd(FLOW.last)) FLOW.raw = v;
    FLOW.last = v;
  };
function flowDraw() {
  const on = Math.min(1, Math.abs(FLOW.v) * 2);
  for (const e of document.querySelectorAll('.flow .mk')) {
    e.style.strokeDashoffset = -FLOW.at;
    e.style.opacity = on * 0.6;
  }
  const d = filamentWidth(),
    n = document.querySelector('.flow .rate');
  if (n) {
    const x = on > 0.2 ? `${Math.max(0, (FLOW.v * Math.PI * d * d) / 4).toFixed(1)} mm³/s` : '';
    if (n.textContent != x && (!x || !n._t || FLOW.t - n._t > 400)) {
      n.textContent = x;
      n._t = FLOW.t;
    }
  }
}
function flowStep() {
  const t = performance.now();
  FLOW.id = 0;
  if (!document.querySelector('.flow .mk')) {
    FLOW.v = 0;
    return;
  }
  {
    const dt = Math.min(0.15, (t - FLOW.t) / 1000);
    FLOW.t = t;
    FLOW.v += (flowRaw() - FLOW.v) * (1 - Math.exp(-dt / 0.5));
    if (!flowRaw() && Math.abs(FLOW.v) < 0.05) FLOW.v = 0;
    FLOW.at = (FLOW.at + Math.max(-300, Math.min(300, FLOW.v * FLOW.scale)) * dt) % FLOW.gap;
    flowDraw();
    if (!FLOW.v) return;
  }
  FLOW.id = setTimeout(flowStep, 50);
}
const flowGo = () => {
  if (!FLOW.id && (flowRaw() || FLOW.v) && document.querySelector('.flow .mk')) {
    FLOW.t = performance.now();
    FLOW.id = setTimeout(flowStep, 50);
  }
};

// The moving tip is worked out in trip.js and drawn on the fast layer, twenty times a second while it moves.
let tipId = 0;
const clock = () => performance.now() / 1000,
  tripSee = () => {
    if (live)
      Trip.see({
        status: klipperStatus,
        set: settings,
        lanes: lanes(),
        moving: afcMoving(),
        ok: klippy == 'ready',
        t: clock(),
      });
  };
// false = the drawing is of another stretch, or the tip is no longer known: time to draw it all again
function tripDraw() {
  const a = Trip.at(clock()),
    l = document.querySelectorAll('.flow .tip');
  if (!a || (l[0] && l[0].dataset.k != a.kind + a.lane)) return false;
  for (const e of l) e.style.strokeDasharray = `${a.n * 100} 200`;
  return true;
}
function tripStep() {
  tipId = 0;
  if (!document.querySelector('.flow .tip')) return;
  if (!tripDraw()) return paint();
  tipId = setTimeout(tripStep, 50);
}
const tripGo = () => {
  if (document.querySelector('.flow .tip')) {
    if (tipId) tripDraw();
    else tripStep();
  }
};

const PATH_MIN = 1040; // card width from which the path is shown
const PATH_LANES = 4; // lanes of one unit that fit in the path

const laneFull = x => esc(laneName(x) + (toolsOf(x).length ? ` (${toolsOf(x).join(', ')})` : '')),
  pathTell = () => Trip.tell(id => laneFull(lanes().find(x => x.id == id) || { id }));
function afcPath(l, c, any, width, next) {
  const full = laneFull;
  const A = klipperStatus.AFC,
    n = l.length,
    H = 254,
    roll = l
      .map((x, i) => ({ i, x, nx: nextLane(x) }))
      .map(r => ({ ...r, j: r.nx ? l.indexOf(l.find(z => z.id == r.nx.n.id)) : -1 }))
      .filter(r => r.j >= 0),
    G = roll.length ? 30 : 0,
    W = Math.max(640, width - 20 - 206 - 112 - 20 - G),
    moving = afcMoving() && klippy == 'ready';
  const tip = Trip.at(clock()),
    trip =
      tip && tip.kind == 'tail' && lanes().some(x => x.id == tip.lane && x.tool_loaded)
        ? null
        : tip,
    sus = Trip.bad,
    tell = pathTell(),
    fail = tell && tell.last,
    TL = trip && l.find(x => x.id == trip.lane);
  const act = (moving && A.current_lane) || (fail && fail.lane) || (any || {}).id || null,
    al = l.find(x => x.id == act),
    away = act && !al && lanes().find(x => x.id == act); // away = in use, but on another unit
  // With several units, follow the lane that is in use, else the one that is picked.
  const via = c,
    hubO = klipperStatus['AFC_hub ' + (via.hub || (A.hubs || [])[0])] || {},
    exn = via.extruder || (A.extruders || [])[0],
    ex = klipperStatus['AFC_extruder ' + exn] || {},
    bn = via.buffer || (A.buffers || [])[0],
    buf = bn && klipperStatus['AFC_buffer ' + bn];
  const hub = !!hubO.state,
    rin = ex.tool_start ? !!ex.tool_start_status : !!ex.tool_end_status,
    rout = ex.tool_end ? !!ex.tool_end_status : rin,
    tout = rout && !(ex.tool_end ? sus.tout : sus.tin),
    tin = (rin && !sus.tin) || (!!ex.tool_end && tout && !!sus.tin);
  const top = 24,
    rh = (H - top) / n,
    y = i => top + rh * i + rh / 2 + 8,
    my = Math.round((y(0) + y(n - 1)) / 2);
  const X = {
    prep: W * 0.06,
    load: W * 0.16,
    hub: W * 0.335,
    tn0: W * 0.42,
    tn1: W * 0.42 + 168,
    tin: W * 0.755,
    tout: W * 0.865,
    noz: W * 0.955,
  };
  const lane = i =>
    `M${X.load} ${y(i)}C${(X.load + X.hub) / 2 + 20} ${y(i)} ${(X.load + X.hub) / 2} ${my} ${X.hub} ${my}`;
  const main = `M${X.hub} ${my}H${X.tin}`,
    tail = `M${X.tout} ${my}H${X.noz - 16}Q${X.noz} ${my} ${X.noz} ${my + 16}V${my + 46}`;
  const hex = x => (/^#[0-9a-f]{6}$/i.test(x && x.color) ? x.color : '#7d8a93');
  // Everything is drawn in one order, whatever it belongs to: boxes, tubes, gears and nozzle, filament, then switches and text.
  // All tube outlines go under all tube insides, so tubes that meet run into each other without a line between them.
  // The moving tip and the marks are on a layer above all this, so nothing that filament passes may lie over it here.
  let box = '',
    gear = '',
    s = '',
    top2 = '',
    mk = '';
  const tubes = [];
  // from..to are fractions of the stretch, 0 to 1
  const fil = (d, col, a = 0, b = 1, cls = '') =>
    b <= a
      ? ''
      : `<path class="fo ${cls}" pathLength="100" d="${d}" ${cls ? '' : `stroke-dasharray="${(b - a) * 100} 200" stroke-dashoffset="${-a * 100}"`}/>` +
        `<path class="fi ${cls}" pathLength="100" d="${d}" stroke="${col}" ${cls ? '' : `stroke-dasharray="${(b - a) * 100} 200" stroke-dashoffset="${-a * 100}"`}/>`;
  // One stretch between two switches: both on = full, one on = a stub from that end.
  const still = (d, x = X.hub) =>
      `<path class="fi still" d="${d}" stroke-dashoffset="${x - X.hub}"/>`,
    tipOn = (k, x) => trip && trip.kind == k && (!x || x.id == trip.lane);
  const part = (d, col, up, dn, stub = 0.14, run = moving) =>
    up && dn
      ? fil(d, col)
      : up
        ? fil(d, col, 0, stub) + (run ? fil(d, col, 0, 1, 'run') : '')
        : dn
          ? fil(d, col, 1 - stub, 1)
          : '';
  const sw = (x, yy, on, label, lab, odd) =>
    `<g><path class="st" d="M${x} ${yy - 9}v-7"/>` +
    `<circle class="sw ${odd ? 'odd' : on ? 'on' : ''}" cx="${x}" cy="${yy - 23}" r="8"/>` +
    `${odd ? `<path class="tick" d="M${x} ${yy - 27.5}v5M${x} ${yy - 20}v1.500"/>` : on ? `<path class="tick" d="M${x - 3.5} ${yy - 23}l2.600 2.800 4.600-5.200"/>` : ''}${label ? `<text x="${x}" y="${lab}" text-anchor="middle">${label}</text>` : ''}` +
    `</g>`;
  for (let i = 0; i < n; i++)
    tubes.push(`M0 ${y(i)}H${X.load}${lane(i).replace(/^M\S+ \S+?(?=C)/, '')}`);
  tubes.push(main + `H${X.tout}` + tail.replace(/^M\S+ [^H]+/, ''));
  l.map((x, i) => [x, i])
    .sort((a, b) => (a[0].id == act) - (b[0].id == act))
    .forEach(([x, i]) => {
      const col = hex(x),
        pl = `M${X.prep} ${y(i)}H${X.load}`,
        mine = x.id == act;
      if (x.prep) s += fil(`M0 ${y(i)}H${X.prep}`, col);
      s += part(pl, col, x.prep, x.load, 0.3, moving && mine);
      if (tipOn('feed', x) || tipOn('park', x)) return;
      if (mine && fail && fail.dir > 0 && !hub) s += fil(lane(i), col, 0, 0.25) + still(lane(i));
      else if ((mine && !TL) || (mine && hub))
        s += part(lane(i), col, x.load, hub, x.loaded_to_hub ? 0.62 : 0.25);
      else if (x.load) s += fil(lane(i), col, 0, x.loaded_to_hub ? 0.62 : 0.25);
    });
  const col = al ? hex(al) : '#aab4ba';
  // the moving tip: on the main stretch, between the gears, down to the nozzle, or between a lane and the hub
  const way =
      { main, gears: `M${X.tin} ${my}H${X.tout}`, tail }[trip && trip.kind] ||
      (TL && lane(l.indexOf(TL))),
    tc = TL ? hex(TL) : col;
  if (trip && TL)
    mk = ['fo', 'fi']
      .map(
        k =>
          `<path class="${k} tip" data-k="${trip.kind + trip.lane}" pathLength="100" d="${way}" stroke-dasharray="0 200" ${k == 'fi' ? `stroke="${tc}"` : ''}/>`
      )
      .join('');
  const lost = fail && hub && !tin,
    gx1 =
      lost && fail.mm != null && !fail.full
        ? X.hub + (X.tin - X.hub) * Math.min(1, fail.mm / fail.L)
        : X.tin; // after an error: how far it can have got
  s +=
    (tipOn('main') ? '' : lost ? still(`M${X.hub} ${my}H${gx1}`) : part(main, col, hub, tin)) +
    (tipOn('gears')
      ? ''
      : fail && fail.dir > 0 && tin && !tout
        ? still(`M${X.tin} ${my}H${X.tout}`, X.tin)
        : part(`M${X.tin} ${my}H${X.tout}`, col, tin, tout, 0.3));
  if (tout && !tipOn('tail')) s += al && al.tool_loaded ? fil(tail, col) : fil(tail, col, 0, 0.2);
  for (const [r, e, x] of [
    [rin, tin, X.tin],
    [rout, tout, X.tout],
  ])
    if (r && !e) s += fil(`M${x - 13} ${my}H${x + 13}`, '#d99a2b'); // a piece nobody can explain
  // The buffer (a TurtleNeck, for example): two end switches and the direction it is heading. Its exact position is not measured.
  if (buf) {
    const a = (klipperStatus[bufSw(bn, 'full')] || {}).filament_detected,
      b = (klipperStatus[bufSw(bn, 'empty')] || {}).filament_detected,
      on = buf.enabled && buf.active_lane;
    const x0 = X.tn0 + 20,
      x1 = X.tn1 - 20,
      yy = my + 38,
      dir = buf.state == 'Advancing' ? 1 : buf.state == 'Trailing' ? -1 : 0,
      px = a && !b ? x0 + 23 : b && !a ? x1 - 23 : (x0 + x1) / 2,
      pct = Math.round(((buf.multiplier ?? 1) - 1) * 1000) / 10;
    box += `<rect class="bx" x="${X.tn0 - 8}" y="${my - 40}" width="${X.tn1 - X.tn0 + 16}" height="126" rx="8"/>`;
    top2 +=
      `<g><text class="h" x="${(x0 + x1) / 2}" y="${my - 20}" text-anchor="middle">${esc(prefs.afc.buffer)}</text>` +
      `<path class="tr" d="M${x0} ${yy}H${x1}"/>` +
      `<circle class="sw ${a ? 'on' : ''}" cx="${x0}" cy="${yy}" r="8"/>` +
      `<circle class="sw ${b ? 'on' : ''}" cx="${x1}" cy="${yy}" r="8"/>` +
      (on
        ? `<g class="kn"><rect x="${px - 13}" y="${yy - 11}" width="26" height="22" rx="5"/>` +
          `${dir ? `<path d="M${px - 4 * dir} ${yy - 5}l${8 * dir} 5 ${-8 * dir} 5"/>` : ''}` +
          `</g>`
        : '') +
      `<text x="${x0 - 12}" y="${yy + 23}">Empty</text><text x="${x1 + 12}" y="${yy + 23}" text-anchor="end">Full</text>` +
      `<text class="v" x="${(x0 + x1) / 2}" y="${yy + 40}" text-anchor="middle">` +
      `${!on ? 'Not in use' : a && b ? 'Check its switches' : `${dir > 0 ? 'Filling' : dir < 0 ? 'Emptying' : ''}, feed ${pct > 0 ? '+' : pct < 0 ? '−' : ''}${Math.abs(pct)}%`}` +
      `</text>` +
      `</g>`;
  }
  if (al && al.tool_loaded && hub && tin && tout) {
    const i = l.indexOf(al),
      [r, g, b] = [1, 3, 5].map(k => parseInt(col.slice(k, k + 2), 16)),
      from = al.prep
        ? `M0 ${y(i)}H${X.load}` + lane(i).replace(/^M\S+ \S+?(?=C)/, '')
        : al.load
          ? lane(i)
          : `M${X.hub} ${my}`;
    mk = `<path class="mk" d="${from}H${X.tout}${tail.replace(/^M\S+ [^H]+/, '')}" stroke="${r * 0.3 + g * 0.59 + b * 0.11 > 150 ? '#000' : '#fff'}" stroke-dasharray="9 ${FLOW.gap - 9}"/>`;
  }
  if (lost && gx1 < X.tin) top2 += `<path class="guess" d="M${gx1} ${my - 17}v34"/>`;
  // toolhead
  const nz = klipperStatus[exn] || klipperStatus.extruder || {},
    gx = (X.tin + X.tout) / 2;
  box += `<rect class="bx" x="${X.tin - 34}" y="${my - 64}" width="${W - X.tin + 32}" height="128" rx="8"/>`;
  gear +=
    `<g class="gear"><circle cx="${gx}" cy="${my - 13}" r="7"/>` +
    `<circle cx="${gx}" cy="${my + 13}" r="7"/></g>` +
    `<path class="nz" d="M${X.noz - 15} ${my + 46}h30v8l-11 13h-8l-11-13z"/>`;
  top2 +=
    `<text class="h" x="${X.tin - 22}" y="${my + 50}">Toolhead</text>` +
    `<text class="v" x="${X.noz}" y="${my + 86}" text-anchor="middle">${nz.temperature == null ? '' : Math.round(nz.temperature) + '°'}` +
    `</text>`;
  l.forEach((x, i) => {
    top2 += sw(X.prep, y(i), x.prep) + sw(X.load, y(i), x.load);
  });
  top2 +=
    `<text class="h" x="${X.prep}" y="13" text-anchor="middle">Prep</text>` +
    `<text class="h" x="${X.load}" y="13" text-anchor="middle">Load</text>` +
    sw(X.hub, my, hub, 'Hub', my - 40) +
    sw(X.tin, my, rin, 'In', my - 40, rin && !!sus.tin) +
    sw(X.tout, my, rout, 'Out', my - 40, rout && !!(ex.tool_end ? sus.tout : sus.tin));
  // one plain sentence, including when the switches don't add up
  const t = al && full(al);
  let say2,
    warn = 0,
    why = tell ? tell.why : [];
  if (away) say2 = `${full(away)} is in use on another unit`;
  else if (moving && al)
    say2 = `${esc({ ToolSwap: 'Changing to', Loading: 'Loading', Unloading: 'Unloading', Ejecting: 'Ejecting', Moving: 'Moving' }[A.current_state] || A.current_state)} ${t}${Trip.late(clock()) ? ', taking longer than expected' : ''}`;
  else if (tell) {
    say2 = tell.say;
    warn = 1;
  } else if (al && al.tool_loaded && !(al.prep && al.load)) {
    say2 = `${t} has run out at the spool end`;
    warn = 1;
  } else if (al && al.tool_loaded && !(hub && tin && tout)) {
    say2 = `${t} should be loaded, but ${[!hub && 'the hub', !tin && 'toolhead in', !tout && 'toolhead out'].filter(Boolean).join(' and ')} sees no filament`;
    warn = 1;
  } else if (!al && (hub || tin || tout)) {
    say2 = `Filament at ${[hub && 'the hub', tin && 'toolhead in', tout && 'toolhead out'].filter(Boolean).join(' and ')}, but no lane is loaded`;
    warn = 1;
  } else say2 = al ? `${t} is loaded\n` : 'Nothing loaded';
  const nx = al && !moving && !tell && nextLane(al);
  if (nx && !away) say2 += `, then ${esc(nx.name)}${nx.why ? ` (${nx.why})` : ''}`;
  // the filament's name gets the room that is left
  const room = Math.floor((W - X.hub - 20) / 9.4) - say2.length - 2,
    fn = (al && al.filament_name) || '';
  say2 = say2.replace(
    '\n',
    fn && room > 5 ? ': ' + esc(fn.length > room ? fn.slice(0, room - 1).trim() + '…' : fn) : ''
  );
  // Which lane takes over from which: arrows left of the spools. The one that counts now is blue, a doubtful one orange.
  roll.sort((a, b) => (a.x == al) - (b.x == al));
  const arrows = roll
    .map((r, k) => {
      const gx = roll.length > 1 ? 2 + Math.round((11 * k) / (roll.length - 1)) : 10,
        a = y(r.i) + 8,
        b = y(r.j) - 8,
        d = b > a ? 1 : -1;
      return `<path class="${r.nx.why ? 'odd' : r.x == al ? 'now' : ''}" d="M${G} ${a}H${gx + 6}Q${gx} ${a} ${gx} ${a + 6 * d}V${b - 6 * d}Q${gx} ${b} ${gx + 6} ${b}H${G - 3}M${G - 8} ${b - 5}l6 5-6 5"/>`;
    })
    .join('');
  top2 +=
    `<text class="say ${warn ? 'warn' : ''}" x="${X.hub + 20}" y="16">${warn ? '⚠ ' : ''}${say2}` +
    `</text>${why.map((w, i) => `<text class="why" x="${X.hub + 20}" y="${36 + 18 * i}">${w}</text>`).join('')}`;
  return (
    `<div class="fp">${
      G
        ? `<svg class="roll" style="width:${G}px" viewBox="0 0 ${G} ${H}" role="img" aria-label="Which lane takes over">` +
          `${arrows}</svg>`
        : ''
    }` +
    `<div class="rows" style="padding-top:${top}px">${l.map(x => laneRow(x, moving)).join('')}` +
    `</div>` +
    `<div class="fw"><svg class="flow ${A.current_state == 'Unloading' ? 'back' : ''}" viewBox="0 0 ${W} ${H}" role="img" aria-label="Filament path">` +
    `${box}${['tb', 'ti'].map(k => `<path class="${k}" d="${tubes.join('')}"/>`).join('')}${gear}${s}${top2}` +
    `</svg>` +
    `<svg class="flow fast" viewBox="0 0 ${W} ${H}" aria-hidden="true">${mk}` +
    `<text class="v rate" x="${X.tin - 22}" y="${my + 86}">` +
    `</text></svg></div><div class="col acts">${afcButtons(c, any)}${next ? `<button data-lane="${esc(next.id)}">Next unit</button>` : ''}` +
    `</div>` +
    `</div>`
  );
}
function laneRow(x, moving, tell) {
  const k = laneInfo(x, moving),
    nx = tell && nextLane(x);
  return (
    `<button class="lrow ${k.cls}" data-lane="${esc(x.id)}">` +
    `<b>${k.name}${toolTag(x)}</b><span class="hs ${k.kind}" style="--c:${k.col}">` +
    `${k.has ? `<i style="width:${k.pc}%"></i>` : ''}</span>` +
    `<span class="g ${k.low ? 'low' : ''}">${k.has ? (k.known ? k.grams : 'No weight') : 'Empty'}${nx ? `<small class="nx ${nx.why ? 'low' : ''}">then ${esc(nx.name)}</small>` : ''}` +
    `</span>` +
    `</button>`
  );
}
