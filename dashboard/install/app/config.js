// dashboard.conf: read it, and change single values without touching comments or order.
const Conf = (() => {
  const CARDS = [
    'print',
    'temps',
    'afc',
    'cam',
    'macros',
    'move',
    'tune',
    'lights',
    'console',
    'spools',
  ];
  const WHEN = {
    idle: 'Idle',
    heating: 'Warming up',
    first_layer: 'First layer',
    printing: 'Printing',
    filament: 'Filament change',
    paused: 'Paused',
    finished: 'Finished',
    problem: 'Problem',
  };
  const HEAD = /^\s*\[([^\]]+)\]/,
    OPT = /^([A-Za-z0-9_]+)(\s*[:=]\s*)([^\r]*?)([^\S\r]+#[^\r]*|[^\S\r]*)(\r?)$/;
  const list = s =>
    (s || '')
      .split(',')
      .map(x => x.trim())
      .filter(Boolean);
  const yes = (s, d) => (s == null ? d : /^(yes|true|on|1)$/i.test(s));
  const num = (s, d, lo, hi) => {
    const n = parseFloat(s);
    return isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d;
  };
  function raw(text) {
    const out = [];
    let cur = null;
    text.split('\n').forEach((l, i) => {
      if (/^\s*#/.test(l)) return;
      const h = l.match(HEAD);
      if (h) {
        cur = { name: h[1].trim(), line: i, o: {} };
        out.push(cur);
        return;
      }
      const m = l.match(OPT);
      if (m && cur) cur.o[m[1].toLowerCase()] = m[3].trim();
      else if (l.trim()) out.push({ bad: i + 1, text: l.trim() });
    });
    return out;
  }
  function parse(text) {
    const s = raw(text),
      warn = s.filter(x => x.bad).map(x => `Line ${x.bad} not understood: ${x.text.slice(0, 40)}`),
      one = n => (s.find(x => x.name && x.name.toLowerCase() == n) || { o: {} }).o;
    const many = p =>
      s
        .filter(x => x.name && x.name.toLowerCase().startsWith(p + ' '))
        .map(x => ({ name: x.name.slice(p.length).trim(), o: x.o }));
    const d = one('dashboard'),
      t = one('temps'),
      w = one('when'),
      m = one('macros');
    const layouts = {};
    for (const l of many('layout')) {
      const c = [];
      for (const e of list(l.o.cards)) {
        const [k, ...more] = e.split(/\s+/);
        const key = k.toLowerCase(),
          n = more.find(x => /^\d/.test(x)),
          ex = more.some(x => /^expanded$/i.test(x));
        for (const x of more)
          if (!/^\d/.test(x) && !/^expanded$/i.test(x))
            warn.push(
              `Layout ${l.name}: ${k} ${x}? Only a width or the word expanded can follow a card`
            );
        if (key == 'none') continue;
        if (!CARDS.includes(key)) {
          warn.push(`Layout ${l.name}: no card called ${k}`);
          continue;
        }
        if (!c.some(x => x[0] == key))
          c.push(ex ? [key, num(n, 0, 0, 1480), true] : [key, num(n, 0, 0, 1480)]);
      }
      if (c.length || /^none$/i.test(l.o.cards || '')) layouts[l.name] = c;
      else warn.push(`Layout ${l.name} has no cards`);
    }
    if (!Object.keys(layouts).length)
      layouts.Printing = [
        ['print', 0],
        ['temps', 0],
        ['afc', 0],
        ['cam', 0],
      ];
    const find = n => Object.keys(layouts).find(k => k.toLowerCase() == String(n).toLowerCase());
    const when = {};
    for (const k in WHEN) {
      const v = w[k];
      if (!v || /^stay$/i.test(v)) {
        when[k] = null;
        continue;
      }
      when[k] = find(v) || null;
      if (!when[k]) warn.push(`${WHEN[k]}: no layout called ${v}`);
    }
    const sensors = many('sensor')
      .filter(x => x.o.source || (warn.push(`Sensor ${x.name} has no source`), 0))
      .map(x => ({
        name: x.name,
        source: x.o.source,
        quick: list(x.o.quick)
          .map(Number)
          .filter(n => n > 0),
      }));
    const off = v => /^(none|off)?$/i.test(v || ''),
      b = one('buttons'),
      a = one('afc'),
      cmd = (v, d) => (v == null ? d : off(v) ? '' : v);
    const titles = {};
    for (const [k, v] of Object.entries(one('titles')))
      if (!CARDS.includes(k)) warn.push(`Titles: no card called ${k}`);
      else if (v) titles[k] = v;
    const hide = list(off(d.hide) ? '' : d.hide)
      .map(x => x.toLowerCase())
      .filter(k => CARDS.includes(k) || (warn.push(`hide: no card called ${k}`), 0));
    const groups = many('macro_group').map(g => {
      const w = list(g.o.show_while || 'idle, printing, paused').map(x => x.toLowerCase()),
        sh = {
          showInStandby: w.includes('idle'),
          showInPrinting: w.includes('printing'),
          showInPause: w.includes('paused'),
        };
      for (const x of w)
        if (!['idle', 'printing', 'paused'].includes(x))
          warn.push(`Macro group ${g.name}: show_while can’t be ${x}`);
      return {
        name: g.name,
        ...sh,
        macros: list(g.o.macros).map((name, pos) => ({ name, pos, ...sh })),
      };
    });
    const pick = (v, what) =>
      list(v)
        .map(n => {
          const f = sensors.find(x => x.name.toLowerCase() == n.toLowerCase());
          if (!f) warn.push(`${what}: no sensor called ${n}`);
          return f && f.name;
        })
        .filter(Boolean);
    const accent = (d.accent || 'gray').toLowerCase().replace('grey', 'gray');
    if (!['gray', 'red', 'blue'].includes(accent))
      warn.push(`accent can’t be ${accent}, use gray, red or blue`);
    return {
      accent,
      warn,
      layouts,
      when,
      sensors,
      auto: yes(d.auto_layout, true),
      hold: num(d.hold_after_arranging, 60, 0, 3600),
      swap: yes(d.layout_during_toolchange, true),
      finished: num(d.finished_minutes, 20, 0, 1440),
      stopHold: num(d.stop_hold, 1, 0, 5),
      bg: /^(none)?$/i.test(one('background').image || '') ? '' : one('background').image,
      clock: yes(one('background').clock, true),
      rest: yes(one('background').when_asleep, true),
      awake: num(one('background').awake_after_touch, 300, 30, 3600),
      under: num(one('background').behind_cards, 0, 0, 100),
      show: pick(t.show, 'show'),
      graph: pick(t.graph, 'graph'),
      minutes: num(t.graph_minutes, 10, 1, 20),
      spool: num(one('afc').full_spool, 1000, 50, 10000),
      low: num(one('afc').low_spool, 100, 0, 5000),
      cams: list(one('cameras').show),
      camFps: num(one('cameras').pictures_per_second, 2, 0, 15),
      ease: {
        on: yes(one('cameras').slow_down, true),
        cpu: num(one('cameras').slow_down_cpu, 70, 20, 100),
        temp: num(one('cameras').slow_down_temp, 75, 50, 90),
      },
      spFull: yes(one('spools').full_screen, true),
      con: {
        side: /^left$/i.test(one('console').keyboard || '') ? 'left' : 'right',
        size: /^full$/i.test(one('console').keyboard_size || '') ? 'full' : 'half',
      },
      titles,
      hide,
      groups,
      home: cmd(b.home, 'G28'),
      level: cmd(b.level, null),
      levelName: b.level_name || '',
      fan: cmd(one('tune').part_fan, null),
      afc: {
        load: cmd(a.load, null),
        unload: cmd(a.unload, null),
        eject: cmd(a.eject, null),
        buffer: a.buffer_name || 'Buffer',
        full: a.buffer_full_sensor || '',
        empty: a.buffer_empty_sensor || '',
      },
      lockPrint: list(m.lock_while_printing),
      lockPause: list(m.lock_while_paused),
      okPrint: list(m.allow_while_printing),
      okPause: list(m.allow_while_paused),
      switches: many('switch')
        .map(x => ({
          name: x.name,
          on: x.o.on,
          off: x.o.off,
          state: x.o.state,
          show: yes(x.o.show, true),
        }))
        .filter(x => (x.on && x.off) || (warn.push(`Switch ${x.name} needs both on and off`), 0)),
    };
  }
  function set(text, section, key, value) {
    const nl = text.includes('\r\n') ? '\r\n' : '\n',
      a = text.split('\n');
    let s = -1,
      last = -1;
    for (let i = 0; i < a.length; i++) {
      const h = /^\s*#/.test(a[i]) ? null : a[i].match(HEAD);
      if (h) {
        if (s >= 0) break;
        if (h[1].trim().toLowerCase() == section.toLowerCase()) s = last = i;
        continue;
      }
      if (s < 0 || /^\s*#/.test(a[i])) continue;
      const m = a[i].match(OPT);
      if (m) {
        last = i;
        if (m[1].toLowerCase() == key) {
          const tail = m[4].trim() ? m[4] : '';
          a[i] = m[1] + m[2].replace(/\s*$/, ' ') + value + tail + m[5];
          return a.join('\n');
        }
      }
    }
    const cr = nl == '\r\n' ? '\r' : '';
    if (s >= 0) {
      a.splice(last + 1, 0, `${key}: ${value}${cr}`);
      return a.join('\n');
    }
    return text.replace(/\s*$/, '') + `${nl}${nl}[${section}]${nl}${key}: ${value}${nl}`;
  }
  // Gives a [sensor ...] or [switch ...] another name, also where the Temps card lists it.
  function rename(text, kind, from, to) {
    const low = s => s.trim().toLowerCase(),
      old = low(`${kind} ${from}`);
    let sec = '';
    return text
      .split('\n')
      .map(l => {
        if (/^\s*#/.test(l)) return l;
        const h = l.match(HEAD);
        if (h) {
          sec = low(h[1]).replace(/\s+/g, ' ');
          return sec == old ? l.replace(h[1], () => `${kind} ${to}`) : l;
        }
        const m = l.match(OPT);
        if (
          kind != 'sensor' ||
          sec != 'temps' ||
          !m ||
          !['show', 'graph'].includes(m[1].toLowerCase())
        )
          return l;
        return (
          m[1] +
          m[2] +
          list(m[3])
            .map(x => (low(x) == low(from) ? to : x))
            .join(', ') +
          m[4] +
          m[5]
        );
      })
      .join('\n');
  }
  const glob = (pats, name) =>
    pats.some(p =>
      new RegExp(
        '^' + p.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*') + '$',
        'i'
      ).test(name)
    );
  return { CARDS, WHEN, parse, set, rename, glob };
})();
if (typeof module != 'undefined') module.exports = Conf;
