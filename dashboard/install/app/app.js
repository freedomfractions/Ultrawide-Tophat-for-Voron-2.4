// Layouts, popouts, touch and the printer connection.
const contextTracker = new Context(),
  deck = $('#deck'),
  pointers = new Map();
let gesture = null,
  swiped = false;
let toastTimer;
function say(t, bad) {
  const e = $('#toast');
  e.textContent = t;
  e.className = bad ? 'bad' : '';
  e.style.display = 'block';
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (e.style.display = 'none'), bad ? 6000 : 2000);
}
const fail = e => say(e.message || String(e), 1);

// ---------- sending to the printer
// true when the printer took it
async function send(g, kind, label) {
  let held = false;
  try {
    if (kind) {
      if (busy && !(kind == 'jog' && busy.kind == 'jog')) return say(`Still busy: ${busy.label}`);
      busy = { kind, label, n: (busy ? busy.n : 0) + 1 };
      held = true;
      const st = (
        await printer.rpc('printer.objects.query', { objects: { print_stats: ['state'] } })
      ).status.print_stats.state;
      if (st == 'printing' || (kind == 'home' && st == 'paused'))
        return say('Not while a print is running', 1);
    }
    say(label);
    await printer.rpc('printer.gcode.script', { script: g });
    return true;
  } catch (e) {
    fail(e);
  } finally {
    if (held && busy && --busy.n < 1) busy = null;
    draw();
  }
}
async function call(m, p, label) {
  try {
    say(label);
    await printer.rpc(m, p);
  } catch (e) {
    fail(e);
  }
}

// ---------- cards on the screen. The elements stay put, so the camera and graph never restart.
const card = k => $(`.card[data-k=${k}]`);
// With full_screen (the default) the Spools card has the screen to itself. What was there, and Auto, come back when it closes.
let spBack = null;
function spTakeOver() {
  if (spBack) return;
  spBack = { open, expanded, full, auto, layName, changed, cardWidths };
  auto = false; // Auto would put its own cards back while you work
  open = ['spools'];
  expanded = new Set();
  full = 'spools';
  deck.scrollLeft = 0;
}
function spGiveBack() {
  const b = spBack;
  if (!b) return;
  spBack = null;
  ({ open, expanded, full, layName, changed, cardWidths } = b);
  if (b.auto) {
    auto = true;
    applied = null; // pick the printer's layout again, now
    arranged = 0;
    return tick();
  }
  paint();
}
// A tag held to the reader wakes the screen and brings the Spools card up, unless a question is open.
function spBringUp() {
  if (popOn) return;
  wake = Date.now() + prefs.awake * 1000;
  if (!open.includes('spools')) {
    if (prefs.spFull) spTakeOver();
    else open.push('spools');
  }
  paint();
}
function build() {
  for (const k in CARD_SIZES) {
    const e = document.createElement('section');
    e.className = 'card';
    e.dataset.k = k;
    e.hidden = true;
    e.innerHTML =
      `<div class="hd"><span></span><i></i><button data-full="${k}" aria-label="Full width">` +
      `${icon('full')}</button>` +
      `<button data-tog="${k}" aria-label="Close">${icon('x')}</button>` +
      `</div><div class="bd ${k == 'cam' ? 'cam' : ''}"></div><div class="grip"></div>`;
    deck.append(e);
  }
}
// With Print in front, the message panel opens beside it instead of pushing it over: Resume stays where Pause was.
const keepPrint = () => !full && cardsNow()[0] == 'print';
function widths() {
  if (rest) return [];
  const all = deck.clientWidth - 8,
    a = alertWidth(),
    cards = full ? [full] : cardsNow();
  if (full) return [[full, all - a]];
  if (a && keepPrint() && cards.length > 1) {
    const p = share(all, cards)[0];
    return [p, ...share(all - a - p[1] - 6, cards.slice(1))];
  }
  return share(all - a, cards);
}
const least = k => CARD_SIZES[k][expanded.has(k) ? 3 : 2];
function share(W, vis) {
  const room = W - 6 * (vis.length - 1);
  let want = vis.map(k =>
    Math.max(cardWidths[k] || CARD_SIZES[k][1], expanded.has(k) ? CARD_SIZES[k][3] : 0)
  );
  const sum = want.reduce((a, b) => a + b, 0);
  want = want.map((x, i) => Math.max(least(vis[i]), Math.floor((x * (W + 6)) / sum - 6))); // the gap counts as part of a card, so the same share is the same size however many there are
  let over = want.reduce((a, b) => a + b, 0) - room;
  for (let i = 0; i < 9 && over > 1; i++) {
    const fl = want.map((x, j) => x - least(vis[j])),
      t = fl.reduce((a, b) => a + b, 0);
    if (t < 1) break;
    want = want.map((x, j) => x - Math.min(fl[j], (over * fl[j]) / t));
    over = want.reduce((a, b) => a + b, 0) - room;
  }
  return vis.map((k, i) => [k, Math.floor(want[i])]);
}
// A video whose connection died keeps showing its last picture and reports nothing. So after every reconnect
// the address changes a little, which makes the browser open a new video.
let camRun = 0;
const camAgain = () => {
    camRun++;
    draw();
  },
  camFresh = u =>
    !camRun || !u || /^data:/.test(u) ? u : `${u}${u.includes('?') ? '&' : '?'}run=${camRun}`;
// WebKit keeps downloading a video after its picture is hidden, changed or removed, so each one would add another.
// Only removing the page it is in ends it. That is why the picture sits in a small page (frame) of its own.
function camEnd(el) {
  clearTimeout(el._t);
  const f = $('iframe', el);
  if (f) f.remove();
  el._img = el._u = null;
}
function camOpen(el, u, c) {
  const f = document.createElement('iframe');
  f.tabIndex = -1;
  f.title = '';
  f.srcdoc =
    '<style>html,body{margin:0;height:100%;overflow:hidden;background:#000}img{width:100%;height:100%;object-fit:cover;display:block}img[hidden]{display:none}</style>';
  f.onload = () => {
    f.onload = null;
    if (el._u !== u) return;
    const img = (el._img = f.contentDocument.createElement('img'));
    img.alt = '';
    img.hidden = true;
    img.onload = () => {
      if (el._img != img) return;
      img.hidden = false;
      f.style.opacity = 1;
      $('p', el).textContent = '';
      if (el._still) nextShot(el, u);
    };
    img.onerror = () => {
      if (el._img != img) return;
      camEnd(el);
      el._u = u;
      $('p', el).textContent = 'No picture from the camera';
      el._t = setTimeout(() => {
        el._u = null;
        draw();
      }, 5000);
    };
    img.style.transform = `scale(${c.flip_horizontal ? -1 : 1},${c.flip_vertical ? -1 : 1}) rotate(${c.rotation || 0}deg)`;
    img.src = u;
    f.contentDocument.body.append(img);
  };
  el.append(f);
}
// The camera eases off when the printer's board is busy, so a picture can never starve Klipper.
// Moonraker reports the board every second. Busy: CPU over the limit for 10 s, too hot, or throttling right now.
// Then one step down every 10 s (full video, 5, 2, 1 picture a second); after 2 calm minutes one step back up.
// Going back up and being busy again within 3 minutes doubles that wait, so it doesn't swing up and down.
const EASE = { lv: 0, over: 0, calm: 0, step: 0, up: 0, wait: 120, hot: 0, why: '' };
const camSteps = () => {
    const f = prefs.camFps;
    return [f, ...[5, 2, 1].filter(x => !f || x < f)];
  },
  camRate = () => camSteps()[Math.min(EASE.lv, camSteps().length - 1)];
function easeIn(p) {
  const now = Date.now(),
    cpu = ((p || {}).system_cpu_usage || {}).cpu,
    t = (p || {}).cpu_temp;
  if (cpu == null) return;
  const o = prefs.ease,
    busy = o.on && (cpu > o.cpu || t >= o.temp || EASE.hot),
    calm = cpu < Math.min(50, o.cpu - 10) && !(t >= o.temp - 5) && !EASE.hot,
    was = EASE.lv;
  EASE.why = EASE.hot ? 'throttling' : t >= o.temp ? 'hot' : 'busy';
  if (busy) {
    EASE.calm = 0;
    EASE.over = EASE.over || now;
    if (now - EASE.over >= 10000 && now - EASE.step >= 10000 && EASE.lv < camSteps().length - 1) {
      if (now - EASE.up < 180000) EASE.wait = Math.min(1800, EASE.wait * 2);
      EASE.lv++;
      EASE.step = now;
    }
  } else {
    EASE.over = 0;
    if (calm) {
      EASE.calm = EASE.calm || now;
      if (EASE.lv && now - EASE.calm >= EASE.wait * 1000 && now - EASE.step >= EASE.wait * 1000) {
        EASE.lv--;
        EASE.step = EASE.up = now;
      }
    } else EASE.calm = 0;
  }
  if (!o.on) EASE.lv = 0;
  if (EASE.lv != was) draw();
}
function drawCam(el) {
  const c = camNow(),
    still = !!(c && camRate() && c.snapshot_url),
    u = live && c ? camFresh(printer.url(still ? c.snapshot_url : c.stream_url)) : '';
  if (!$('p', el)) el.innerHTML = '<p></p>';
  if (el._u === u) return;
  camEnd(el);
  el._u = u;
  el._still = still;
  el._at = Date.now();
  $('p', el).textContent = c ? 'Connecting' : 'Pick a camera in Setup';
  if (u) camOpen(el, u, c);
}
// One still at a time: the next is asked for only after the last one arrived, and never while a finger is on the screen.
function nextShot(el, u) {
  clearTimeout(el._t);
  el._t = setTimeout(
    () => {
      if (el._u !== u || !el._img) return;
      if (pointers.size || hold || !el.offsetParent) return nextShot(el, u);
      el._at = Date.now();
      el._img.src = /^data:/.test(u) ? u : u + (u.includes('?') ? '&' : '?') + 't=' + el._at;
    },
    Math.max(60, 1000 / (camRate() || 2) - (Date.now() - el._at))
  );
}
// With no cards open: the chosen picture, the time, and what the printer is doing.
// It also covers the cards while the printer sleeps (Klipper's idle timeout) or can't be reached. A tap brings the cards back for a while.
// Anything that needs attention, such as a stopped Klipper or an AFC error, is never covered.
const UNDER = [
  [0, 'off'],
  [25, 'faint'],
  [50, 'medium'],
  [100, 'strong'],
];
let pics = [],
  bgBad = '',
  rest = false,
  wake = 0,
  lostAt = Date.now(),
  lostBusy = false;
function resting() {
  if (!prefs.rest || popOn || Date.now() < wake) return false;
  if (!live) return Date.now() - lostAt > 10000;
  return (
    klippy == 'ready' &&
    (klipperStatus.idle_timeout || {}).state == 'Idle' &&
    !printing() &&
    !paused() &&
    !(klipperStatus.AFC || {}).error_state
  );
}
// Pictures that come with the dashboard go by a plain name, your own by their file name in the printer's config folder.
const BUILTIN = {
    columns: 'Columns',
    landscape: 'Landscape',
    magma: 'Magma',
    nozzle: 'Hot nozzle',
    turbine: 'Turbine',
    city: 'Night city',
    satin: 'Satin',
    gyroid: 'Gyroid',
    carbon: 'Carbon fiber',
    spool: 'Spool',
    strands: 'Strands',
  },
  picUrl = n =>
    BUILTIN[n] ? (self.DEMO_PICS ? DEMO_PICS[n] : `app/backgrounds/${n}.jpg`) : printer.file(n),
  picList = () => [...pics, ...Object.keys(BUILTIN), '']; // your own come first
function setPic(e) {
  const u = prefs.bg && prefs.bg != bgBad ? picUrl(prefs.bg) : '';
  if (e._u !== u) {
    e._u = u;
    e.style.backgroundImage = '';
    e.classList.toggle('pic', !!u);
    if (u) {
      const n = prefs.bg,
        i = new Image();
      i.onload = () => {
        if (e._u == u) e.style.backgroundImage = `url("${u}")`;
      };
      i.onerror = () => {
        bgBad = n;
        say(`Can’t open the background ${n}`, 1);
        draw();
      };
      i.src = u;
    }
  }
  return u;
}
// The same picture, faint, behind the cards. It sits on a layer of its own, so it is painted once and then only mixed in.
function drawBg() {
  const e = $('#bg'),
    b = $('#under'),
    thru = prefs.under > 0 && !rest && !!cardsNow().length;
  e.hidden = !rest && (!!cardsNow().length || !$('#alert').hidden);
  b.hidden = !thru;
  $('#scr').classList.toggle('thru', thru);
  if (thru) {
    setPic(b);
    b.style.opacity = prefs.under / 100;
  }
  if (e.hidden) return;
  const u = setPic(e);
  const d = new Date(),
    { f, left } = progress(),
    p = printing() || paused();
  const what = !live
    ? `No connection to the printer${lostBusy ? '. A print was running.' : ''}`
    : rest
      ? 'Asleep'
      : p
        ? `${paused() ? 'Paused at' : context == 'heating' ? 'Getting ready,' : 'Printing,'} ${Math.floor(f * 100)}%${left > 60 && context != 'heating' ? `, ~${hoursMinutes(left)} left` : ''}`
        : Conf.WHEN[context];
  setHTML(
    e,
    prefs.clock
      ? `<div><div class="clk">${d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}` +
          `</div><div>${d.toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })}` +
          `</div>` +
          `<div class="what ${live ? '' : 'bad'}">${esc(what)}</div></div>`
      : !live
        ? `<div class="what bad">${esc(what)}</div>`
        : u
          ? ''
          : '<div class="dim">Tap an icon to add a card</div>'
  );
}
async function getPics() {
  try {
    pics = (await printer.rpc('server.files.list', { root: 'config' }))
      .map(f => f.path)
      .filter(f => /\.(png|jpe?g|webp|gif)$/i.test(f) && !/(^|\/)\./.test(f))
      .sort();
  } catch {
    // no pictures uploaded yet, or the config folder can't be listed: only the built-in backgrounds
  }
}
let drawQueued = 0;
function draw() {
  if (!drawQueued) {
    drawQueued = 1;
    requestAnimationFrame(() => {
      drawQueued = 0;
      paint();
    });
  }
}
let repaintTimer = 0;
const soon = () => {
  if (!repaintTimer)
    repaintTimer = setTimeout(() => {
      repaintTimer = 0;
      draw();
    }, 250);
}; // at most four repaints a second from printer updates
// Left side, page 1: the cards. Page 2 and on: Auto, then the layouts. The arrows go up and down, STOP is on every page.
let page = 0,
  lastPage = 1;
const pagesOf = () => {
  const items = Object.keys(prefs.layouts).map(
    n =>
      `<button class="pre ${/\S{10}/.test(n) ? 'sm ' : ''}${!auto && n == layName ? 'on' : ''}" data-preset="${esc(n)}">` +
      `<span>${esc(n)}</span></button>`
  );
  items.push(`<button class="pre" data-save="1">${icon('save')}Save</button>`);
  const pages = [items.splice(0, 6)];
  while (items.length) pages.push(items.splice(0, 8));
  return pages;
};
function railPage(n) {
  const pages = pagesOf();
  return n
    ? (n == 1
        ? `<button class="pre auto ${auto ? 'on' : ''}" data-auto="1"><b>Auto</b>` +
          `<small class="cut">${auto ? esc(layName + (changed ? ' (changed)' : '')) : 'follow the printer'}` +
          `</small></button>`
        : '') + pages[n - 1].join('')
    : Object.keys(CARD_SIZES)
        .filter(avail)
        .map(
          k =>
            `<button data-tog="${k}" class="${open.includes(k) ? 'on' : ''}">${icon(k)}` +
            `<span class="cut">${esc(title(k))}</span>` +
            `</button>`
        )
        .join('');
}
// What is already drawn is kept, so a page that slid in stays as it is and only its new neighbour has to be made.
function rail() {
  const r = $('#rail');
  lastPage = pagesOf().length;
  page = Math.min(page, lastPage);
  if (!r.firstChild)
    r.innerHTML = '<div class="pgs"><div class="strip"></div></div><div class="keys"></div>';
  const s = strip(),
    near = [page, page - 1, page + 1].filter(n => n >= 0 && n <= lastPage);
  for (const e of [...s.children]) if (!near.includes(+e.dataset.pg)) e.remove();
  for (const n of near) {
    let e = s.querySelector(`[data-pg="${n}"]`);
    if (!e) {
      e = document.createElement('div');
      e.dataset.pg = n;
      s.append(e);
    }
    const c =
      'pg' +
      (!n && Object.keys(CARD_SIZES).filter(avail).length > 8 ? ' c3' : '') +
      (n < page ? ' above' : n > page ? ' below' : '');
    if (e.className != c) e.className = c;
    e.inert = n != page;
    setHTML(e, railPage(n));
  }
  setHTML(
    $('.keys', r),
    `<button class="tool" data-page="-1" aria-label="${page == 1 ? 'Cards' : 'Back'}" ${page ? '' : 'disabled'}>` +
      `${icon('up')}</button>` +
      `<button class="tool" data-page="1" aria-label="${page ? 'More layouts' : 'Layouts'}" ${page < lastPage ? '' : 'disabled'}>` +
      `${icon('down')}</button>` +
      `<button class="tool" data-setup="1" aria-label="Setup">${icon('set')}</button>` +
      `<button id="estop">${icon('stop')}<span>STOP${prefs.stopHold ? '<small>hold</small>' : ''}</span>` +
      `</button>`
  );
}
function paint() {
  tripSee();
  spWatch();
  document.documentElement.dataset.accent = prefs.accent;
  rest = resting();
  alertBox();
  drawBg();
  const finger = pointers.size && !['drag', 'size', 'pinch'].includes(gesture && gesture.t); // never swap a button out from under a finger
  if (!finger && !hold && !sliding) rail();
  const v = new Map(widths());
  for (const k in CARD_SIZES) {
    const e = card(k),
      b = $('.bd', e),
      x = v.get(k);
    if (x == null) {
      if (!e.hidden) {
        e.hidden = true;
        if (k == 'cam') camEnd(b);
      }
      continue;
    }
    e.hidden = false;
    e.style.width = x + 'px';
    e.style.order = open.indexOf(k) * 2;
    const big = full == k || expanded.has(k),
      fb = $('.hd [data-full]', e),
      alone = k == 'spools' && !!spBack; // full screen, and only that: ✕ closes it and brings the cards back
    $('.grip', e).style.display = full ? 'none' : '';
    $('.hd [data-tog]', e).style.display = full && !alone ? 'none' : '';
    fb.hidden = alone;
    setHTML(fb, icon(full ? 'small' : 'full'));
    fb.ariaLabel = full ? 'Back to normal' : big ? 'Whole screen' : 'Expand';
    fb.classList.toggle('on', big && !full);
    e.classList.toggle('xp', big);
    if (k == 'temps' && b._b && finger) {
      graph($('canvas', b));
      continue;
    }
    if (finger) continue;
    let t = title(k),
      extra = '';
    if (k == 'cam') {
      const c = camNow();
      t = c && !prefs.titles.cam ? c.name.replace(/ Camera$/i, '') : t;
      if (EASE.lv && camRate() != prefs.camFps)
        extra = `<small class="note">${camRate()}/s, Pi ${EASE.why}</small>`;
      if (shownCams().length > 1) extra += '<button data-next="1">Switch</button>';
    }
    if (k == 'move' && x >= 330) {
      const p = (klipperStatus.gcode_move || {}).gcode_position || [];
      extra =
        `<small>${((klipperStatus.toolhead || {}).homed_axes || '').length == 3 ? ['X', 'Y', 'Z'].map((a, i) => `${a} ${(p[i] || 0).toFixed(i == 2 ? 2 : 0)}`).join(' &nbsp;') : 'Not homed'}` +
        `</small>`;
    }
    if (k == 'afc') {
      const a = (klipperStatus.AFC || {}).current_state;
      if (a && !['Idle', 'Initialized'].includes(a)) extra = `<small>${esc(a)}</small>`;
      else if (spoolman === false) extra = '<small class="note">Spoolman offline</small>';
    }
    if (k == 'spools') {
      const h = spHeader(t);
      setHTML($('.hd span', e), h.title);
      setHTML($('.hd i', e), h.extra);
    } else {
      setHTML($('.hd span', e), esc(t));
      setHTML($('.hd i', e), extra);
    }
    if (k == 'temps') drawTemps(b, x >= 480);
    else if (k == 'cam') drawCam(b);
    else setHTML(b, CARD_VIEWS[k](x, big));
  }
  hints();
  flowDraw();
  flowGo();
  tripGo();
}
// The message panel: wide, narrow beside an expanded card (so the filament path still fits), or folded to a strip.
let folded = '';
const ALERT = { wide: 330, slim: 250, fold: 56 },
  alertWidth = () => {
    const a = $('#alert');
    return a.hidden ? 0 : ALERT[a.className] + 6;
  };
function alertBox() {
  const a = $('#alert'),
    afc = klipperStatus.AFC || {},
    m = (afc.message || {}).message;
  let h = '';
  if (!live) h = '<b>Can’t reach the printer</b><p>Trying again every few seconds.</p>';
  else if (klippy && klippy != 'ready')
    h =
      `<b>${klippy == 'startup' ? 'Klipper is starting' : 'Klipper stopped'}</b>` +
      `<p>${esc(klippyMsg)}</p>${klippy == 'startup' ? '' : '<button data-call="printer.firmware_restart" data-ask="Restart the firmware? Heaters turn off." data-l="Restarting">Restart firmware</button>'}`;
  else if (afc.error_state)
    h =
      `<b>${esc(title('afc'))} needs attention</b><p>${esc(m || 'AFC reported an error. The console in Mainsail or Fluidd has the details.')}` +
      `</p>`;
  if (rest) h = '';
  else if (!h || h != folded) folded = '';
  a.hidden = !h;
  a.className = folded ? 'fold' : full ? 'slim' : 'wide';
  a.style.order = keepPrint() ? open.indexOf('print') * 2 + 1 : -1;
  // what is known about the filament, unless the path already says it
  const g = h && live && !folded && !document.querySelector('.flow') && pathTell(),
    more = g ? `<p><b>${g.say}</b> ${g.why.join(' ')}</p>` : '';
  a._msg = h;
  setHTML(
    a,
    folded
      ? `<button data-fold="1" aria-label="Show the message">${icon('warn')}</button>`
      : h && h + more + '<button data-fold="1">Hide</button>'
  );
}

// ---------- layouts
function apply(n) {
  const l = prefs.layouts[n];
  if (!l) return;
  spBack = null; // this replaces what Spools was going to bring back
  open = l.map(x => x[0]);
  cardWidths = {};
  l.forEach(([k, x]) => {
    if (x) cardWidths[k] = x;
  });
  expanded = new Set(l.filter(x => x[2]).map(x => x[0]));
  full = null;
  layName = n;
  changed = false;
  deck.scrollLeft = 0;
  draw();
}
function touched() {
  arranged = Date.now();
  changed = true;
}
function tick() {
  const now = Date.now();
  if (live && klipperStatus.print_stats) {
    context = contextTracker.update(klipperStatus, now, {
      flh: (meta && meta.first_layer_height) || 0.25,
      swap: prefs.swap,
      finished: prefs.finished,
    });
    if (
      auto &&
      context != applied &&
      !popOn &&
      !pointers.size &&
      now - arranged >= prefs.hold * 1000
    ) {
      const n = prefs.when[context],
        first = applied == null;
      applied = context;
      if (n && (n != layName || changed)) {
        apply(n);
        if (!first) say(`${n} layout`);
      }
    }
    offerGuide();
    for (const s of prefs.sensors) {
      const v = temp(s);
      if (v == null) continue;
      const h = (hist[s.source] = hist[s.source] || []);
      h.push([now, v]);
      while (h[0][0] < now - 1200000) h.shift();
    }
  }
  draw();
}

// ---------- settings file
// Sensors the printer has but the file doesn't mention are offered in Setup. Turning one on adds it to the file.
// Switches work the same way.
function discover() {
  const add = (list, found, same) => {
    for (const x of found)
      if (!list.some(y => same(x, y))) {
        while (list.some(y => y.name.toLowerCase() == x.name.toLowerCase())) x.name += ' 2';
        list.push({ ...x, found: true });
      }
  };
  add(prefs.sensors, Detect.sensors(objects), (x, y) => x.source == y.source);
  add(
    prefs.switches,
    Detect.switches(objects, settings),
    (x, y) => x.state == y.state || x.on == y.on
  );
}
// Names in the file that this printer doesn't have. Shown in Setup, because a misspelt one otherwise just stays empty.
function problems() {
  if (!objects.length) return prefs.warn;
  const no = o => o && !objects.some(x => x.toLowerCase() == o.toLowerCase()),
    out = [...prefs.warn];
  for (const s of prefs.sensors)
    if (no(srcObj(s.source))) out.push(`Sensor ${s.name}: the printer has no ${srcObj(s.source)}`);
  for (const s of prefs.switches)
    if (no(srcObj(s.state || '')))
      out.push(`Switch ${s.name}: the printer has no ${srcObj(s.state)}`);
  for (const n of prefs.cams)
    if (!cams.some(c => c.name.toLowerCase() == n.toLowerCase())) out.push(`No camera called ${n}`);
  if (prefs.fan && no(prefs.fan)) out.push(`Part fan: the printer has no ${prefs.fan}`);
  const all = Object.keys(macroDef);
  if (all.length)
    for (const g of prefs.groups)
      for (const m of g.macros)
        if (!macroDef[m.name.toLowerCase()])
          out.push(`Macro group ${g.name}: no macro called ${m.name}`);
  return out;
}
// Auto or one fixed layout is this screen's own choice until the next restart. The file only says how it starts.
let auto = prefs.auto;
function parseConf(t) {
  const was = prefs.auto;
  text = t;
  prefs = Conf.parse(t);
  if (prefs.auto != was) spBack ? (spBack.auto = prefs.auto) : (auto = prefs.auto);
  discover();
}
function useConf() {
  bgBad = '';
  // Spools has the screen: this changes what is under it, and Spools stays (a dropped connection comes by here too)
  const under = spBack;
  if (under) {
    spBack = null;
    ({ open, expanded, full, auto, layName, changed, cardWidths } = under);
  }
  if (layName && prefs.layouts[layName]) {
    if (!changed) apply(layName);
  } else apply(prefs.when.idle || Object.keys(prefs.layouts)[0]);
  if (under) prefs.spFull ? spTakeOver() : open.includes('spools') || open.push('spools');
  if (prefs.warn.length)
    say(
      `${FILE.replace(/^.*\//, '')}: ${prefs.warn[0]}${prefs.warn.length > 1 ? ` (and ${prefs.warn.length - 1} more, see Setup)` : ''}`,
      1
    );
  draw();
}
async function loadConf() {
  try {
    const t = await printer.read(FILE);
    onPrinter = t != null;
    if (t != null) parseConf(t);
    useConf();
  } catch (e) {
    fail(e);
  }
}
// Re-reads the file first, so an edit made in Mainsail in the meantime is kept.
let saving = Promise.resolve();
function save(changes) {
  return (saving = saving.then(async () => {
    try {
      let t = await printer.read(FILE);
      if (t == null) t = text;
      for (const c of changes) t = typeof c == 'function' ? c(t) : Conf.set(t, ...c); // a change is [section, option, value], or a function of the text
      await printer.write(FILE, t);
      onPrinter = true;
      parseConf(t);
      draw();
      return true;
    } catch (e) {
      fail(e);
      return false;
    }
  }));
}
const watched = () =>
  [
    ...prefs.sensors.map(s => s.source),
    ...prefs.switches.map(s => s.state),
    partFan(),
    prefs.afc.full,
    prefs.afc.empty,
  ].join();
function confChanged() {
  return (saving = saving.then(async () => {
    const t = await printer.read(FILE).catch(() => null);
    if (t == null || t == text) return;
    const was = watched();
    onPrinter = true;
    parseConf(t);
    applied = null;
    useConf();
    if (was != watched()) await ready();
    if (!prefs.warn.length) say(`Settings updated from ${FILE}`);
  }));
}

// ---------- popouts
function pop(width, html, on) {
  const e = $('#pop');
  popOn = true;
  e.style.width = width + 'px';
  e.style.display = 'flex';
  $('#shade').style.display = 'block';
  e.innerHTML = html;
  e.onclick = ev => {
    const b = ev.target.closest('button');
    if (b && !b.disabled) {
      if (b.dataset.x) shut();
      else if (on) on(b.dataset);
    }
  };
}
function shut() {
  popOn = false;
  $('#pop').style.display = $('#shade').style.display = 'none';
  $('#pop').innerHTML = '';
  draw();
}
const DONE = '<button data-x="1" style="width:90px">Done</button>';
function ask(q, yes, go) {
  pop(
    430,
    `<div class="col"><div style="flex:1;font-size:20px;padding:10px">${esc(q)}</div>` +
      `<div class="r"><button data-x="1" style="min-height:72px">No</button><button class="bad" data-y="1" style="min-height:72px">` +
      `${esc(yes)}</button>` +
      `</div></div>`,
    d => {
      if (d.y) {
        shut();
        go();
      }
    }
  );
}
function heater(s) {
  const name = s.source.replace(/^\S+ /, ''),
    max = (heatMax[s.source.toLowerCase()] || 125) - 5;
  let v = '';
  const go = x => {
    shut();
    const f = () =>
      send(
        /^temperature_fan /.test(s.source)
          ? `SET_TEMPERATURE_FAN_TARGET TEMPERATURE_FAN=${name} TARGET=${x}`
          : `SET_HEATER_TEMPERATURE HEATER=${name} TARGET=${x}`,
        '',
        `${s.name} ${+x ? x + '°' : 'off'}`
      );
    +x < (target(s) || 0) - 20 && printing()
      ? ask(`A print is running. Set ${s.name} to ${+x ? x + '°' : 'off'}?`, 'Set it', f)
      : f();
  };
  const r = () =>
    pop(
      430,
      `<div style="width:130px;display:flex;flex-direction:column;gap:6px"><b class="cut">${esc(s.name)}</b>` +
        `<div class="big" style="flex:1;padding-top:${s.quick.length > 2 ? 2 : 14}px">` +
        `${v || '–'}°</div>${s.quick
          .slice(0, 3)
          .map(x => `<button data-q="${x}">${x}°</button>`)
          .join('')}` +
        `<button data-q="0">Off</button>` +
        `</div><div id="pad">${[1, 2, 3, 4, 5, 6, 7, 8, 9, '⌫', 0, 'Set'].map(x => `<button data-n="${x}" ${x == 'Set' ? `class="go" ${v ? '' : 'disabled'}` : ''}>${x}</button>`).join('')}` +
        `</div>`,
      d => {
        if (d.q != null) return go(d.q);
        if (d.n == 'Set') return go(v);
        if (d.n == '⌫') v = v.slice(0, -1);
        else {
          const n = (v + d.n).replace(/^0+(?=\d)/, '');
          if (+n <= max) v = n;
          else say(`The highest is ${max}°`);
        }
        r();
      }
    );
  r();
}
function params(m) {
  const ps = macroDef[m.toLowerCase()],
    v = {};
  let cur = ps.find(p => /^-?[\d.]+$/.test(p.def)) || ps[0];
  const r = () =>
    pop(
      620,
      `<div class="col" style="flex:1.2"><b class="cut">${esc(nice(m))}</b>` +
        `<div class="scroll col">${ps
          .map(
            p =>
              `<button class="file ${p == cur ? 'on' : ''}" data-p="${p.name}" style="flex:none">` +
              `<span>${esc(p.name.toLowerCase())}</span><small>${v[p.name] ?? (p.def ? `normally ${esc(p.def)}` : 'not set')}` +
              `</small></button>`
          )
          .join('')}` +
        `</div><div class="r"><button data-x="1">Close</button>` +
        `<button class="go" data-run="1">Run</button></div></div><div id="pad">` +
        `${[1, 2, 3, 4, 5, 6, 7, 8, 9, '.', 0, '⌫'].map(x => `<button data-n="${x}">${x}</button>`).join('')}` +
        `</div>`,
      d => {
        if (d.run) {
          shut();
          return runMacro(
            m,
            Object.entries(v)
              .map(([k, x]) => ` ${k}=${x}`)
              .join('')
          );
        }
        if (d.p) cur = ps.find(p => p.name == d.p);
        if (d.n) {
          const o = v[cur.name] || '',
            n = d.n == '⌫' ? o.slice(0, -1) : (o + d.n).slice(0, 8);
          if (n) v[cur.name] = n;
          else delete v[cur.name];
        }
        r();
      }
    );
  r();
}
// ---------- console: any command, with Klipper's own list of commands, their options and the names it knows
const consoleInput = { cmd: '', caps: true, sym: false },
  keyboardWidth = () => $('#scr').clientWidth - $('#rail').offsetWidth - 12; // STOP stays in sight
const HOMES = /^(G28|G32|G34|QUAD_GANTRY_LEVEL|Z_TILT_ADJUST)$/,
  MOVES =
    /^(G[0-3]|G29|G30|BED_MESH_CALIBRATE|BED_TILT_CALIBRATE|SCREWS_TILT_CALCULATE|DELTA_CALIBRATE|PROBE\w*|Z_ENDSTOP_CALIBRATE|MANUAL_PROBE|FORCE_MOVE|MANUAL_STEPPER|SET_KINEMATIC_POSITION|SHAPER_CALIBRATE|TEST_RESONANCES|BEACON_\w+|CARTOGRAPHER_\w+)$/;
// Options of Klipper's own commands (macros bring theirs). G and M codes take theirs without "=".
const COMMAND_OPTIONS = {
  SET_FAN_SPEED: 'FAN SPEED',
  SET_HEATER_TEMPERATURE: 'HEATER TARGET',
  SET_TEMPERATURE_FAN_TARGET: 'TEMPERATURE_FAN TARGET',
  SET_PIN: 'PIN VALUE',
  SET_LED: 'LED RED GREEN BLUE WHITE INDEX TRANSMIT',
  SET_GCODE_OFFSET: 'Z Z_ADJUST X Y MOVE',
  SET_VELOCITY_LIMIT: 'VELOCITY ACCEL SQUARE_CORNER_VELOCITY MINIMUM_CRUISE_RATIO',
  SET_PRESSURE_ADVANCE: 'ADVANCE SMOOTH_TIME EXTRUDER',
  SET_FILAMENT_SENSOR: 'SENSOR ENABLE',
  TEMPERATURE_WAIT: 'SENSOR MINIMUM MAXIMUM',
  SET_STEPPER_ENABLE: 'STEPPER ENABLE',
  SET_IDLE_TIMEOUT: 'TIMEOUT',
  BED_MESH_PROFILE: 'LOAD SAVE REMOVE',
  SET_INPUT_SHAPER: 'SHAPER_FREQ_X SHAPER_FREQ_Y SHAPER_TYPE',
  SET_RETRACTION: 'RETRACT_LENGTH RETRACT_SPEED UNRETRACT_EXTRA_LENGTH UNRETRACT_SPEED',
  ACCELEROMETER_QUERY: 'CHIP',
  QUERY_ADC: 'NAME',
  SET_DISPLAY_TEXT: 'MSG',
  RESPOND: 'MSG TYPE PREFIX',
  G0: 'X Y Z F',
  G1: 'X Y Z E F',
  G4: 'P',
  G28: 'X Y Z',
  M104: 'S T',
  M109: 'S T',
  M140: 'S',
  M190: 'S',
  M106: 'S P',
  M107: 'P',
  M220: 'S',
  M221: 'S',
  M117: '',
};
const namesOf = p => objects.filter(o => o.startsWith(p + ' ')).map(o => o.slice(p.length + 1));
function valuesOf(c, p) {
  const ext = objects.filter(o => /^extruder\d*$/.test(o)),
    heat = [...ext, ...objects.filter(o => o == 'heater_bed'), ...namesOf('heater_generic')];
  const v = {
    FAN: namesOf('fan_generic'),
    HEATER: heat,
    TEMPERATURE_FAN: namesOf('temperature_fan'),
    PIN: namesOf('output_pin'),
    LED: [...namesOf('led'), ...namesOf('neopixel'), ...namesOf('dotstar')],
    EXTRUDER: ext,
    SENSOR:
      c == 'TEMPERATURE_WAIT'
        ? [...heat, ...namesOf('temperature_sensor')]
        : [...namesOf('filament_switch_sensor'), ...namesOf('filament_motion_sensor')],
    LANE: lanes().map(l => l.id),
    STEPPER: Object.keys(settings).filter(k => /^(stepper_\w+|extruder\d*)$/.test(k)),
    LOAD: Object.keys(settings)
      .filter(k => /^bed_mesh \S/.test(k))
      .map(k => k.slice(9)),
    ENABLE: ['1', '0'],
    MOVE: ['1'],
    TRANSMIT: ['1', '0'],
    SHAPER_TYPE: ['mzv', 'ei', '2hump_ei', '3hump_ei', 'zv', 'zvd'],
    CHIP: [...namesOf('adxl345'), ...namesOf('lis2dw'), ...namesOf('mpu9250')],
    TYPE: ['echo', 'command', 'error'],
  }[p];
  if (p == 'REMOVE') return valuesOf(c, 'LOAD');
  const d = ((macroDef[c.toLowerCase()] || []).find(x => x.name == p) || {}).def;
  return [...new Set([...(d ? [d] : []), ...(v || [])])];
}
const cmdList = () =>
  [...new Set([...Object.keys(gHelp), ...Object.keys(macroDef)].map(k => k.toUpperCase()))].sort();
const isGMCode = c => /^[GM]\d+$/.test(c);
// What fits the word being typed: commands, then that command's options, then the values of the option.
function kbHints() {
  const w = consoleInput.cmd.split(' '),
    last = w[w.length - 1],
    L = last.toUpperCase(),
    c = w[0].toUpperCase();
  if (w.length == 1) {
    if (!last)
      return {
        kind: 'recent',
        head: 'Recent commands',
        items: conRecent.slice(0, 12).map(x => ({ t: x, ins: x })),
      };
    const all = cmdList().filter(k => !k.startsWith('_') || L.startsWith('_')),
      a = all.filter(k => k.startsWith(L)),
      b = all.filter(k => !k.startsWith(L) && k.includes(L));
    return {
      kind: 'cmd',
      head: `Commands with ${last}`,
      n: `${a.length + b.length} of ${all.length}`,
      items: [...a, ...b]
        .slice(0, 40)
        .map(k => ({ t: k, d: gHelp[k] || gHelp[k.toLowerCase()] || '', ins: k + ' ' })),
    };
  }
  const own = macroDef[c.toLowerCase()],
    ps =
      own ||
      (COMMAND_OPTIONS[c] || '')
        .split(' ')
        .filter(Boolean)
        .map(name => ({ name, def: '' })),
    eq = last.indexOf('=');
  if (isGMCode(c)) {
    const used = w.slice(1, -1).map(x => x[0].toUpperCase());
    return {
      kind: 'par',
      head: `Options for ${c}`,
      items: ps.filter(p => !used.includes(p.name) && !last).map(p => ({ t: p.name, ins: p.name })),
    };
  }
  if (eq > 0) {
    const p = last.slice(0, eq).toUpperCase(),
      v = last.slice(eq + 1).toLowerCase();
    return {
      kind: 'val',
      head: `${p} can be`,
      items: valuesOf(c, p)
        .filter(x => x.toLowerCase().startsWith(v) && x.toLowerCase() != v)
        .map(x => ({ t: x, ins: last.slice(0, eq + 1) + x + ' ' })),
    };
  }
  const used = w.slice(1, -1).map(x => x.split('=')[0].toUpperCase());
  return {
    kind: 'par',
    head: `Options for ${c}`,
    items: ps
      .filter(p => !used.includes(p.name) && p.name.startsWith(L))
      .map(p => ({ t: p.name + '=', d: p.def ? `normally ${p.def}` : '', ins: p.name + '=' })),
  };
}
function conAdd(t, k, quiet) {
  const m = String(t ?? '');
  if (!m.trim()) return;
  if (k == 's') {
    const one = !m.includes('\n');
    conLog.push({ t: one ? m : m.trim().split('\n').join('; '), k: 's' });
    if (one) conRecent = [m.trim(), ...conRecent.filter(x => x != m.trim())].slice(0, 20);
  } else
    for (const l of m.split('\n'))
      if (l.trim() && l.trim() != 'ok') conLog.push({ t: l, k: /^!!/.test(l) ? 'e' : 'r' });
  if (conLog.length > 300) conLog.splice(0, conLog.length - 300);
  if (!quiet) {
    if (popOn == 'console') conDraw();
    if (open.includes('console')) soon();
  }
}
function conOpen(pre) {
  if (printer.ro) return say('This screen can only look (controls: no)', 1);
  consoleInput.cmd = pre || '';
  consoleInput.sym = false;
  conDraw();
}
function kbSet(k, v) {
  prefs.con[k] = v;
  conDraw();
  save([['console', k == 'side' ? 'keyboard' : 'keyboard_size', v]]);
}
function kbKeys() {
  if (prefs.con.size == 'full') return kbWide();
  const L = consoleInput.sym
      ? ['1234567890', '!@#$%^&*()', '"\':;/\\,?[]', '{}<>+~|`']
      : ['1234567890', 'QWERTYUIOP', 'ASDFGHJKL_', 'ZXCVBNM='],
    up = consoleInput.caps || consoleInput.sym;
  const k = x => {
      x = up ? x : x.toLowerCase();
      return `<button data-k="${esc(x)}">${esc(x)}</button>`;
    },
    row = (s, a = '', b = '') => `<div>${a}${[...s].map(k).join('')}${b}</div>`;
  return (
    `<div class="ckb">${row(L[0])}${row(L[1])}${row(L[2])}${row(
      L[3],
      `<button class="w15 ${consoleInput.caps ? 'on' : ''}" data-caps="1">${consoleInput.caps ? 'ABC' : 'abc'}` +
        `</button>`,
      '<button class="w15" data-bk="1">⌫</button>'
    )}` +
    `<div>` +
    `<button class="w15" data-x="1">Hide</button><button class="w15 ${consoleInput.sym ? 'on' : ''}" data-sym="1">` +
    `${consoleInput.sym ? 'ABC' : '#+='}</button>` +
    `<button class="w15" data-size="1">${prefs.con.size == 'full' ? 'Split' : 'Wide'}` +
    `</button><button class="sp" data-k=" " aria-label="Space">` +
    `</button><button data-k=".">.</button><button data-k="-">-</button><button class="go w2" data-send="1" ${consoleInput.cmd.trim() ? '' : 'disabled'}>Send</button>` +
    `</div></div>`
  );
}
function kbWide() {
  const L = consoleInput.sym
      ? ['!@#$%^&*()', '"\':;/\\,?[]', '{}<>+~|`']
      : ['QWERTYUIOP', 'ASDFGHJKL_', 'ZXCVBNM'],
    up = consoleInput.caps || consoleInput.sym;
  const k = x => {
      x = up ? x : x.toLowerCase();
      return `<button data-k="${esc(x)}">${esc(x)}</button>`;
    },
    n = s =>
      `<i></i>${[...s].map(x => `<button class="num" data-k="${x}">${x}</button>`).join('')}`;
  return (
    `<div class="ckb wide"><div>${[...L[0]].map(k).join('')}<button class="w15" data-bk="1">⌫</button>` +
    `${n('789')}</div>` +
    `<div>${[...L[1]].map(k).join('')}${k('=')}${n('456')}</div>` +
    `<div><button class="w15 ${consoleInput.caps ? 'on' : ''}" data-caps="1">` +
    `${consoleInput.caps ? 'ABC' : 'abc'}</button>${[...L[2]].map(k).join('')}${k('.')}${k('-')}${n('123')}` +
    `</div>` +
    `<div><button class="w15" data-x="1">Hide</button><button class="w15 ${consoleInput.sym ? 'on' : ''}" data-sym="1">` +
    `${consoleInput.sym ? 'ABC' : '#+='}</button>` +
    `<button class="w15" data-size="1">Split</button><button class="sp" data-k=" " aria-label="Space">` +
    `</button><button class="go w2" data-send="1" ${consoleInput.cmd.trim() ? '' : 'disabled'}>Send</button>` +
    `<i></i><button class="num" data-k="0" style="flex:2.06">0</button><button class="num" data-k=".">.</button>` +
    `</div></div>`
  );
}
function conDraw() {
  const h = kbHints(),
    full = prefs.con.size == 'full',
    L = consoleInput.cmd.split(' ').pop(),
    top = h.items[0],
    last = conLog[conLog.length - 1];
  const ghost =
    L && top && h.kind != 'recent' && top.ins.toUpperCase().startsWith(L.toUpperCase())
      ? top.ins.slice(L.length).trimEnd()
      : '';
  const hint = consoleInput.cmd
    ? ghost
      ? 'tap here to finish it'
      : ''
    : full && last
      ? esc(last.t)
      : 'start typing, or pick one';
  const inp =
    `<button class="kin" data-acc="1"><span class="kt">${esc(consoleInput.cmd)}<i class="kcur">` +
    `</i><span class="gh">${esc(ghost)}</span></span><small class="${!consoleInput.cmd && full && last && last.k == 'e' ? 'err' : ''}">` +
    `${hint}</small>` +
    `</button>`;
  if (full)
    pop(
      keyboardWidth(),
      `<div class="col kfull">${inp}<div class="kchips">${fit(
        h.items.slice(0, 40),
        keyboardWidth() - 24,
        9999
      )
        .map((x, i) => `<button data-i="${i}" class="${i ? '' : 'on'}">${esc(x.t)}</button>`)
        .join('')}` + `</div>${kbKeys()}</div>`,
      conKey
    );
  else
    pop(
      keyboardWidth(),
      `<div class="kwrap ${prefs.con.side}"><div class="col kpan" id="kpan">${inp}${kbKeys()}</div>` +
        `<button class="kgrip" id="kgrip" aria-label="Move the keyboard to the other side">${icon('grip')}</button>` +
        `<div class="col kside"><div class="khd"><span class="cut">${esc(h.head)}</span>` +
        `<span>${h.n || ''}</span></div><div class="scroll kits">${h.items
          .map(
            (x, i) =>
              `<button class="kit ${i ? '' : 'on'}" data-i="${i}">` +
              `<b class="cut">${esc(x.t)}</b>${x.d ? `<small class="cut">${esc(x.d)}</small>` : ''}</button>`
          )
          .join('')}` +
        `</div>` +
        `<div class="clog">${conLines(40)}</div></div></div>`,
      conKey
    );
  popOn = 'console';
  const t = $('#pop .kt');
  t.scrollLeft = t.scrollWidth;
  kbGrip();
}
function conKey(d) {
  const h = kbHints(),
    take = x => {
      if (x)
        consoleInput.cmd =
          h.kind == 'recent' ? x.ins : consoleInput.cmd.replace(/\S*$/, '') + x.ins;
    };
  if (d.k != null && !(d.k == ' ' && (!consoleInput.cmd || consoleInput.cmd.endsWith(' '))))
    consoleInput.cmd = (consoleInput.cmd + d.k).slice(0, 400);
  if (d.bk) consoleInput.cmd = consoleInput.cmd.slice(0, -1);
  if (d.i != null) take(h.items[+d.i]);
  if (d.acc && consoleInput.cmd) take(h.items[0]);
  if (d.caps) consoleInput.caps = !consoleInput.caps;
  if (d.sym) consoleInput.sym = !consoleInput.sym;
  if (d.size) return kbSet('size', prefs.con.size == 'full' ? 'half' : 'full');
  if (d.send) return conSend();
  conDraw();
}
// The keyboard follows the finger by its grip and lands on the nearer side. A tap on the grip swaps the sides.
function kbGrip() {
  const g = $('#kgrip'),
    p = $('#kpan');
  if (!g) return;
  g.onpointerdown = e => {
    g.setPointerCapture(e.pointerId);
    const x0 = e.clientX;
    let dx = 0;
    p.classList.add('drag');
    g.onpointermove = m => {
      dx = m.clientX - x0;
      p.style.transform = g.style.transform = `translateX(${dx}px)`;
    };
    g.onpointerup = g.onpointercancel = () => {
      g.onpointermove = g.onpointerup = g.onpointercancel = null;
      p.classList.remove('drag');
      p.style.transform = g.style.transform = '';
      const r = prefs.con.side == 'right';
      if (Math.abs(dx) < 10 || (r ? dx < -150 : dx > 150)) kbSet('side', r ? 'left' : 'right');
    };
  };
}
// Typed commands follow the buttons' rules: no moves or homing during a print, and your macro locks.
async function conSend() {
  const g = consoleInput.cmd.trim();
  if (!g) return;
  const f = g.split(/\s/)[0].toUpperCase(),
    kind = HOMES.test(f) ? 'home' : MOVES.test(f) ? 'motion' : '';
  const no = () =>
    (kind && (printing() || (kind == 'home' && paused()))) ||
    (macroDef[f.toLowerCase()] && macroLocked(f));
  if (no()) return say('Not while a print is running', 1);
  if (kind) {
    try {
      merge({
        print_stats: {
          state: (
            await printer.rpc('printer.objects.query', { objects: { print_stats: ['state'] } })
          ).status.print_stats.state,
        },
      });
      if (no()) return say('Not while a print is running', 1);
    } catch (e) {
      return fail(e);
    }
  }
  consoleInput.cmd = '';
  conAdd(g, 's');
  if (popOn == 'console') conDraw();
  try {
    await printer.rpc('printer.gcode.script', { script: g });
  } catch (e) {
    if (!conLog.slice(-8).some(l => l.t.includes(e.message))) conAdd('!! ' + e.message, 'r');
  }
}
function runMacro(m, a = '') {
  if (macroLocked(m)) return say('Not while a print is running', 1);
  send(m + a, lockP(m) ? (lockH(m) ? 'home' : 'motion') : '', nice(m) + a);
}
function allFiles() {
  pop(
    800,
    `<div class="col"><div class="top"><b>Files</b>${DONE}</div>` +
      `<div class="scroll"><div class="grid2">${files.slice(0, 60).map(fileBtn).join('')}</div></div>` +
      `</div>`,
    d => {
      if (d.file) fileAsk(d.file);
    }
  );
}
async function fileAsk(f) {
  let m = {};
  try {
    m = await printer.rpc('server.files.metadata', { filename: f });
  } catch {
    // no metadata for this file (sliced without it, or Moonraker hasn't scanned it yet)
  }
  const th = thumb(m, f);
  pop(
    560,
    `<div class="col"><div class="now" style="align-items:flex-start">${th ? `<img src="${esc(th)}" alt="" style="width:150px;height:150px">` : ''}` +
      `<div>` +
      `<div style="font-size:18px;overflow-wrap:anywhere">${fname(f)}</div>` +
      `<div class="dim" style="margin-top:8px">${[m.estimated_time && hoursMinutes(m.estimated_time), m.filament_weight_total && Math.round(m.filament_weight_total) + ' g'].filter(Boolean).join(', ')}${m.first_layer_bed_temp ? `<br>Nozzle ${m.first_layer_extr_temp}°, bed ${m.first_layer_bed_temp}°` : ''}` +
      `</div>` +
      `<div style="margin-top:8px">Is the bed clear?</div></div></div><div class="r">` +
      `<button data-x="1" style="min-height:64px">Not now</button><button class="go" data-y="1" style="min-height:64px">Print</button>` +
      `</div></div>`,
    d => {
      if (d.y) {
        shut();
        if (printing() || paused()) return say('A print is already running', 1);
        call('printer.print.start', { filename: f }, 'Starting the print');
      }
    }
  );
}
const arrangement = () =>
  open
    .map(
      k =>
        `${k} ${Math.round(cardWidths[k] || CARD_SIZES[k][1])}${expanded.has(k) ? ' expanded' : ''}`
    )
    .join(', ') || 'none';
const layLine = l =>
  l.map(([k, n, x]) => [k, n || '', x ? 'expanded' : ''].filter(Boolean).join(' ')).join(', ') ||
  'none';
function saveLayout() {
  const own = layName && prefs.layouts[layName];
  pop(
    520,
    `<div class="col"><div class="top"><b>Save these cards</b><button data-x="1" style="width:100px">Cancel</button>` +
      `</div><div class="dim" style="flex:1;padding:6px">${
        cardsNow()
          .map(k => esc(title(k)))
          .join(', ') || 'No cards, just the background'
      }` +
      `</div>${
        own
          ? `<button class="cut" data-s="1" style="min-height:64px" ${changed ? '' : 'disabled'}>` +
            `${changed ? 'Save to' : 'No changes to'} ${esc(layName)}</button>`
          : ''
      }` +
      `<button class="go" data-new="1" style="min-height:64px">Save as a new layout</button>` +
      `</div>`,
    async d => {
      if (d.s && (await save([[`layout ${layName}`, 'cards', arrangement()]]))) {
        changed = false;
        say(`Saved to ${layName}`);
        shut();
      }
      if (d.new) {
        let i = 1;
        while (prefs.layouts[`My layout ${i}`]) i++;
        const n = `My layout ${i}`;
        if (await save([[`layout ${n}`, 'cards', arrangement()]])) {
          layName = n;
          changed = auto = false;
          say(`Saved as ${n}. You can rename it in ${FILE}`);
          shut();
        }
      }
    }
  );
}
let tab = 'Temps';
function setup() {
  let sub = null;
  const body = {
    Temps: () =>
      `<div class="scroll"><div class="grid2">${prefs.sensors
        .map(s => {
          const sh = prefs.show.includes(s.name),
            gr = prefs.graph.includes(s.name),
            c = colour(s.name),
            v = temp(s);
          return (
            `<div class="row"><i class="dot" style="background:${c || 'transparent'}">` +
            `</i><span class="cut">${esc(s.name)} <span class="dim">${v == null ? '–' : Math.round(v) + '°'}</span>` +
            `</span><button data-sh="${esc(s.name)}" class="${sh ? 'on' : ''}">${sh ? 'Shown' : 'Show'}</button>` +
            `<button data-gr="${esc(s.name)}" class="${gr ? 'on' : ''}" ${c ? '' : 'disabled'}>` +
            `${gr ? 'Graphed' : 'Graph'}</button>` +
            `</div>`
          );
        })
        .join('')}` +
      `</div></div>` +
      `<div class="r" style="align-items:center"><span class="dim">Graph length</span>` +
      `${[5, 10, 15, 20].map(m => `<button data-min="${m}" class="${prefs.minutes == m ? 'on' : ''}">${m} min</button>`).join('')}` +
      `</div>`,
    Cameras: () =>
      `<div class="scroll"><div class="grid2">${
        cams
          .map(c => {
            const on = shownCams().includes(c);
            return (
              `<button class="file ${on ? 'on' : ''}" data-c="${esc(c.name)}" style="min-height:56px">` +
              `<span class="cut">${esc(c.name)}</span><b class="${on ? '' : 'dim'}">${on ? 'On' : 'Off'}</b>` +
              `</button>`
            );
          })
          .join('') || '<span class="dim">No cameras are set up in Mainsail or Fluidd</span>'
      }` + `</div></div>`,
    Switches: () =>
      `<div class="scroll"><div class="grid2">${
        prefs.switches
          .map(x => {
            const on = !x.found && x.show;
            return (
              `<button class="file ${on ? 'on' : ''}" data-sw="${esc(x.name)}" style="min-height:56px">` +
              `<span class="cut">${esc(x.name)}<br><small>${esc((x.state || '').replace(/\.[a-z_]+$/, ''))}</small>` +
              `</span><b class="${on ? '' : 'dim'}">${on ? 'Shown' : 'Show'}</b></button>`
            );
          })
          .join('') || '<span class="dim">No lights, fans or pins found</span>'
      }` +
      `</div></div>` +
      `<div class="dim" style="font-size:14px;padding:2px 6px">A pin can be anything, so only show one if you know what it does.</div>`,
    'Auto layout': () =>
      sub
        ? `<div class="scroll"><div style="margin:4px 0 8px">When the printer is at <b>` +
          `${Conf.WHEN[sub]}</b>, show:</div>` +
          `<div class="grid4">${[...Object.keys(prefs.layouts), 'stay']
            .map(
              n =>
                `<button class="cut ${(prefs.when[sub] || 'stay') == n ? 'on' : ''}" data-to="${esc(n)}">` +
                `${n == 'stay' ? 'Don’t switch' : esc(n)}</button>`
            )
            .join('')}` +
          `</div></div>`
        : `<div class="scroll"><div class="grid4">${Object.entries(Conf.WHEN)
            .map(
              ([k, n]) =>
                `<button class="opt" data-w="${k}"><small>${n}</small>` +
                `<span class="cut">${esc(prefs.when[k] || 'Don’t switch')}</span></button>`
            )
            .join('')}` +
          `</div></div>` +
          `<div class="r"><button data-auto="1" class="${prefs.auto ? 'on' : ''}">Start in Auto: ${prefs.auto ? 'yes' : 'no'}` +
          `</button>` +
          `<button data-swap="1" class="${prefs.swap ? 'on' : ''}" style="flex:2">Show loads and unloads during a print: ${prefs.swap ? 'yes' : 'no'}` +
          `</button>` +
          `</div>`,
    Layouts: () =>
      `<div class="dim" style="font-size:14px">Tap a card to switch it between normal and expanded. The others share what is left.</div>` +
      `<div class="scroll col">${Object.entries(prefs.layouts)
        .map(
          ([n, l]) =>
            `<div class="lrowx"><span class="cut">${esc(n)}</span>${
              l.length
                ? l
                    .map(
                      ([k, x, e]) =>
                        `<button class="lchip ${e ? 'on' : ''}" data-lx="${esc(n)}" data-lk="${k}" style="flex:${Math.max(x || CARD_SIZES[k][1], e ? CARD_SIZES[k][3] : 0)}">` +
                        `<b class="cut">${esc(title(k))}</b><small>${e ? 'expanded' : 'normal'}</small>` +
                        `</button>`
                    )
                    .join('')
                : '<span class="dim">background only</span>'
            }` + `</div>`
        )
        .join('')}` +
      `</div>`,
    Background: () =>
      `<div class="scroll"><div class="grid4 six">${picList()
        .map(
          n =>
            `<button class="bgb ${n == prefs.bg ? 'on' : ''}" data-bg="${esc(n || 'none')}">` +
            `${n ? `<img src="${esc(picUrl(n))}" alt="" loading="lazy">` : '<i></i>'}` +
            `<span class="cut">${BUILTIN[n] || (n ? esc(n.replace(/^.*\//, '').replace(/\.\w+$/, '')) : 'Hexagons')}` +
            `</span>` +
            `</button>`
        )
        .join('')}` +
      `</div>${pics.length ? '' : '<p class="dim">To add your own, upload a picture next to printer.cfg, in Mainsail or Fluidd.</p>'}` +
      `</div>` +
      `<div class="r" style="align-items:center"><button data-accent="1">Buttons: ${esc(prefs.accent)}</button>` +
      `<button data-under="1" class="${prefs.under ? 'on' : ''}">Behind the cards: ${UNDER.find(x => x[0] >= prefs.under)[1]}` +
      `</button>` +
      `<button data-rest="1" class="${prefs.rest ? 'on' : ''}">When asleep: ${prefs.rest ? 'on' : 'off'}</button>` +
      `<button data-clock="1" class="${prefs.clock ? 'on' : ''}">Clock: ${prefs.clock ? 'on' : 'off'}</button>` +
      `</div>`,
    About: () =>
      `<div class="scroll" style="font-size:15px;padding:4px 6px"><p style="margin-top:0">Settings live in <b>` +
      `${esc(FILE)}</b>, next to printer.cfg. ${onPrinter ? 'Saving it in Mainsail or Fluidd updates this screen.' : 'It isn’t there yet, so this screen uses what it found on the printer.'}` +
      `</p>` +
      `<p>Names, button commands, macro locks and layouts are all changed in that file.</p>` +
      `${onPrinter ? '' : '<button data-mk="1" style="width:260px">Create the file now</button> '}` +
      `<button data-guide="1" class="go" style="width:260px" ${printer.ro ? 'disabled' : ''}>Open the setup guide</button>` +
      `${problems().length ? `<p style="color:var(--warn)">${problems().map(esc).join('<br>')}</p>` : ''}` +
      `<p class="dim">${printer.kind ? esc(printer.kind) + '. ' : ''}Printer: ${esc(printer.host)}` +
      `</p>` +
      (dashVersion
        ? `<p class="dim">Dashboard ${esc(dashVersion.version || '?')}` +
          (dashVersion.remote_version && dashVersion.remote_version != dashVersion.version
            ? `, ${esc(dashVersion.remote_version)} is ready in Mainsail or Fluidd`
            : '') +
          `</p>`
        : '') +
      `</div>`,
  };
  const r = () => {
    const o = $('#pop .scroll'),
      y = o && o._t == tab + sub ? o.scrollTop : 0;
    pop(
      920,
      `<div class="col"><div class="top"><div class="tabs" style="flex:1">${Object.keys(body)
        .map(
          t =>
            `<button data-tab="${t}" class="${t == tab ? 'on' : ''}" style="font-size:16px">${t}</button>`
        )
        .join('')}` + `</div>${DONE}</div>${body[tab]()}</div>`,
      async d => {
        const toggle = (a, n) => {
          const on = a.includes(n),
            s = sensor(n);
          return [
            ...(!on && s.found ? [[`sensor ${n}`, 'source', s.source]] : []),
            [
              'temps',
              a == prefs.show ? 'show' : 'graph',
              prefs.sensors
                .map(x => x.name)
                .filter(x => (x == n ? !on : a.includes(x)))
                .join(', '),
            ],
          ];
        };
        if (d.tab) {
          tab = d.tab;
          sub = null;
        }
        if (d.sh) await save(toggle(prefs.show, d.sh));
        if (d.gr) await save(toggle(prefs.graph, d.gr));
        if (d.min) await save([['temps', 'graph_minutes', d.min]]);
        if (d.c) {
          const n = shownCams().map(c => c.name);
          await save([
            [
              'cameras',
              'show',
              (n.includes(d.c) ? n.filter(x => x != d.c) : [...n, d.c]).join(', '),
            ],
          ]);
        }
        if (d.guide) return guide();
        if (d.mk) await save([]);
        if (d.sw) {
          const x = prefs.switches.find(s => s.name == d.sw),
            n = `switch ${x.name}`;
          await save(
            x.found
              ? [
                  [n, 'on', x.on],
                  [n, 'off', x.off],
                  [n, 'state', x.state],
                ]
              : [[n, 'show', x.show ? 'no' : 'yes']]
          );
        }
        if (d.bg) {
          bgBad = '';
          await save([['background', 'image', d.bg]]);
        }
        if (d.accent) {
          const a = ['grey', 'red', 'blue'];
          await save([['dashboard', 'accent', a[(a.indexOf(prefs.accent) + 1) % 3]]]);
        }
        if (d.under)
          await save([
            ['background', 'behind_cards', (UNDER.find(x => x[0] > prefs.under) || UNDER[0])[0]],
          ]);
        if (d.rest) await save([['background', 'when_asleep', prefs.rest ? 'no' : 'yes']]);
        if (d.clock) await save([['background', 'clock', prefs.clock ? 'no' : 'yes']]);
        if (d.w) sub = d.w;
        if (d.to && (await save([['when', sub, d.to]]))) {
          if (sub == context) {
            applied = null;
            arranged = 0;
          }
          sub = null;
        }
        if (d.auto && (await save([['dashboard', 'auto_layout', prefs.auto ? 'no' : 'yes']]))) {
          applied = null;
          arranged = 0;
        }
        if (d.swap)
          await save([['dashboard', 'layout_during_toolchange', prefs.swap ? 'no' : 'yes']]);
        if (d.lx) {
          const l = prefs.layouts[d.lx].map(x => (x[0] == d.lk ? [x[0], x[1], !x[2]] : x));
          if (
            (await save([[`layout ${d.lx}`, 'cards', layLine(l)]])) &&
            layName == d.lx &&
            !changed
          )
            apply(d.lx);
        }
        if (popOn) r();
      }
    );
    const s = $('#pop .scroll');
    s._t = tab + sub;
    s.scrollTop = y;
  };
  r();
}

// ---------- touch
document.addEventListener('click', ev => {
  if (swiped) {
    swiped = false;
    return;
  }
  if (ev.target.id == 'shade') return popOn == 'guide' ? 0 : shut();
  if (!ev.target.closest('#estop')) {
    wake = Date.now() + prefs.awake * 1000;
    if (rest) {
      const k = (ev.target.closest('[data-tog]') || { dataset: {} }).dataset.tog;
      if (k == 'spools' && prefs.spFull && !spBack) {
        spTakeOver();
        return paint();
      }
      if (k && !open.includes(k)) {
        open.push(k);
        touched();
      }
      if (k || !ev.target.closest('#rail')) return paint();
    }
  }
  const b = ev.target.closest('#scr button');
  if (!b || b.disabled || b.closest('#pop')) return;
  if (b.id == 'estop') return; // handled by the press itself, below
  if (popOn) return;
  const d = b.dataset;
  if (d.sp) return spoolsTap(d);
  if (d.fold) {
    folded = folded ? '' : $('#alert')._msg;
    return paint();
  }
  if (d.ask) return ask(d.ask, 'Restart', () => call(d.call, {}, d.l));
  if (d.call) return call(d.call, {}, d.l);
  if (d.cancel)
    return ask('Cancel this print?', 'Cancel print', () =>
      call('printer.print.cancel', {}, 'Cancelling')
    );
  if (d.g) return send(d.g, d.kind, d.l);
  if (d.runout) return runoutPop(d.runout);
  if (d.con != null) return conOpen(d.con);
  if (d.setup) return setup();
  if (d.save) return saveLayout();
  if (d.page) return slideTo(+d.page, 1);
  if (d.auto) {
    auto = true;
    applied = null;
    arranged = 0;
    say('Auto: the layout follows the printer');
    if (spBack) {
      spBack.auto = true;
      return spGiveBack();
    }
    return tick();
  }
  if (d.preset) {
    auto = false;
    return apply(d.preset);
  }
  if (d.files) return allFiles();
  if (d.file) return fileAsk(d.file);
  if (d.pad) return heater(sensor(d.pad));
  if (d.params) return params(d.params);
  if (d.mac) return runMacro(d.mac);
  if (d.tog && prefs.spFull && (spBack || (d.tog == 'spools' && !open.includes('spools')))) {
    const k = d.tog;
    if (!spBack) spTakeOver();
    else {
      spGiveBack();
      if (k == 'spools') return;
      if (open.includes(k)) {
        paint();
        return card(k).scrollIntoView({ inline: 'nearest', block: 'nearest' });
      }
      open.push(k);
    }
    return paint();
  } // Spools alone, full screen: closing it, or tapping another card, brings back what was there
  if (d.tog && full && open.includes(d.tog)) {
    full = d.tog == full ? null : d.tog;
    arranged = Date.now();
    return paint();
  } // while expanded, the side icons never close a card
  if (d.tog) {
    full = null;
    if (open.includes(d.tog)) {
      open = open.filter(k => k != d.tog);
      expanded.delete(d.tog);
    } else open.push(d.tog);
    touched();
  }
  if (d.add) {
    full = null;
    if (!open.includes(d.add)) {
      open.splice(1, 0, d.add);
      touched();
    }
  }
  if (d.full) {
    const k = d.full;
    if (full) {
      full = null;
      expanded.delete(k);
    } else if (expanded.has(k)) full = k;
    else {
      expanded.add(k);
      touched();
    }
    arranged = Date.now();
  }
  if (d.skip) {
    const n = objName(d.skip);
    return ask(`Skip ${n}? The rest of the print goes on without it.`, 'Skip it', () =>
      send(`EXCLUDE_OBJECT NAME=${d.skip}`, '', `Skipping ${n}`)
    );
  }
  if (d.bed) {
    const r = b.getBoundingClientRect(),
      [x0, x1, y0, y1] = bedBox(),
      c = (v, a, z) => Math.round(Math.min(z, Math.max(a, v)));
    spot = [
      c(x0 + ((ev.clientX - r.left) / r.width) * (x1 - x0), x0, x1),
      c(y1 - ((ev.clientY - r.top) / r.height) * (y1 - y0), y0, y1),
    ];
  }
  if (d.spot) {
    const [x0, x1, y0, y1] = bedBox();
    spot = [Math.round((x0 + x1) / 2), Math.round((y0 + y1) / 2)];
  }
  if (d.next) {
    const a = shownCams();
    cam = a[(a.indexOf(camNow()) + 1) % a.length].name;
  }
  if (d.grp) grp = d.grp;
  if (d.step) step = d.step;
  if (d.zstep) zstep = d.zstep;
  if (d.lane) pick = d.lane;
  paint();
  if (d.tog && open.includes(d.tog))
    card(d.tog).scrollIntoView({ inline: 'end', block: 'nearest' });
  if (d.full && !full) card(d.full).scrollIntoView({ inline: 'nearest', block: 'nearest' }); // an expanded card shows whole, with its button where the finger is
});
// STOP fires while the finger is still down, as soon as it has been held long enough. Letting go early does nothing.
let hold = null;
const letGo = () => {
  if (!hold) return;
  clearTimeout(hold.t);
  hold.b.classList.remove('held');
  const early = !hold.sent;
  hold = null;
  if (early) say('Hold STOP to stop the printer');
  draw();
};
$('#rail').addEventListener('pointerdown', e => {
  const b = e.target.closest('#estop');
  if (!b || hold) return;
  const f = () => {
    hold.sent = 1;
    printer.rpc('printer.emergency_stop').then(() => {
      if (popOn) shut();
      say('Emergency stop sent', 1);
    }, fail);
  };
  hold = { b };
  b.style.setProperty('--hold', prefs.stopHold + 's');
  b.classList.add('held');
  if (prefs.stopHold) hold.t = setTimeout(f, prefs.stopHold * 1000);
  else f();
});
for (const n of ['pointerup', 'pointercancel', 'blur']) addEventListener(n, letGo);
$('#rail').addEventListener('pointerleave', letGo);

// ---------- scroll hints: a fade where a list goes on, an arrow where more cards are off the side
function hints() {
  for (const e of document.querySelectorAll('.mac,.scroll')) {
    const m = e.scrollHeight - e.clientHeight;
    e.classList.toggle('dn', m - e.scrollTop > 4);
    e.classList.toggle('up', m > 4 && e.scrollTop > 4);
  }
  const m = deck.scrollWidth - deck.clientWidth;
  $('#more-r').hidden = m - deck.scrollLeft <= 4;
  $('#more-l').hidden = !(m > 4 && deck.scrollLeft > 4);
}
document.addEventListener('scroll', hints, true);
new MutationObserver(hints).observe($('#scr'), { childList: true, subtree: true });

// A card is picked up by its title and follows the finger. The others slide out of the way.
const leftOf = e => e.offsetLeft - deck.scrollLeft + $('#scr').getBoundingClientRect().left; // where it belongs, also while it is being moved
const slide = (e, from) =>
  from &&
  e.animate([{ transform: from }, { transform: 'none' }], { duration: 170, easing: 'ease-out' });
function dragTo(x) {
  const e = card(gesture.k);
  if (!gesture.on && Math.abs(x - gesture.x) < 8) return;
  gesture.on = 1;
  const l = cardsNow(),
    i = l.indexOf(gesture.k),
    L = x - gesture.g,
    R = L + e.offsetWidth,
    c = k => k && leftOf(card(k)) + card(k).offsetWidth / 2,
    t = l[i + 1] && R > c(l[i + 1]) ? l[i + 1] : l[i - 1] && L < c(l[i - 1]) ? l[i - 1] : null;
  if (t) {
    const was = l.map(k => [k, card(k).offsetLeft]),
      a = open.indexOf(gesture.k),
      b = open.indexOf(t);
    open.splice(a, 1);
    open.splice(b, 0, gesture.k);
    touched();
    paint();
    for (const [k, o] of was)
      if (k != gesture.k && card(k).offsetLeft != o)
        slide(card(k), `translateX(${o - card(k).offsetLeft}px)`);
  }
  e.style.transform = `translateX(${x - gesture.g - leftOf(e)}px) scale(1.03)`;
}
function drop() {
  const e = card(gesture.k),
    from = e.style.transform;
  e.classList.remove('drag');
  e.style.transform = '';
  slide(e, from);
}
deck.addEventListener('pointerdown', e => {
  swiped = false;
  pointers.set(e.pointerId, e.clientX);
  if (gesture && gesture.t == 'drag') return;
  // the gap right of a card also counts as its edge
  const near =
      e.target == deck &&
      !full &&
      cardsNow()
        .map(card)
        .find(c => {
          const r = c.getBoundingClientRect();
          return e.clientX >= r.right && e.clientX < r.right + 8;
        }),
    c = near || e.target.closest('.card');
  if (!c) return;
  const k = c.dataset.k;
  if (full) {
    gesture = null;
    return;
  }
  if (pointers.size == 2) {
    const [a, b] = [...pointers.values()];
    gesture = { t: 'pinch', k, d0: Math.abs(a - b) || 1, w0: c.offsetWidth };
    return;
  }
  if (near || e.target.closest('.grip'))
    gesture = { t: 'size', k, x: e.clientX, w0: c.offsetWidth };
  else if (e.target.closest('.hd') && !e.target.closest('button')) {
    gesture = { t: 'drag', k, x: e.clientX, g: e.clientX - c.getBoundingClientRect().left };
    c.classList.add('drag');
  } else if (!e.target.closest('canvas'))
    gesture = { t: 'swipe', x: e.clientX, s0: deck.scrollLeft };
});
// The left side turns pages with the finger too. The pages above and below are always there, just out of sight, so they slide in with it.
// A touch that starts on STOP is only ever STOP.
let sliding = null;
const strip = () => $('#rail .strip'),
  pageStep = () => $('#rail .pgs').offsetHeight + 4;
function settle() {
  if (!sliding) return;
  const { a, to } = sliding;
  sliding = null;
  a.cancel();
  strip().style.transform = '';
  page = to;
  rail();
  paint();
}
// Let the strip run on to the page, at about the speed the finger had.
function slideTo(turn, v = 0) {
  const to = Math.max(0, Math.min(lastPage, page + turn));
  turn = to - page;
  const s = strip(),
    from = parseFloat((s.style.transform.match(/-?[\d.]+/) || [0])[0]),
    end = -turn * pageStep(),
    ms = Math.max(140, Math.min(300, Math.abs(end - from) / Math.max(Math.abs(v), 0.6)));
  const a = s.animate(
    [{ transform: `translateY(${from}px)` }, { transform: `translateY(${end}px)` }],
    { duration: ms, easing: 'cubic-bezier(.2,.7,.3,1)', fill: 'forwards' }
  );
  sliding = { a, to };
  a.onfinish = () => sliding && sliding.a == a && settle();
}
$('#rail').addEventListener('pointerdown', e => {
  if (e.target.closest('#estop') || pointers.size || popOn) return;
  settle();
  swiped = false;
  pointers.set(e.pointerId, e.clientX);
  gesture = { t: 'rail', y: e.clientY, p: [[performance.now(), e.clientY]] };
});
function railTo(y) {
  gesture.p = [...gesture.p.slice(-4), [performance.now(), y]];
  let d = y - gesture.y;
  if (!gesture.on) {
    if (Math.abs(d) < 10) return;
    gesture.on = 1;
    gesture.y += Math.sign(d) * 10;
    d = y - gesture.y;
    swiped = true;
  }
  if (d < 0 ? page >= lastPage : page <= 0) d *= 0.2; // nothing further that way: it hardly gives
  gesture.d = d;
  strip().style.transform = `translateY(${Math.max(-pageStep(), Math.min(pageStep(), d))}px)`;
}
function railDrop() {
  if (!gesture.on) return;
  const a = gesture.p[0],
    b = gesture.p.at(-1),
    v = performance.now() - b[0] > 80 ? 0 : (b[1] - a[1]) / Math.max(8, b[0] - a[0]),
    d = gesture.d || 0;
  wake = Date.now() + prefs.awake * 1000;
  slideTo(
    Math.abs(d) > pageStep() * 0.25 || (Math.abs(v) > 0.2 && Math.abs(d) > 12 && v * d > 0)
      ? -Math.sign(d)
      : 0,
    v
  );
}
addEventListener('pointermove', e => {
  if (!pointers.has(e.pointerId)) return;
  pointers.set(e.pointerId, e.clientX);
  if (!gesture) return;
  if (gesture.t == 'rail') return railTo(e.clientY);
  const freeze = () => {
    if (!gesture.fz) {
      gesture.fz = 1;
      open.forEach(k => (cardWidths[k] = card(k).offsetWidth));
    }
    touched();
  };
  if (
    gesture.t == 'swipe' &&
    deck.scrollWidth > deck.clientWidth &&
    (swiped || Math.abs(e.clientX - gesture.x) > 12)
  ) {
    swiped = true;
    deck.scrollLeft = gesture.s0 - (e.clientX - gesture.x);
  }
  if (gesture.t == 'size') {
    freeze();
    cardWidths[gesture.k] = Math.max(least(gesture.k), gesture.w0 + (e.clientX - gesture.x) * 1.4);
    draw();
  }
  if (gesture.t == 'pinch' && pointers.size == 2) {
    freeze();
    swiped = true;
    const [a, b] = [...pointers.values()];
    cardWidths[gesture.k] = Math.max(
      CARD_SIZES[gesture.k][2],
      (gesture.w0 * Math.abs(a - b)) / gesture.d0
    );
    draw();
  }
  if (gesture.t == 'drag') dragTo(e.clientX);
});
const pointerUp = e => {
  if (!pointers.delete(e.pointerId) || pointers.size) return;
  if (gesture && gesture.t == 'drag') drop();
  if (gesture && gesture.t == 'rail') railDrop();
  gesture = null;
  setTimeout(() => {
    swiped = false;
    draw();
  }, 50);
};
addEventListener('pointerup', pointerUp);
addEventListener('pointercancel', pointerUp);
// Flicked lists and cards glide on after the finger lifts. Chromium does that for lists by itself (it cancels the touch once it
// scrolls, so no pointerup comes), the WebKit screen browser doesn't.
let fling = null,
  glideFrame = 0;
addEventListener(
  'pointerdown',
  e => {
    cancelAnimationFrame(glideFrame);
    fling = null;
    const l = e.target.closest && e.target.closest('.scroll,.mac,.sens');
    fling = { id: e.pointerId, l, top: l && l.scrollTop, left: deck.scrollLeft, p: [] };
  },
  true
);
addEventListener(
  'pointermove',
  e => {
    if (fling && fling.id == e.pointerId)
      fling.p = [...fling.p.slice(-5), [performance.now(), e.clientX, e.clientY]];
  },
  true
);
addEventListener(
  'pointerup',
  e => {
    const f = fling;
    fling = null;
    if (!f || f.id != e.pointerId || f.p.length < 2) return;
    const a = f.p[0],
      b = f.p.at(-1),
      dt = b[0] - a[0];
    if (dt < 8 || performance.now() - b[0] > 80) return;
    const list = f.l && f.l.scrollTop != f.top,
      el = list ? f.l : deck,
      k = list ? 'scrollTop' : 'scrollLeft';
    if (
      !list &&
      ((e.target.closest && e.target.closest('#rail')) || deck.scrollLeft == f.left || !swiped)
    )
      return;
    let v = Math.max(-4, Math.min(4, (list ? a[2] - b[2] : a[1] - b[1]) / dt)),
      y = el[k],
      t0 = performance.now();
    if (Math.abs(v) < 0.15) return;
    const go = () => {
      const t = performance.now(),
        d = Math.min(50, t - t0);
      t0 = t;
      y += v * d;
      v *= Math.exp(-d / 325);
      el[k] = y;
      if (Math.abs(v) > 0.02 && Math.abs(el[k] - y) < 2) glideFrame = requestAnimationFrame(go);
    };
    glideFrame = requestAnimationFrame(go);
  },
  true
);
addEventListener('contextmenu', e => e.preventDefault());
addEventListener('resize', draw);

// ---------- printer connection
const thumb = (m, f) => {
  const t = (m.thumbnails || []).reduce((a, b) => (!a || b.width > a.width ? b : a), null);
  return t
    ? printer.thumb((f.includes('/') ? f.slice(0, f.lastIndexOf('/') + 1) : '') + t.relative_path)
    : null;
};
const merge = s => {
  for (const k in s) klipperStatus[k] = { ...klipperStatus[k], ...s[k] };
};
let metaFile = null;
async function getMeta() {
  const f = (klipperStatus.print_stats || {}).filename;
  if (!f || f == metaFile) return;
  metaFile = f;
  meta = null;
  try {
    const m = await printer.rpc('server.files.metadata', { filename: f });
    if (metaFile == f) meta = { ...m, thumb: thumb(m, f) };
  } catch {
    metaFile = null;
  }
}
async function getFiles() {
  try {
    const today = new Date().setHours(0, 0, 0, 0);
    files = (await printer.rpc('server.files.list', { root: 'gcodes' }))
      .sort((a, b) => b.modified - a.modified)
      .map(f => {
        const t = f.modified * 1000;
        return {
          path: f.path,
          when:
            t >= today
              ? 'today'
              : t >= today - 864e5
                ? 'yesterday'
                : new Date(t).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }),
        };
      });
    draw();
  } catch (e) {
    fail(e);
  }
}
function paramList(g) {
  const o = {};
  for (const m of g.matchAll(/params\.(\w+)(?:\s*\|\s*default\(\s*([^),]*))?/gi)) {
    const k = m[1].toUpperCase(),
      d = (m[2] || '').trim().replace(/^(['"])(.*)\1$/, '$2');
    if (!o[k]) o[k] = /^(-?[\d.]+|[A-Za-z]\w*)$/.test(d) && !/^['"]?[a-z_]+$/.test(d) ? d : '';
  }
  return Object.entries(o).map(([name, def]) => ({ name, def }));
}
async function ready() {
  try {
    objects = (await printer.rpc('printer.objects.list')).objects;
    settings = (
      await printer.rpc('printer.objects.query', { objects: { configfile: ['settings'] } })
    ).status.configfile.settings;
    macroDef = {};
    allMacros = Detect.macros(objects, settings);
    try {
      gHelp = await printer.rpc('printer.gcode.help');
    } catch {
      gHelp = {};
    }
    try {
      const g = (await printer.rpc('server.gcode_store', { count: 150 })).gcode_store;
      conLog = [];
      conRecent = [];
      for (const x of g) conAdd(x.message, x.type == 'command' ? 's' : 'r', 1);
    } catch {
      // no command history from Moonraker: the console starts empty
    }
    for (const k in settings) {
      if (k.startsWith('gcode_macro '))
        macroDef[k.slice(12).toLowerCase()] = paramList(settings[k].gcode || '');
      if (settings[k].max_temp && settings[k].heater_pin) heatMax[k] = settings[k].max_temp;
    }
    // No settings file yet: start from what this printer has.
    if (!onPrinter) {
      parseConf(Detect.conf({ objects, settings, cams }));
      applied = null;
      layName = '';
      useConf();
    } else discover();
    const want = [
        'webhooks',
        'idle_timeout',
        'print_stats',
        'virtual_sdcard',
        'gcode_move',
        'toolhead',
        'AFC',
        partFan(),
        ...objects.filter(o => /^(extruder\d*|heater_bed)$/.test(o)),
        prefs.afc.full,
        prefs.afc.empty,
        ...prefs.sensors.map(s => srcObj(s.source)),
        ...prefs.switches.map(x => srcObj(x.state || '')),
        ...objects.filter(o =>
          /^AFC_(stepper|lane|hub|buffer|extruder) |^filament_switch_sensor .*_(expanded|compressed)$/.test(
            o
          )
        ),
      ],
      o = {};
    for (const k of want) if (objects.includes(k)) o[k] = null;
    if (objects.includes('motion_report'))
      o.motion_report = ['live_extruder_velocity', 'live_velocity'];
    if (objects.includes('exclude_object')) o.exclude_object = null;
    klipperStatus = {};
    merge((await printer.rpc('printer.objects.subscribe', { objects: o })).status);
    klippy = (klipperStatus.webhooks || {}).state || 'ready';
    klippyMsg = (klipperStatus.webhooks || {}).state_message || '';
    await getMeta();
    const t = await printer.rpc('server.temperature_store'),
      now = Date.now();
    for (const s of prefs.sensors) {
      const v = (t[s.source] || {}).temperatures;
      if (v)
        hist[s.source] = v
          .map((x, i) => [now - (v.length - i) * 1000, x])
          .filter(q => q[1] != null);
    }
    tick();
    spKlipperReady(starting);
  } catch (e) {
    fail(e);
  }
  tick();
}
let retryTimer,
  starting = false; // the screen is connecting: Klipper was ready before it, not just now
async function info() {
  clearTimeout(retryTimer);
  try {
    const i = await printer.rpc('server.info');
    klippy = i.klippy_state;
    if (klippy == 'ready') return await ready();
    try {
      klippyMsg = (await printer.rpc('printer.info')).state_message;
    } catch {
      klippyMsg = 'Klipper is not running';
    }
  } catch (e) {
    fail(e);
  }
  draw();
  retryTimer = setTimeout(() => live && klippy != 'ready' && info(), 3000);
}
// This dashboard's version, as Mainsail's update list has it. Only there when it was installed with git.
let dashVersion = null;
async function start() {
  live = true;
  SP.heard = false; // what AFC said while the connection was down is in the history
  await loadConf();
  try {
    dashVersion =
      (await printer.rpc('machine.update.status')).version_info['ultrawide-dash'] || null;
  } catch {
    // Moonraker's update manager is switched off
  }
  try {
    cams = (await printer.rpc('server.webcams.list')).webcams.filter(c => c.enabled !== false);
  } catch {
    // no webcams set up in Moonraker
  }
  try {
    const v = (
      await printer.rpc('server.database.get_item', { namespace: 'mainsail', key: 'macros' })
    ).value;
    groups = Object.values(v.macrogroups || {}).map(g => ({
      ...g,
      macros: [...g.macros].sort((a, b) => a.pos - b.pos),
    }));
  } catch {
    // Mainsail isn't installed or has no macro groups: macros stay in one list
  }
  try {
    spoolman = (await printer.rpc('server.spoolman.status')).spoolman_connected;
  } catch {
    spoolman = null;
  } // null = not set up
  spReader();
  spActiveRead();
  starting = true;
  await info();
  starting = false;
  getFiles();
  getPics();
}
printer
  .on('open', start)
  .on('close', () => {
    if (live) {
      lostAt = Date.now();
      lostBusy = printing() || paused();
      camRun++;
    }
    live = false;
    draw();
  })
  .on('notify_service_state_changed', s => {
    if (Object.values(s.crowsnest || {}).includes('active')) setTimeout(camAgain, 3000);
  })
  .on('notify_status_update', s => {
    merge(s);
    tripSee();
    heightIn();
    if (s.motion_report) flowIn(s.motion_report.live_extruder_velocity || 0);
    flowGo();
    if (Object.keys(s).join() != 'motion_report') soon();
    if (s.webhooks) {
      klippy = klipperStatus.webhooks.state;
      klippyMsg = klipperStatus.webhooks.state_message;
    }
    if (s.print_stats && s.print_stats.filename != null) getMeta();
  })
  .on('notify_gcode_response', r => {
    conAdd(r, 'r');
    spAfcSays(r);
  })
  .on('notify_proc_stat_update', easeIn)
  .on('notify_cpu_throttled', s => {
    EASE.hot = (s || {}).bits & 15 ? 1 : 0;
  })
  .on('notify_spoolman_status_changed', s => {
    spoolman = s.spoolman_connected;
    draw();
  })
  .on('notify_active_spool_set', spActiveSet)
  .on('notify_agent_event', spEvent)
  .on('notify_klippy_ready', info)
  .on('notify_klippy_shutdown', () => {
    klippy = 'shutdown';
    info();
  })
  .on('notify_klippy_disconnected', () => {
    klippy = 'disconnected';
    klippyMsg = 'Klipper is not running';
    info();
  })
  .on('notify_filelist_changed', c => {
    const i = c.item || {};
    if (i.root == 'gcodes') getFiles();
    if (i.root == 'config') {
      if (i.path == FILE) confChanged();
      else
        getPics().then(() => {
          if (i.path == prefs.bg) {
            bgBad = '';
            $('#bg')._u = null;
            draw();
          }
        });
    }
  });
if (urlParams.has('kiosk')) document.body.classList.add('kiosk');
build();
useConf();
draw();
printer.connect();
setInterval(tick, 1000);
