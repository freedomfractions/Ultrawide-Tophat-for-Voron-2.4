// The Spools card: Spoolman's spools, and the NFC reader in the tophat (nfc/service, a Moonraker agent called tophat-nfc).
// Hold a spool's tag to the reader and the card opens that spool; with AFC it becomes the next spool loaded.
// Everything goes through Moonraker: server.spoolman.proxy for Spoolman, server.extensions.* for the reader.
const AGENT = 'tophat-nfc';
// Starting values for a new filament. Spoolman needs a density; the temperatures can be changed in Spoolman.
const MATERIALS = {
  PLA: [215, 60, 1.24],
  PETG: [245, 80, 1.27],
  ABS: [260, 105, 1.04],
  ASA: [260, 105, 1.07],
  TPU: [230, 50, 1.21],
  PC: [280, 110, 1.2],
  PA: [275, 90, 1.14],
};
const SP = {
  spools: [],
  filaments: [],
  vendors: [],
  locations: [],
  got: 0, // when Spoolman was last read
  getting: null,
  err: '',
  agent: false, // the reader service runs
  reader: null, // its "reader" state
  tag: null, // the tag the card is about (a "tag" event of the reader)
  view: 'home',
  sel: null,
  queued: null, // the spool AFC's next load gets, from its replies to SET_NEXT_SPOOL_ID (spAfcSays)
  was: null, // what that replaced, so Undo can put it back
  active: null, // a single-spool printer: Moonraker's active spool (spActiveSet)
  wasActive: null, // the one before it, for Undo
  heard: false, // AFC has answered a SET_NEXT_SPOOL_ID since the screen started
  wiz: null,
  col: null, // "Change color": the filament and what was picked (colors.js)
  recolor: new Map(), // filaments with a new color that AFC's lanes don't show yet -> that color
  where: 'all',
  mat: '',
  linking: false,
  lane: null, // the lane whose spool is being picked (the lanes on the first page)
  note: null,
};

// ---------- Spoolman, through Moonraker
async function sm(method, path, body, query) {
  const p = { request_method: method, path: '/v1' + path, use_v2_response: true };
  if (body) p.body = body;
  if (query) p.query = query;
  const r = await printer.rpc('server.spoolman.proxy', p);
  if (r && r.error) {
    const e = new Error(r.error.message || 'Spoolman said no');
    e.status = r.error.status_code;
    throw e;
  }
  return r ? r.response : null;
}
async function spGet(force) {
  if (SP.getting) return SP.getting;
  if (!force && Date.now() - SP.got < 60000) return;
  SP.getting = (async () => {
    try {
      const [s, f, v, l] = await Promise.all([
        sm('GET', '/spool', null, 'allow_archived=true'),
        sm('GET', '/filament'),
        sm('GET', '/vendor'),
        sm('GET', '/location').catch(() => []),
      ]);
      Object.assign(SP, {
        spools: s || [],
        filaments: f || [],
        vendors: v || [],
        locations: l || [],
      });
      SP.err = '';
      SP.got = Date.now();
    } catch (e) {
      SP.err = e.message;
      SP.got = Date.now() - 45000; // again in 15 s, not on every redraw
    } finally {
      SP.getting = null;
      draw();
    }
  })();
  return SP.getting;
}
async function spReader() {
  try {
    const a = (await printer.rpc('server.extensions.list')).agents || [];
    SP.agent = a.some(x => x.name == AGENT);
    if (!SP.agent) return (SP.reader = null);
    const r = await printer.rpc('server.extensions.request', { agent: AGENT, method: 'status' });
    SP.reader = r.reader;
  } catch {
    SP.agent = false; // Moonraker older than v0.9, or the request failed: no reader
    SP.reader = null;
  }
  draw();
}
function spEvent(m) {
  if (!m || m.agent != AGENT) return;
  const d = m.data || {};
  if (m.event == 'reader') {
    SP.agent = true;
    SP.reader = d;
  } else if (m.event == 'disconnected') {
    SP.agent = false; // Moonraker's own event: the service stopped
    SP.reader = null;
  } else if (m.event == 'tag') {
    if (popOn && popOn != 'spools')
      say('Close this first, then hold the spool to the reader again', 1);
    else {
      spBringUp();
      spTag(d);
    }
  } else if (m.event == 'several') {
    if (d.count > 1) say('Two tags on the reader. Hold one spool at a time.');
  } else if (m.event == 'reader_error') say('Reader: ' + (d.detail || d.error), 1);
  draw();
}

// ---------- helpers
const spById = id => SP.spools.find(s => s.id == id);
const spFil = s => (s && s.filament) || {};
const spVen = f => (f && f.vendor) || {};
const spName = s => {
  const f = spFil(s),
    v = spVen(f).name || '';
  const n = (f.name || f.material || 'Spool').replace(/\s*\(1\.75\s*mm\)/i, '');
  return v && !n.toLowerCase().startsWith(v.toLowerCase()) ? `${v} ${n}` : n;
};
// Without the maker, for a narrow place: the color is what tells two spools apart.
const spShort = s => {
  const v = spVen(spFil(s)).name || '',
    n = spName(s);
  return v && n.toLowerCase().startsWith(v.toLowerCase() + ' ') ? n.slice(v.length + 1) : n;
};
const spHex = s => {
  const h = hex6(spFil(s).color_hex || (spFil(s).multi_color_hexes || '').split(',')[0]);
  return h ? '#' + h : '#7d8a93';
};
const spLeft = s => Math.max(0, Math.round(s.remaining_weight ?? 0));
const spGram = s => (s.remaining_weight == null ? 'unknown amount' : spLeft(s) + ' g');
const spFull = s => s.initial_weight || spFil(s).weight || 1000;
const spEmpty = s =>
  s.spool_weight ?? spFil(s).spool_weight ?? spVen(spFil(s)).empty_spool_weight ?? null;
const spLaneOf = id => lanes().find(l => l.spool_id == id);
const spAfc = () => objects.includes('AFC');
// Another filament changer (Happy Hare) keeps its own spool per gate: the card leaves the active spool alone there.
const spOther = () => !spAfc() && objects.some(o => o == 'mmu' || o == 'ercf');
// One spool on the printer: Moonraker's active spool is what the filament gets counted on.
const spOne = () => !spAfc() && !spOther();
const spTagShort = u => (u && u.length > 8 ? u.slice(0, 4) + '…' + u.slice(-4) : u || '');
const spHas = uid => x => (x.tags || []).some(t => t.uid.toUpperCase() == uid.toUpperCase());
const spHolder = uid => SP.spools.find(spHas(uid));
const spFilHolder = uid => SP.filaments.find(spHas(uid)); // Spoolman can have a tag on a filament instead
const spLastUse = s => {
  if (!s.last_used) return 'never used';
  const d = new Date(s.last_used),
    days = Math.floor((Date.now() - d) / 864e5);
  return (
    'last used ' +
    (days < 1
      ? 'today'
      : days < 2
        ? 'yesterday'
        : d.toLocaleDateString('en', { month: 'short', day: 'numeric' }))
  );
};
function spArt(s, cls = '') {
  const c = spHex(s),
    l = spLeft(s),
    pc = Math.min(100, Math.max(l > 0 ? 4 : 0, (l / spFull(s)) * 100));
  return (
    `<div class="spool sp-art ${dark(c) ? 'dk' : ''} ${l > 0 ? '' : 'none'} ${cls}" style="--c:${c}">` +
    `${l > 0 ? `<i style="height:${pc}%"></i>` : ''}</div>`
  );
}
const spBtn = (act, label, o = {}) =>
  `<button data-sp="${act}" ${o.v != null ? `data-v="${esc(o.v)}"` : ''} class="${o.cls || ''}" ${o.off ? 'disabled' : ''}>${label}</button>`;
const spBig = () => expanded.has('spools') || full == 'spools';
function spGrow() {
  if (!expanded.has('spools')) {
    expanded.add('spools');
    touched();
  }
}
// On every redraw, also while the card is closed.
function spWatch() {
  // AFC took the queued spool: say where it went.
  const l = SP.queued && spLaneOf(SP.queued);
  if (l) {
    spNote(`${laneName(l)} is set to #${SP.queued}`);
    SP.queued = SP.was = null;
    spForgot();
  }
  spRecolor();
  // Nobody touched the screen for a while: the next tag is not about this lane, or this tag, any more.
  if (!open.includes('spools') || ((SP.lane || SP.linking) && Date.now() > wake + 60000))
    spClosed();
}
// AFC has nothing queued from here on. The console history doesn't show that, so spQueueRead needs the time.
const SP_FORGOT = 'ultrawide-dash.spool-next';
function spForgot() {
  try {
    localStorage.setItem(SP_FORGOT, Date.now() / 1000);
  } catch {
    // storage switched off: an old queue may show after a restart of the screen
  }
}
// The card was closed: a lane or tag being picked, or a half-made spool, doesn't wait for a later tag.
function spClosed() {
  if (SP.view == 'home' && !SP.lane && !SP.linking) return;
  SP.wiz = SP.tag = SP.col = null;
  SP.linking = false;
  spGo('home');
}
function spGo(view) {
  SP.view = view;
  SP.lane = null;
  if (['browse', 'define', 'color'].includes(view)) spGrow();
}
function spNote(text, undo) {
  SP.note = { text, undo, until: Date.now() + 6000 };
  setTimeout(draw, 6100);
}

// ---------- a tag held to the reader
function spTag(t) {
  if (popOn == 'spools') return; // a question is open: leave it be
  const w = SP.wiz;
  if (SP.view == 'define' && w && w.step == 3) {
    const h = spHolder(t.uid);
    if (h)
      return spAsk(
        `That tag is #${h.id}'s`,
        `It's linked to ${spName(h)}. Use a new tag, or move this one to the new spool.`,
        [
          ['Use another tag', () => 0],
          [
            'Move it here',
            () => {
              Object.assign(w, { uid: t.uid, fmt: spFmt(t), move: h.id, step: 4 });
            },
            'warn',
          ],
        ]
      );
    Object.assign(w, { uid: t.uid, fmt: spFmt(t), step: 4 });
    return;
  }
  if (SP.view == 'define' || SP.linking) return; // busy with something else
  const s = t.spoolman || {},
    known = (!t.spoolman || s.error) && spHolder(t.uid), // not looked up: go by the card's own list
    id = known ? known.id : s.matched_spool_id;
  if (s.spool) {
    const i = SP.spools.findIndex(x => x.id == s.spool.id);
    i < 0 ? SP.spools.push(s.spool) : (SP.spools[i] = s.spool);
  }
  if (SP.lane && id && !(spById(id) || s.spool || {}).archived) return spPickedFor(SP.lane, id);
  SP.tag = t;
  if (id) {
    const sp = spById(id) || s.spool;
    SP.sel = id;
    spGo('spool');
    if (sp && sp.archived)
      return spAsk(
        `#${id} is marked empty`,
        `${spName(sp)} is archived. Use its tag on a new spool?`,
        [
          ['Show spool', () => 0],
          ['Use on new spool', () => spGo('newtag'), 'go'],
        ]
      );
    return spTapUse(id);
  }
  spGo('newtag');
  if (!SP.got) spGet();
}
// A tap sets the spool at once when nothing is set. It never replaces one without asking:
// the spool queued for AFC's next lane, or the one a single-spool printer is using.
function spTapUse(id) {
  const s = spById(id),
    name = s ? spName(s) : `spool #${id}`;
  if (spAfc()) {
    if (spLaneOf(id) || SP.queued == id) return;
    if (!SP.queued) return spQueue(id, true);
    const q = spById(SP.queued);
    return spAsk(
      `#${SP.queued} is already queued`,
      `${q ? spName(q) : 'Spool #' + SP.queued} is set for the next load. Replace it with ${name}?`,
      [
        [`Keep #${SP.queued}`, () => 0],
        [`Load #${id} next`, () => spQueue(id, true), 'go'],
      ]
    );
  }
  if (!spOne() || SP.active == id) return;
  if (!SP.active || printing() || paused()) return spUseNow(id, true); // mid-print it asks its own question
  const a = spById(SP.active);
  spAsk(
    `The printer is using #${SP.active}`,
    `${a ? `${spName(a)}, ${spGram(a)} left` : 'Spool #' + SP.active}. Switch to ${name}?`,
    [
      [`Keep #${SP.active}`, () => 0],
      [`Use #${id}`, () => spUseNow(id, true), 'go'],
    ]
  );
}
const spFmt = t => (t.tech == 'nfc-v' ? null : 'ntag');
// Only its serial number came through. The reader keeps trying while the tag stays, and sends it again once it could read it.
const spUnread = t => t.ndef_status == 'read_failed';

// ---------- what the card does
async function spQueue(id, quiet) {
  const prev = SP.queued;
  SP.queued = id;
  draw();
  try {
    await printer.rpc('printer.gcode.script', { script: `SET_NEXT_SPOOL_ID SPOOL_ID=${id}` });
    if (!quiet) spNote(`#${id} is set for the next load`);
  } catch (e) {
    SP.queued = prev;
    fail(e);
    draw();
  }
}
// AFC answers every SET_NEXT_SPOOL_ID, from this screen or anywhere else (a phone scan, a macro):
// "Spool ID set for next load: '10'" or "Spool ID '2' being overwritten for next load: '10'".
// That is the only way to learn what it has queued, so the card follows those lines.
const SP_AFC_SAYS =
  /Spool ID (?:'(\d+)' being overwritten for next load|set for next load): '(\w+)'/;
function spAfcSays(line) {
  const m = SP_AFC_SAYS.exec(String(line || ''));
  if (!m) return;
  SP.heard = true;
  const now = /^\d+$/.test(m[2]) ? +m[2] : null,
    was = m[1] ? +m[1] : null;
  SP.was = now && was && was != now ? was : null;
  SP.queued = now;
  draw();
}
// After a restart of the screen, the last of those answers in Moonraker's console history says what is
// queued. A Klipper restart typed after it means AFC forgot it. Moonraker's own restart empties the history.
async function spQueueRead() {
  if (!spAfc() || SP.heard) return;
  try {
    const g = (await printer.rpc('server.gcode_store', { count: 1000 })).gcode_store || [];
    let id,
      from = 0;
    try {
      from = +localStorage.getItem(SP_FORGOT) || 0;
    } catch {
      // storage switched off
    }
    for (const x of g) {
      if (x.time <= from) {
        id = null;
        continue;
      }
      const m = x.type == 'response' && SP_AFC_SAYS.exec(x.message || '');
      if (m) id = /^\d+$/.test(m[2]) ? +m[2] : null;
      else if (
        x.type == 'command' &&
        /^\s*(FIRMWARE_RESTART|RESTART|SAVE_CONFIG)\b/i.test(x.message || '')
      )
        id = null;
    }
    if (SP.heard || id === undefined) return; // a newer answer came in meanwhile, or nothing to go on
    SP.queued = id && !spLaneOf(id) ? id : null; // a lane holding it took it already
    draw();
  } catch (e) {
    // no history: the queue shows as not set
  }
}
// Klipper is ready: at the screen's start, read the history; later, Klipper restarted and AFC has nothing queued.
function spKlipperReady(starting) {
  if (starting) return spQueueRead();
  SP.queued = SP.was = null;
  SP.heard = true;
  spForgot();
  draw();
}
// Undo puts back what AFC had before, not nothing.
function spUndoQueue() {
  return SP.was ? spQueue(SP.was, true) : spUnqueue();
}
async function spUnqueue() {
  SP.queued = null;
  draw();
  try {
    await printer.rpc('printer.gcode.script', { script: 'SET_NEXT_SPOOL_ID' });
  } catch (e) {
    fail(e);
  }
}
// Moonraker's active spool, read at the start and followed through notify_active_spool_set.
async function spActiveRead() {
  try {
    const r = await printer.rpc('server.spoolman.get_spool_id');
    SP.active = (r && r.spool_id) || null;
    draw();
  } catch (e) {
    // no [spoolman] in moonraker.conf
  }
}
function spActiveSet(p) {
  const id = (p && p.spool_id) || null;
  if (id == SP.active) return;
  SP.wasActive = SP.active;
  SP.active = id;
  draw();
}
// Make a spool (or none) the one the printer uses. Mid-print it asks: the rest of the print counts on it.
function spUseNow(id, quiet) {
  const go = async () => {
    try {
      await printer.rpc('server.spoolman.post_spool_id', id ? { spool_id: id } : {});
      spActiveSet({ spool_id: id });
      if (!quiet) spNote(id ? `The printer is using #${id}` : 'No spool set');
    } catch (e) {
      fail(e);
    }
  };
  if (!(printing() || paused()) || SP.active == id) return go();
  const s = id && spById(id),
    was = SP.active && spById(SP.active);
  spAsk(
    id ? `Switch to #${id} mid-print?` : 'Clear the spool mid-print?',
    `The rest of this print will be counted on ${s ? spName(s) : id ? '#' + id : 'no spool'}` +
      `${was ? `, not on #${was.id} ${spName(was)}` : ''}. Continue only if the spool was changed.`,
    [
      ['Cancel', () => 0],
      [id ? `Use #${id}` : 'Clear it', go, 'warn'],
    ]
  );
}
const spUndoActive = () => spUseNow(SP.wasActive, true);
function spToLane(id, laneId) {
  const l = lanes().find(x => x.id == laneId),
    had = l && l.spool_id && l.spool_id != id && spById(l.spool_id);
  const doIt = async () => {
    const q = SP.queued == id;
    if (
      !(await send(
        `SET_SPOOL_ID LANE=${laneId} SPOOL_ID=${id}`,
        'spool',
        `#${id} into ${laneName(l)}`
      ))
    )
      return;
    // AFC keeps a queued spool until a lane is loaded: the next one would get this spool too
    if (q && (!SP.queued || SP.queued == id)) spUnqueue();
  };
  if (had)
    return spAsk(
      `${laneName(l)} already has #${had.id}`,
      `${spName(had)}, ${spGram(had)} left. AFC will replace it with #${id}. Continue only if the spool was swapped by hand.`,
      [
        ['Cancel', () => 0],
        [`Set ${laneName(l).toLowerCase()} to #${id}`, doIt, 'warn'],
      ]
    );
  doIt();
}
// The spool picked for a lane that had none: tapped in the list, or held to the reader.
function spPickedFor(laneId, id) {
  const l = spLaneOf(id);
  if (l) return say(`#${id} is already in ${laneName(l).toLowerCase()}`, 1);
  if (printing() || paused()) return say('Locked while printing', 1);
  spGo('home');
  spToLane(id, laneId);
}
// Links a tag to a spool, asking first when that would take it from another spool, or give the spool a second tag.
async function spLink(id, uid, fmt, again) {
  const s = spById(id),
    h = spHolder(uid),
    fh = !h && spFilHolder(uid);
  const finish = async () => {
    try {
      await spTagOff(uid, h && h.id != id ? h : null, fh);
      await sm('POST', `/spool/${id}/tag`, { uid, format: fmt || null });
    } catch (e) {
      if (e.status == 409 && !again) {
        await spGet(true);
        return spLink(id, uid, fmt, true); // held by something the card didn't know about: ask again
      }
      return fail(e);
    }
    const wasQueued = h && SP.queued == h.id;
    SP.tag = null;
    SP.linking = false;
    SP.sel = id;
    spGo('spool');
    await spGet(true);
    if (wasQueued) {
      spQueue(id, true);
      return spNote(`Tag moved. #${id} loads next instead of #${h.id}`);
    }
    spAskNext(id, `Tag linked to #${id}`);
  };
  const second = () =>
    s && (s.tags || []).length
      ? spAsk(
          `#${id} already has a tag`,
          `${spName(s)} has tag ${spTagShort(s.tags[0].uid)}. A spool can have two, one on each side.`,
          [
            ['Cancel', () => 0],
            [
              'Replace old tag',
              async () => {
                for (const t of s.tags)
                  await sm('DELETE', `/spool/${id}/tag/${encodeURIComponent(t.uid)}`).catch(fail);
                finish();
              },
            ],
            ['Keep both', finish, 'go'],
          ]
        )
      : finish();
  if (h && h.id == id) return say(`This tag is already linked to #${id}`);
  if (fh)
    return spAsk(
      'This tag belongs to a filament',
      `In Spoolman it is linked to the filament ${spName({ filament: fh })}, not to a spool. Move it to #${id} ${spName(s)}?`,
      [
        ['Cancel', () => 0],
        [`Move to #${id}`, second, 'warn'],
      ]
    );
  if (h)
    return spAsk(
      `This tag belongs to #${h.id}`,
      `It is linked to ${spName(h)}${h.archived ? ' (empty)' : `, ${spGram(h)} left`}. Move it to #${id} ${spName(s)}?`,
      [
        ['Cancel', () => 0],
        [`Move to #${id}`, second, 'warn'],
      ]
    );
  second();
}
// Takes a tag off the spool or the filament that has it.
async function spTagOff(uid, spool, filament) {
  const t = `/tag/${encodeURIComponent(uid)}`;
  if (spool) await sm('DELETE', `/spool/${spool.id}${t}`);
  if (filament) await sm('DELETE', `/filament/${filament.id}${t}`);
}
function spAskNext(id, head) {
  const l = spLaneOf(id);
  if (SP.queued == id && spAfc()) return spNote(`${head}. It is set for the next load.`);
  if (spOne() && SP.active != id)
    return spAsk(
      head,
      `Use ${spName(spById(id))} now? What prints from here on is counted on it.`,
      [
        ['Not now', () => 0],
        ['Use now', () => spUseNow(id, true), 'go'],
      ],
      1
    );
  if (!spAfc()) return spNote(head);
  if (l) return spNote(`${head}. It is already in ${laneName(l).toLowerCase()}.`);
  spAsk(
    head,
    `Load ${spName(spById(id))} next? The next lane you load will use it.`,
    [
      ['Not now', () => 0],
      ['Load next', () => spQueue(id, true), 'go'],
    ],
    1
  );
}
function spWeigh(s) {
  const e = spEmpty(s);
  spKeypad(
    e != null ? `Weigh #${s.id}: whole spool on the scale` : `#${s.id}: grams of filament left`,
    e != null
      ? `The empty spool (${Math.round(e)} g) is subtracted.`
      : 'The empty spool weight is not in Spoolman.',
    async v => {
      const g = Math.max(0, v - (e || 0));
      try {
        // Spoolman counts down from the full weight, so that has to be set first
        if (!s.initial_weight)
          await sm('PATCH', `/spool/${s.id}`, {
            initial_weight: Math.max(g, spFil(s).weight || 0),
          });
        await sm('PATCH', `/spool/${s.id}`, { remaining_weight: g });
        say(`#${s.id}: ${Math.round(g)} g left`);
        spGet(true);
      } catch (err) {
        fail(err);
      }
    }
  );
}
function spUsedUp(s) {
  spAsk(
    `Mark #${s.id} empty?`,
    `${spName(s)} will be archived in Spoolman with ${spGram(s)} left. Its tag can be used again.`,
    [
      ['Cancel', () => 0],
      [
        'Mark empty',
        async () => {
          try {
            await sm('PATCH', `/spool/${s.id}`, {
              archived: true,
              ...(s.initial_weight ? { remaining_weight: 0 } : {}), // refused for a spool without a weight
            });
            if (SP.queued == s.id) spUnqueue();
            spGo('home');
            spGet(true);
          } catch (e) {
            fail(e);
          }
        },
        'warn',
      ],
    ]
  );
}

// ---------- questions and the keypad, in the popout
function spAsk(head, text, btns, ok) {
  pop(
    560,
    `<div class="col sp-ask"><b class="${ok ? 'ok' : ''}">${icon(ok ? 'ok' : 'warn')}${esc(head)}</b>` +
      `<p>${esc(text)}</p><div class="r">${btns
        .map(
          ([l, , k], i) =>
            `<button data-i="${i}" class="${k == 'go' ? 'go' : k == 'warn' ? 'sp-warn' : ''}">${esc(l)}</button>`
        )
        .join('')}</div></div>`,
    d => {
      if (d.i == null) return;
      shut();
      btns[d.i][1]();
      draw();
    }
  );
  popOn = 'spools';
}
function spKeypad(head, sub, done) {
  let v = '';
  const r = () => {
    pop(
      430,
      `<div style="width:150px;display:flex;flex-direction:column;gap:6px"><b>${esc(head)}</b>` +
        `<div class="big" style="flex:1;padding-top:8px">${v || '–'} g</div><small class="dim">${esc(sub)}</small>` +
        `<button data-x="1">Cancel</button></div><div id="pad">${[
          1,
          2,
          3,
          4,
          5,
          6,
          7,
          8,
          9,
          '⌫',
          0,
          'Set',
        ]
          .map(
            x =>
              `<button data-n="${x}" ${x == 'Set' ? `class="go" ${v ? '' : 'disabled'}` : ''}>${x}</button>`
          )
          .join('')}</div>`,
      d => {
        if (d.n == 'Set') {
          shut();
          return done(+v);
        }
        if (d.n == '⌫') v = v.slice(0, -1);
        else if (d.n != null && v.length < 5) v = (v + d.n).replace(/^0+(?=\d)/, '');
        r();
      }
    );
    popOn = 'spools';
  };
  r();
}

// ---------- drawing
function spHeader(name) {
  const r = SP.reader,
    dot = !SP.agent
      ? ''
      : `<small class="sp-rd ${spReads(r) ? '' : 'off'}"><i></i>${spReads(r) ? (r.port == 'pretend' ? 'Pretend reader' : 'Reader') : 'No reader'}</small>`;
  const n = SP.note && SP.note.until > Date.now() ? SP.note : null;
  const t =
    {
      spool: 'Spool',
      newtag: SP.tag && (spHolder(SP.tag.uid) || spUnread(SP.tag)) ? 'Tag' : 'New tag',
      browse: SP.linking ? 'Select its spool' : name,
      define: 'New spool',
      color: 'Change color',
    }[SP.view] || name;
  return {
    title: n
      ? `<div class="sp-note">${icon('ok')}<em class="cut">${esc(n.text)}</em></div>`
      : esc(t),
    extra: dot,
  };
}
function spoolsView(width) {
  if (spoolman === false) return '<div class="empty">Spoolman is offline</div>';
  if (!SP.got && !SP.err) {
    spGet();
    return '<div class="empty">Reading Spoolman…</div>';
  }
  spGet(); // again after a minute
  if (SP.err && !SP.spools.length) return `<div class="empty">Spoolman: ${esc(SP.err)}</div>`;
  const back =
    SP.view == 'home'
      ? ''
      : `<button class="sp-back" data-sp="${SP.linking ? 'newtag' : SP.view == 'define' && SP.wiz && SP.wiz.step > 1 ? 'wback' : SP.view == 'color' ? 'cback' : 'home'}" aria-label="Back">${icon('back')}</button>`;
  const v =
    {
      home: spHomeView,
      spool: spSpoolView,
      newtag: spNewTagView,
      browse: spBrowseView,
      define: spDefineView,
      color: spColorView,
    }[SP.view] || spHomeView;
  return `<div class="sp ${spBig() ? 'wide' : ''}">${back}${v(width)}</div>`;
}
// Connected, and its NFC board answers (older firmware doesn't say)
const spReads = r => !!r && r.connected && r.reader !== false;
function spReaderBox() {
  const r = SP.reader;
  if (!SP.agent) return '';
  return spReads(r)
    ? `<div class="sp-reader"><div class="sp-wave">${icon('nfc')}</div><div><b>Hold a spool to the reader</b>` +
        `<div class="dim">${r.port == 'pretend' ? 'Pretend reader: tags come from pretend_tap' : 'On the NFC mark of the tophat'}</div></div></div>`
    : `<div class="sp-reader off"><div class="sp-wave">${icon('nfc')}</div><div><b>${r && r.connected ? 'The NFC board does not answer' : 'Reader not connected'}</b>` +
        `<div class="dim">Check its ${r && r.connected ? 'wiring' : 'USB cable'}. Spools can still be set by hand.</div></div></div>`;
}
function spNextBox() {
  if (spOne()) {
    const a = SP.active && spById(SP.active);
    return a
      ? `<div class="sp-next">${spArt(a)}<div class="cut" style="flex:1"><small>The printer is using</small>` +
          `<b class="cut">#${a.id} ${esc(spName(a))}</b></div>${spBtn('unuse', icon('x'), { cls: 'sp-x' })}</div>`
      : `<div class="sp-next"><div><small>The printer is using</small><span class="dim">${SP.active ? '#' + SP.active : 'no spool set'}</span></div></div>`;
  }
  if (!spAfc()) return '';
  const q = SP.queued && spById(SP.queued);
  return q
    ? `<div class="sp-next">${spArt(q)}<div class="cut" style="flex:1"><small>Spool for the next load</small>` +
        `<b class="cut">#${q.id} ${esc(spName(q))}</b></div>${spBtn('unqueue', icon('x'), { cls: 'sp-x' })}</div>`
    : `<div class="sp-next"><div><small>Spool for the next load</small><span class="dim">not set</span></div></div>`;
}
// Every lane and the spool AFC has for it. One with filament but no spool is easy to miss, and what it prints
// is not counted on any spool: tapping it asks which one it is.
function spLanesBox() {
  const all = spAfc() ? lanes() : [];
  if (!all.length) return '';
  const lock = printing() || paused();
  return `<div class="sp-in">${all
    .map(x => {
      const has = x.load || x.prep,
        s = x.spool_id && spById(x.spool_id),
        on = x.spool_id
          ? [s ? spArt(s) : '', s ? esc(spShort(s)) : 'Not in Spoolman', 'open', x.spool_id]
          : ['', has ? 'No spool set' : 'Empty', 'fill', x.id];
      return (
        `<button data-sp="${on[2]}" data-v="${esc(on[3])}" class="${has && !x.spool_id ? 'w' : ''}" ${!x.spool_id && (!has || lock) ? 'disabled' : ''}>` +
        `${on[0] || '<div class="spool sp-art none"></div>'}<span><b>${esc(laneName(x))}${x.spool_id ? ` <em>#${x.spool_id}</em>` : ''}</b><small>${on[1]}</small></span></button>`
      );
    })
    .join('')}</div>`;
}
function spHomeView() {
  const btns = `<div class="r">${spBtn('browse', 'All spools')}${spBtn('define', 'New spool')}</div>`;
  const side = `${spReaderBox() || `<div class="sp-reader"><div><b>${SP.spools.filter(s => !s.archived).length} spools</b><div class="dim">No NFC reader on this printer</div></div></div>`}${spNextBox()}${btns}`;
  if (!spBig()) return side;
  return (
    `<div class="sp-two"><div class="col" style="flex:0 0 440px">${side}</div><div class="col">${spLanesBox()}<small class="dim">Recently used</small>` +
    `<div class="scroll sp-grid">${spList('all').slice(0, 12).map(spTile).join('')}</div></div></div>`
  );
}
function spSpoolView() {
  const s = spById(SP.sel);
  if (!s) return '<div class="empty">This spool is no longer in Spoolman</div>';
  const l = spLaneOf(s.id),
    q = SP.queued == s.id,
    f = spFil(s),
    lock = printing() || paused();
  const head =
    `<div class="sp-name">${esc(spName(s))}</div><div class="sp-meta"><span class="sp-pill">#${s.id}</span>` +
    `<span class="sp-pill">${esc(f.material || '?')}</span>${l ? `<span class="sp-pill inl">In ${esc(laneName(l).toLowerCase())}</span>` : s.location ? `<span class="sp-pill">${esc(s.location)}</span>` : ''}` +
    `${(s.tags || []).map(t => `<span class="sp-pill tg">${icon('nfc')}${esc(spTagShort(t.uid))}</span>`).join('') || '<span class="sp-pill w">No tag</span>'}` +
    `${s.archived ? '<span class="sp-pill w">Empty</span>' : ''}</div>` +
    `<div class="dim">${[f.settings_extruder_temp && f.settings_extruder_temp + '° nozzle', f.settings_bed_temp && f.settings_bed_temp + '° bed', spLastUse(s)].filter(Boolean).join(' · ')}</div>`;
  const on = spOne() && SP.active == s.id;
  const main = spOther()
    ? '<span class="dim" style="align-self:center">Set it in your filament changer</span>'
    : spOne()
      ? on || s.archived
        ? ''
        : spBtn('use', 'Use this spool', { v: s.id, cls: 'go' })
      : l || q || s.archived
        ? ''
        : spBtn('queue', 'Load next', { v: s.id, cls: 'go' });
  const was = q && SP.was && spById(SP.was);
  const banner = q
    ? `<div class="sp-banner">${icon('ok')}<span class="cut">Set for the next load` +
      `${SP.was ? `, instead of #${SP.was}${was ? ' ' + esc(spName(was)) : ''}` : ''}</span>${spBtn('undoq', 'Undo')}</div>`
    : on
      ? `<div class="sp-banner">${icon('ok')}<span class="cut">The printer is using this spool` +
        `${SP.wasActive ? `, instead of #${SP.wasActive}${spById(SP.wasActive) ? ' ' + esc(spName(spById(SP.wasActive))) : ''}` : ''}</span>${spBtn('undouse', 'Undo')}</div>`
      : '';
  const art = `<div class="sp-big">${spArt(s)}<b>${s.remaining_weight == null ? '?' : spLeft(s)} g</b><small class="dim">${s.remaining_weight == null ? 'weigh to set' : `of ${Math.round(spFull(s))} g`}</small></div>`;
  if (!spBig())
    return `${banner}<div class="sp-one">${art}<div class="col">${head}<div class="r" style="margin-top:auto">${main}${spBtn('more', 'More')}</div></div></div>`;
  const lanesRow = spAfc()
    ? `<small class="dim">${lock ? 'Lanes are locked while printing' : 'Loaded by hand? Set its lane:'}</small>` +
      `<div class="sp-lanes">${lanes()
        .map(x => {
          const o = x.spool_id && spById(x.spool_id);
          return `<button data-sp="lane" data-v="${esc(x.id)}" ${x.spool_id == s.id || lock || s.archived ? 'disabled' : ''}>${esc(laneName(x))}<small>${x.spool_id == s.id ? 'here' : o ? esc(spFil(o).material || '#' + o.id) : x.load || x.prep ? 'no ID' : 'empty'}</small></button>`;
        })
        .join('')}</div>`
    : '';
  const e = spEmpty(s),
    m = Math.round((s.remaining_length || 0) / 1000);
  return (
    `${banner}<div class="sp-one">${art}<div class="col">${head}<div class="sp-stats">` +
    `<div><b>${Math.round(s.used_weight || 0)} g</b><small>used</small></div>` +
    `${m ? `<div><b>~${m} m</b><small>of filament</small></div>` : ''}${e != null ? `<div><b>${Math.round(e)} g</b><small>empty spool</small></div>` : ''}</div></div>` +
    `<div class="col sp-acts">${main}${lanesRow}<div class="r">${spBtn('weigh', 'Weigh', { v: s.id })}${spBtn('wrong', 'Wrong spool?', { v: s.id, off: !(s.tags || []).length })}${spBtn('recolor', 'Change color', { v: s.id })}${spBtn('usedup', 'Mark empty', { v: s.id, off: s.archived })}</div></div></div>`
  );
}
function spNewTagView() {
  const t = SP.tag;
  if (!t) return spHomeView();
  const c = t.content || {},
    d = (t.spoolman || {}).decoded,
    old = c.spool_id && spById(c.spool_id),
    fil = (t.spoolman || {}).matched_filament_id;
  const h = spHolder(t.uid),
    err = (t.spoolman || {}).error;
  const says = h
    ? `Linked to spool #${h.id}: <b>${esc(spName(h))}</b>${h.archived ? ' (empty)' : `, ${spGram(h)} left`}. A new spool would take over the tag.`
    : err
      ? `Spoolman could not look it up: ${esc(err)}. Hold it to the reader again.`
      : old
        ? `Holds an old link to spool #${old.id}: <b>${esc(spName(old))}</b>, ${spGram(old)} left.`
        : d && (d.name || d.material)
          ? `Tag data: <b>${esc([d.vendor_name, d.name || d.material].filter(Boolean).join(' '))}</b>${d.weight ? `, ${Math.round(d.weight)} g` : ''}.`
          : fil
            ? `Linked to a filament in Spoolman, not to a spool.`
            : c.format
              ? `Holds ${esc(c.format.replace(/_/g, ' '))} data that Spoolman doesn't recognize.`
              : spUnread(t)
                ? 'Not linked to a spool. Hold it still against the reader to see what is on it.'
                : t.ndef_status == 'ok' && (t.records || []).length
                  ? 'Holds something that is not for spools. Not in Spoolman yet.'
                  : 'Blank, and not in Spoolman yet.';
  const art = old ? spArt(old) : '<div class="spool sp-art none"></div>';
  return (
    `<div class="sp-one"><div class="sp-big">${art}</div><div class="col"><div class="sp-name">${h ? 'Tag of #' + h.id : spUnread(t) ? 'Moved too soon to read' : 'New tag'}</div>` +
    `<div class="sp-meta"><span class="sp-pill tg">${icon('nfc')}${esc(t.uid)}</span><span class="sp-pill">${esc(t.type || t.tech || '')}</span></div>` +
    `<div style="font-size:17px;line-height:1.35">${says}</div>` +
    (spBig()
      ? '<small class="dim" style="margin-top:auto">Spoolman links the tag by its serial number: nothing is written to it.</small>'
      : '') +
    `</div><div class="col sp-acts">${old && !h ? spBtn('linkold', `Link to #${old.id}`, { cls: 'go' }) : ''}` +
    `${spBtn('define', 'New spool', { cls: old && !h ? '' : 'go' })}${spBtn('pick', 'Existing spool')}${spBtn('home', 'Ignore')}</div></div>`
  );
}
function spList(where) {
  return SP.spools
    .filter(s => (where == 'empty' ? s.archived : !s.archived))
    .filter(s =>
      where == 'printer'
        ? spLaneOf(s.id)
        : where == 'storage'
          ? !spLaneOf(s.id)
          : where == 'notag'
            ? !(s.tags || []).length
            : true
    )
    .filter(s => !SP.mat || spFil(s).material == SP.mat)
    .sort(
      (a, c) =>
        !!spLaneOf(c.id) - !!spLaneOf(a.id) ||
        (c.last_used || '').localeCompare(a.last_used || '') ||
        a.id - c.id
    );
}
function spTile(s) {
  const l = spLaneOf(s.id);
  return (
    `<button class="sp-tile" data-sp="open" data-v="${s.id}">${spArt(s)}<span class="sp-t"><b>${esc(spName(s))}</b>` +
    `<small>#${s.id} · ${esc(spFil(s).material || '')} · ${s.remaining_weight == null ? '?' : spLeft(s)} g</small><span class="sp-meta">` +
    `${l ? `<span class="sp-pill inl">${esc(laneName(l))}</span>` : ''}${SP.queued == s.id ? '<span class="sp-pill q">Next</span>' : ''}${spOne() && SP.active == s.id ? '<span class="sp-pill q">In use</span>' : ''}` +
    `${(s.tags || []).length ? `<span class="sp-pill tg">${icon('nfc')}</span>` : ''}</span></span></button>`
  );
}
function spBrowseView() {
  const chip = (k, v, l) =>
    `<button class="sp-chip ${SP[k] == v ? 'on' : ''}" data-sp="f-${k}" data-v="${esc(v)}">${l}</button>`;
  const mats = [
    ...new Set(
      SP.spools
        .filter(s => !s.archived)
        .map(s => spFil(s).material)
        .filter(Boolean)
    ),
  ].sort();
  const list = spList(SP.where);
  return (
    `${SP.linking ? `<div class="sp-banner w"><span>Which spool is tag ${esc(spTagShort(SP.tag && SP.tag.uid))} on?</span></div>` : ''}` +
    `${SP.lane ? `<div class="sp-banner w"><span>Which spool is in ${esc(laneName(lanes().find(x => x.id == SP.lane) || { id: SP.lane, n: SP.lane }).toLowerCase())}?${SP.reader && SP.reader.connected ? ' Select it, or hold it to the reader.' : ''}</span></div>` : ''}` +
    `<div class="sp-bar">${chip('where', 'all', 'All')}${spAfc() ? chip('where', 'printer', 'In AFC') : ''}${chip('where', 'storage', 'Not loaded')}` +
    `${chip('where', 'notag', 'No tag')}${chip('where', 'empty', 'Empty')}${mats.length > 1 ? `<i></i>${chip('mat', '', 'Any')}${mats.map(m => chip('mat', m, esc(m))).join('')}` : ''}</div>` +
    `<div class="scroll sp-grid" data-list="spools ${SP.where} ${esc(SP.mat)}">${SP.linking || SP.lane ? '' : `<button class="sp-tile new" data-sp="define">${icon('plus')}<b>New spool</b></button>`}` +
    `${list.map(spTile).join('') || '<div class="dim" style="padding:16px">No spools here</div>'}</div>`
  );
}

// ---------- defining a spool: 1 filament, 2 how much, 3 tag, 4 save
function spDefineView() {
  const w = SP.wiz || (SP.wiz = { step: 1 }),
    steps = ['Filament', 'Amount', 'Tag', 'Save'];
  const rail = `<div class="sp-steps">${steps
    .map(
      (n, i) =>
        `<div class="${Math.floor(w.step) == i + 1 ? 'on' : w.step > i + 1 ? 'ok' : ''}"><i>${w.step >= i + 2 ? '✓' : i + 1}</i>${n}</div>`
    )
    .join('')}<span style="flex:1"></span>${spBtn('cancelwiz', 'Cancel')}</div>`;
  const f = w.fil && SP.filaments.find(x => x.id == w.fil);
  let body = '';
  if (w.step == 1) {
    const vs = SP.vendors.filter(v => SP.filaments.some(x => spVen(x).id == v.id));
    const fl = SP.filaments
      .filter(x => !w.ven || spVen(x).id == w.ven)
      .sort((a, c) => spCount(c.id) - spCount(a.id) || (a.name || '').localeCompare(c.name || ''));
    body =
      `<div class="sp-bar"><button class="sp-chip ${w.ven ? '' : 'on'}" data-sp="ven" data-v="">All brands</button>${vs
        .map(
          v =>
            `<button class="sp-chip ${w.ven == v.id ? 'on' : ''}" data-sp="ven" data-v="${v.id}">${esc(v.name)}</button>`
        )
        .join(
          ''
        )}</div><div class="scroll sp-grid" data-list="filaments ${w.ven || ''}"><button class="sp-tile new" data-sp="newfil">${icon('plus')}<b>New filament</b>` +
      `<small>Brand, material, color</small></button>${fl
        .map(
          x =>
            `<button class="sp-tile" data-sp="fil" data-v="${x.id}"><i class="sp-sw" style="--c:#${esc(x.color_hex || '7d8a93')}"></i>` +
            `<span class="sp-t"><b>${esc(spName({ filament: x }))}</b><small>${esc(x.material || '')}${x.settings_extruder_temp ? ` · ${x.settings_extruder_temp}°` : ''} · ${plural(spCount(x.id), 'spool')}</small></span></button>`
        )
        .join('')}</div>`;
  } else if (w.step == 1.5) {
    body = `<small class="dim">Brand${SP.vendors.length ? '' : ': add brands in Spoolman first'}</small><div class="sp-bar">${SP.vendors
      .map(
        v =>
          `<button class="sp-chip ${w.nv == v.id ? 'on' : ''}" data-sp="nv" data-v="${v.id}">${esc(v.name)}</button>`
      )
      .join('')}</div><small class="dim">Material</small><div class="sp-bar">${Object.keys(
      MATERIALS
    )
      .map(
        m =>
          `<button class="sp-chip ${w.nm == m ? 'on' : ''}" data-sp="nm" data-v="${m}">${m}</button>`
      )
      .join(
        ''
      )}</div><div class="r" style="margin-top:auto">${spBtn('tocol', 'Next: color', { cls: 'go', off: !(w.nv && w.nm) })}</div>`;
  } else if (w.step == 1.6) {
    const [nozzle, bed] = spTemps(w);
    body = colorPage(
      w.col,
      spBtn('savefil', `Next: amount${w.col.hex ? ` (${nozzle}° / ${bed}°)` : ''}`, {
        cls: 'go',
        off: !w.col.hex,
      })
    );
  } else if (w.step == 2) {
    const e = f && (f.spool_weight ?? spVen(f).empty_spool_weight);
    const amt = [
      [f.weight || 1000, 'Full', `new ${Math.round(f.weight || 1000)} g`],
      [750, '750 g'],
      [500, '500 g'],
      [250, '250 g'],
      ['w', w.weighed ? `${w.weighed} g` : 'Weigh', w.weighed ? 'weighed' : 'on a scale'],
    ];
    const locs = SP.locations.filter(x => !/\blane\s*\d+$/i.test(x)).slice(0, 4);
    body =
      `<small class="dim">${esc(spName({ filament: f }))}: amount on the spool</small><div class="sp-amt">${amt
        .map(
          ([v, l, s]) =>
            `<button class="${w.amt == v ? 'on' : ''}" data-sp="amt" data-v="${v}">${l}<small>${s || '&nbsp;'}</small></button>`
        )
        .join('')}</div>` +
      (w.amt == 'w' && e == null
        ? '<small class="dim">The empty spool weight is not in Spoolman, so enter the filament only.</small>'
        : '') +
      `<small class="dim">Storage location</small><div class="sp-bar">${['', ...locs]
        .map(
          x =>
            `<button class="sp-chip ${(w.loc || '') == x ? 'on' : ''}" data-sp="loc" data-v="${esc(x)}">${x ? esc(x) : 'Not set'}</button>`
        )
        .join(
          ''
        )}</div><div class="r" style="margin-top:auto">${spBtn('to3', w.uid || !SP.agent ? 'Next: save' : 'Next: tag', { cls: 'go', off: !w.amt || (w.amt == 'w' && !w.weighed) })}</div>`;
  } else if (w.step == 3) {
    body =
      `<div class="sp-reader" style="flex:1"><div class="sp-wave">${icon('nfc')}</div><div><b>Hold this spool's tag to the reader</b>` +
      `<div class="dim">Or stick a new tag on it first. Spoolman links the tag by its serial number.</div></div></div>` +
      `<div class="r">${spBtn('notag', 'No tag')}</div>`;
  } else {
    const g = spGrams(w, f),
      dup = SP.spools.find(
        s =>
          spFil(s).id == f.id &&
          !s.archived &&
          !s.first_used &&
          !(s.tags || []).length &&
          Math.abs(spLeft(s) - spFull(s)) < 1
      );
    const fake = { filament: f, remaining_weight: g, initial_weight: f.weight || 1000 };
    body =
      `<div class="sp-next">${spArt(fake)}<div style="flex:1"><b style="font-size:19px">${esc(spName(fake))}</b>` +
      `<div class="dim">${[f.material, g + ' g', w.loc, w.uid ? 'tag ' + spTagShort(w.uid) + (w.move ? ` (from #${w.move})` : '') : 'no tag'].filter(Boolean).map(esc).join(' · ')}</div></div></div>` +
      (dup && !w.dupOk
        ? `<div class="sp-banner w">${icon('warn')}<span><b>#${dup.id} looks the same:</b> same filament, full, never used, no tag. Is it the same spool?</span>` +
          `${spBtn('usedup2', `Use #${dup.id}`, { v: dup.id })}${spBtn('dupok', 'Different spool')}</div>`
        : '') +
      `<b style="margin-top:auto;font-size:17px">${spAfc() ? 'Load this spool next?' : spOne() ? 'Use this spool now?' : '&nbsp;'}</b><div class="r">` +
      (spAfc() || spOne()
        ? `${spBtn('save', 'Save only', { off: dup && !w.dupOk })}${spBtn('savenext', spAfc() ? 'Save and load next' : 'Save and use now', { cls: 'go', off: dup && !w.dupOk })}`
        : spBtn('save', 'Save the spool', { cls: 'go', off: dup && !w.dupOk })) +
      `</div>`;
  }
  return `<div class="sp-wiz">${rail}<div class="col">${body}</div></div>`;
}
const spCount = fid => SP.spools.filter(s => spFil(s).id == fid && !s.archived).length;
const spGrams = (w, f) =>
  Math.round(
    w.amt == 'w'
      ? Math.max(0, w.weighed - ((f.spool_weight ?? spVen(f).empty_spool_weight) || 0))
      : w.amt
  );
// The maker's temperatures if the catalog has them, else the usual ones for the material
const spTemps = w => {
  const c = w.col.cat || {},
    m = MATERIALS[w.nm];
  return [c.nozzle || m[0], c.bed || m[1]];
};
async function spSaveFilament() {
  const w = SP.wiz;
  if (w.busy) return; // a second tap while Spoolman is still saving
  w.busy = true;
  const v = SP.vendors.find(x => x.id == w.nv),
    c = w.col,
    cat = c.cat || {},
    material = cat.material || w.nm,
    name = colorName(c, material),
    [nozzle, bed] = spTemps(w);
  // The same one twice would split its spools over two filaments. The maker's black and yours may differ a little.
  const plain = n => american((n || '').replace(/\(1\.75\s*mm\)/i, '')).toLowerCase(),
    have = SP.filaments.find(
      x =>
        spVen(x).id == w.nv &&
        x.material == material &&
        ((cat.id && x.external_id == cat.id) || plain(x.name) == plain(name)) &&
        colorDiff(spHex({ filament: x }), '#' + c.hex) < (cat.id ? 23 : 3)
    );
  try {
    const f =
      have ||
      (await sm('POST', '/filament', {
        name,
        vendor_id: v.id,
        material,
        ...colorBody(c),
        density: cat.density || MATERIALS[w.nm][2],
        diameter: 1.75,
        weight: cat.weight || 1000,
        spool_weight: cat.spool ?? v.empty_spool_weight ?? null,
        settings_extruder_temp: nozzle,
        settings_bed_temp: bed,
        ...(cat.id ? { external_id: cat.id } : {}),
      }));
    if (have) say(`Already in Spoolman: ${spName({ filament: f })}`);
    else SP.filaments.push(f);
    Object.assign(w, { fil: f.id, step: 2 });
  } catch (e) {
    fail(e);
  }
  w.busy = false;
  draw();
}

// ---------- another color for a spool. Spoolman keeps it on the filament, so its other spools get it too.
function spColorView() {
  const c = SP.col,
    s = c && spById(c.spool),
    f = spFil(s);
  if (!s) return '<div class="empty">This spool is no longer in Spoolman</div>';
  const others = SP.spools.filter(x => spFil(x).id == f.id && x.id != s.id && !x.archived),
    ln = lanes().filter(l => spFil(spById(l.spool_id)).id == f.id),
    { name, changed, renamed } = spColorNew(c, f);
  const tells = [
    others.length
      ? `Same filament: ${others.length > 4 ? plural(others.length, 'other spool') : others.map(x => '#' + x.id).join(', ')} change${others.length > 1 ? '' : 's'} too`
      : '',
    ln.length && spAfc() && (printing() || paused()) ? 'AFC shows it after the print' : '',
  ].filter(Boolean);
  const pick = (v, n) =>
    `<button class="${renamed == !!v ? 'on' : ''}" data-sp="crename" data-v="${v}">${esc(n)}</button>`;
  return (
    `<div class="sp-wiz"><div class="sp-chg"><div class="sp-now">${spArt({ ...s, filament: c.hex ? { ...f, color_hex: c.hex } : f })}` +
    `<div class="cut"><b class="cut">#${s.id}</b><small class="cut">${esc(spName(s))}</small></div></div>` +
    `${c.hex && name != f.name ? `<small class="dim">Name</small>${pick(1, name)}${pick('', `Keep ${f.name || 'no name'}`)}` : ''}` +
    `${tells.map(t => `<small class="dim">${t}</small>`).join('')}</div>` +
    `<div class="col">${colorPage(c, spBtn('csave', 'Save', { cls: 'go', off: !changed }), renamed ? name : f.name)}</div></div>`
  );
}
// The new name, unless the color stays about the same: then the name is still right. Either can be tapped.
function spColorNew(c, f) {
  const name = c.hex ? colorName(c, f.material || '') : f.name,
    was = spHex({ filament: f }),
    now = '#' + c.hex,
    renamed = !!c.hex && name != f.name && (c.rename ?? colorDiff(was, now) > 23);
  const same = c.hexes
    ? c.hexes.join().toLowerCase() == (f.multi_color_hexes || '').toLowerCase()
    : now.toLowerCase() == was.toLowerCase() && !f.multi_color_hexes;
  return { name, renamed, changed: !!c.hex && (!same || renamed) };
}
async function spSaveColor() {
  const c = SP.col,
    s = spById(c.spool),
    f = spFil(s);
  if (c.busy) return;
  c.busy = true;
  const { name, renamed } = spColorNew(c, f);
  try {
    await sm('PATCH', `/filament/${f.id}`, { ...colorBody(c), ...(renamed ? { name } : {}) });
  } catch (e) {
    c.busy = false;
    return fail(e);
  }
  SP.recolor.set(
    f.id,
    `COLOR=${c.hex}` +
      (c.hexes
        ? ` COLORS=${c.hexes.join()} COLOR_MODE=${c.along == 'coaxial' ? 'coaxial' : 'gradient'}`
        : '')
  );
  await SP.getting; // one that started before the change still has the old color
  await spGet(true);
  if (SP.col == c) {
    SP.col = null;
    spGo('spool');
  }
  spNote(`Color changed${renamed ? `: ${name}` : ''}`);
  draw(); // tells AFC too, see spRecolor
}
// AFC reads a spool's color when it goes into a lane, so tell it the new one. Not during a print.
async function spRecolor() {
  if (!SP.recolor.size || SP.telling || printing() || paused() || klippy != 'ready' || busy) return;
  const was = [...SP.recolor],
    color = l => SP.recolor.get(spFil(spById(l.spool_id)).id),
    g = (spAfc() ? lanes() : []).filter(color).map(l => `SET_COLOR LANE=${l.id} ${color(l)}`);
  SP.recolor.clear();
  if (!g.length) return;
  SP.telling = true;
  const sent = await send(g.join('\n'), 'spool', 'AFC gets the new color');
  SP.telling = false;
  // A print just started: after it, then. Unless the color was changed again meanwhile.
  if (!sent && printing()) SP.recolor = new Map([...was, ...SP.recolor]);
}
async function spSaveSpool(next) {
  const w = SP.wiz,
    f = SP.filaments.find(x => x.id == w.fil);
  if (w.busy) return; // a second tap would make a second spool
  w.busy = true;
  let s,
    bad = null;
  try {
    s = await sm('POST', '/spool', {
      filament_id: f.id,
      initial_weight: f.weight || 1000,
      remaining_weight: spGrams(w, f),
      location: w.loc || null,
    });
  } catch (e) {
    w.busy = false;
    fail(e);
    return draw();
  }
  // The spool exists now, so these steps are over whatever the tag does: saving again would make another one.
  if (w.uid)
    try {
      await spTagOff(w.uid, w.move && { id: w.move });
      await sm('POST', `/spool/${s.id}/tag`, { uid: w.uid, format: w.fmt || null });
    } catch (e) {
      bad = e;
    }
  await spGet(true);
  if (!spById(s.id)) SP.spools.push(s); // Spoolman went quiet in between
  if (SP.wiz == w) {
    SP.wiz = SP.tag = null;
    SP.sel = s.id;
    spGo('spool');
  }
  if (next) spAfc() ? spQueue(s.id, true) : spUseNow(s.id, true);
  if (!bad) spNote(`Spool #${s.id} saved${w.uid ? ', tag linked' : ''}`);
  else if (bad.status == 409)
    spLink(s.id, w.uid, w.fmt, true); // it is on something else: ask
  else say(`Spool #${s.id} is saved, but not its tag: ${bad.message}`, 1);
  draw();
}

// ---------- touch
function spoolsTap(d) {
  const v = d.v,
    s = v && spById(+v),
    w = SP.wiz;
  const A = {
    home: () => {
      SP.tag = null;
      SP.linking = false;
      spGo('home');
    },
    browse: () => {
      SP.linking = false;
      spGo('browse');
    },
    define: () => {
      const uid = SP.tag && SP.tag.uid,
        h = uid && spHolder(uid);
      SP.wiz = { step: 1, uid, fmt: SP.tag && spFmt(SP.tag), move: h ? h.id : null };
      SP.linking = false;
      spGo('define');
    },
    pick: () => {
      SP.linking = true;
      SP.where = 'all';
      spGo('browse');
    },
    newtag: () => {
      SP.linking = false;
      spGo('newtag');
    },
    open: () => {
      if (SP.linking) return spLink(+v, SP.tag.uid, spFmt(SP.tag));
      if (SP.lane) return spPickedFor(SP.lane, +v);
      SP.sel = +v;
      spGo('spool');
    },
    fill: () => {
      SP.tag = null;
      SP.linking = false;
      Object.assign(SP, { where: 'storage', mat: '' });
      spGo('browse');
      SP.lane = v;
    },
    more: spGrow,
    queue: () => spQueue(+v),
    unqueue: spUnqueue,
    undoq: spUndoQueue,
    use: () => spUseNow(+v),
    unuse: () => spUseNow(null),
    undouse: spUndoActive,
    lane: () => spToLane(SP.sel, v),
    linkold: () => spLink(SP.tag.content.spool_id, SP.tag.uid, spFmt(SP.tag)),
    weigh: () => spWeigh(s),
    usedup: () => spUsedUp(s),
    wrong: () => {
      SP.tag = { uid: s.tags[0].uid, tech: 'nfc-a' };
      SP.linking = true;
      spGo('browse');
    },
    'f-where': () => (SP.where = v),
    'f-mat': () => (SP.mat = v),
    // the steps of a new spool
    ...Object.fromEntries(
      Object.entries(COLOR_TAPS).map(([k, f]) => [
        k,
        () => {
          const c = SP.view == 'color' ? SP.col : w && w.col;
          if (c) f(c, v);
        },
      ])
    ),
    recolor: () => {
      const f = spFil(s);
      SP.col = colorStart(spVen(f).name || '', ((f.material || '').match(/^[a-z]+/i) || [''])[0], {
        spool: s.id,
      });
      spGo('color');
    },
    crename: () => (SP.col.rename = !!v),
    cback: () => {
      SP.col = null;
      spGo('spool');
    },
    csave: spSaveColor,
    cancelwiz: () => {
      SP.wiz = null;
      spGo(SP.tag ? 'newtag' : 'home');
    },
    wback: () =>
      (w.step =
        w.step == 1.6
          ? 1.5
          : w.step == 1.5
            ? 1
            : w.step == 4
              ? w.uid && !w.tapped
                ? 2
                : SP.agent
                  ? 3
                  : 2
              : Math.max(1, w.step - 1)),
    ven: () => (w.ven = v ? +v : null),
    fil: () => Object.assign(w, { fil: +v, step: 2 }),
    newfil: () => (w.step = 1.5),
    nv: () => (w.nv = +v),
    nm: () => (w.nm = v),
    tocol: () => {
      const maker = spVen({ vendor: SP.vendors.find(x => x.id == w.nv) }).name;
      if (!w.col || w.col.maker != maker || w.col.material != w.nm) w.col = colorStart(maker, w.nm);
      w.step = 1.6;
    },
    savefil: spSaveFilament,
    amt: () => {
      if (v != 'w') return (w.amt = +v);
      w.amt = 'w';
      const f = SP.filaments.find(x => x.id == w.fil),
        e = f.spool_weight ?? spVen(f).empty_spool_weight;
      spKeypad(
        e != null ? 'Whole spool on the scale' : 'Grams of filament',
        e != null ? `The empty spool (${Math.round(e)} g) is subtracted.` : '',
        g => {
          w.weighed = g;
          draw();
        }
      );
    },
    loc: () => (w.loc = v),
    to3: () => (w.step = w.uid || !SP.agent ? 4 : 3),
    notag: () => Object.assign(w, { uid: null, step: 4 }),
    dupok: () => (w.dupOk = true),
    usedup2: () => {
      const uid = w.uid;
      SP.wiz = null;
      if (uid) return spLink(+v, uid, w.fmt);
      SP.sel = +v;
      spGo('spool');
      spAskNext(+v, `Using #${v}`);
    },
    save: () => spSaveSpool(false),
    savenext: () => spSaveSpool(true),
  };
  if (A[d.sp]) A[d.sp]();
  draw();
}
