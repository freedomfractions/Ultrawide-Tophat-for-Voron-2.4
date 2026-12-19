// The setup guide: asks the basics one by one, with today's settings filled in. It comes up by itself on a printer that has no
// settings file yet, and from Setup at any time. Nothing is written before Save, and then only the values that were changed,
// so comments, own layouts and everything else in the file stay as they are.
let offered = false; // asked once per start
function offerGuide() {
  if (popOn == 'welcome' && (printing() || paused())) return shut(); // someone started a print elsewhere: the cards matter more now
  if (
    offered ||
    onPrinter ||
    printer.ro ||
    popOn ||
    !live ||
    klippy != 'ready' ||
    !objects.length ||
    !klipperStatus.print_stats ||
    printing() ||
    paused() ||
    pointers.size ||
    hold
  )
    return;
  guide();
  popOn = 'welcome';
}
const gpop = (...a) => {
  pop(...a);
  popOn = 'guide';
}; // a tap beside it must not throw the answers away

const plural = (n, w, more = w + 's') => `${n} ${n == 1 ? w : more}`;
function found() {
  const l = lanes().length,
    f = [plural(prefs.sensors.length, 'temperature')];
  if (cams.length) f.push(plural(cams.length, 'camera'));
  if (prefs.switches.length)
    f.push(plural(prefs.switches.length, 'light, fan or pin', 'lights, fans and pins'));
  if (l) f.push(`AFC with ${plural(l, 'lane')}`);
  if (allMacros.length) f.push(plural(allMacros.length, 'macro'));
  return f.join(', ');
}

// A small keyboard, for names. Characters that mean something in the settings file can't be typed.
function keyboard(title, value, done) {
  let v = value,
    up = !value;
  const r = () =>
    gpop(
      920,
      `<div class="col"><div class="top"><span class="dim">${esc(title)}</span>` +
        `<b class="typed cut">${esc(v)}<i></i></b><button data-no="1" style="width:100px">Cancel</button>` +
        `<button data-ok="1" class="go" style="width:100px" ${v.trim() ? '' : 'disabled'}>OK</button>` +
        `</div><div class="kb">${['1234567890', 'qwertyuiop', 'asdfghjkl-', '⇧zxcvbnm ⌫']
          .map(q =>
            [...q]
              .map(
                c =>
                  `<button data-c="${c == ' ' ? 'space' : c}" class="${c == '⇧' && up ? 'on' : ''}">` +
                  `${c == ' ' ? 'space' : up ? c.toUpperCase() : c}</button>`
              )
              .join('')
          )
          .join('')}` +
        `</div></div>`,
      d => {
        if (d.no) return done(null);
        if (d.ok) return done(v.trim().replace(/\s+/g, ' '));
        if (d.c == '⇧') up = !up;
        else if (d.c == '⌫') {
          v = v.slice(0, -1);
          up = !v;
        } else if (v.length < 24) {
          v += d.c == 'space' ? ' ' : up ? d.c.toUpperCase() : d.c;
          up = d.c == 'space';
        }
        r();
      }
    );
  r();
}
function numberPad(title, value, max, done) {
  let v = '';
  const r = () =>
    gpop(
      430,
      `<div style="width:130px;display:flex;flex-direction:column;gap:6px"><b class="cut">${esc(title)}</b>` +
        `<div class="big" style="flex:1;padding-top:14px">${v || value || '–'}°</div>` +
        `${value ? '<button data-none="1">Remove</button>' : ''}<button data-no="1">Cancel</button>` +
        `</div><div id="pad">${[1, 2, 3, 4, 5, 6, 7, 8, 9, '⌫', 0, 'OK'].map(x => `<button data-n="${x}" ${x == 'OK' ? `class="go" ${+v ? '' : 'disabled'}` : ''}>${x}</button>`).join('')}` +
        `</div>`,
      d => {
        if (d.no) return done(null);
        if (d.none) return done(0);
        if (d.n == 'OK') return done(+v);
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

function guide() {
  offered = true;
  const lv = Detect.level(objects),
    was = () => ({
      show: [...prefs.show],
      graph: [...prefs.graph],
      quick: Object.fromEntries(prefs.sensors.map(s => [s.name, [...(s.quick || [])]])),
      sname: {},
      wname: {},
      cams: shownCams().map(c => c.name),
      fps: prefs.camFps,
      sw: prefs.switches.filter(x => !x.found && x.show).map(x => x.name),
      home: prefs.home,
      level: prefs.level ?? (lv ? lv[1] : ''),
      low: prefs.low,
      buffer: prefs.afc.buffer,
      swap: prefs.swap,
      stop: prefs.stopHold,
      ok: allMacros.filter(m => !lockP(m)),
      bg: prefs.bg,
      under: prefs.under,
      accent: prefs.accent,
      clock: prefs.clock,
      auto: prefs.auto,
      hide: [...prefs.hide],
    });
  const a = was(),
    b = was(),
    flip = (l, x) => (l.includes(x) ? l.splice(l.indexOf(x), 1) : l.push(x)),
    same = (x, y) => JSON.stringify(x) == JSON.stringify(y);
  const heaters = prefs.sensors.filter(
      s => target(s) != null && !/^temperature_fan /.test(s.source)
    ),
    sname = n => b.sname[n] || n,
    wname = n => b.wname[n] || n;
  const opt = (k, v, label) =>
      `<button data-k="${k}" data-v="${esc(v)}" class="cut ${String(b[k]) == String(v) ? 'on' : ''}">` +
      `${esc(label)}</button>`,
    line = (label, x) => `<div class="gl"><span>${label}</span>${x}</div>`,
    yn = (k, y = 'Yes', n = 'No') => opt(k, true, y) + opt(k, false, n);
  const like = re => allMacros.filter(m => re.test(m) && !/^_/.test(m)).slice(0, 3),
    cmds = (k, first, re) => {
      const o = [
        ...new Set([
          ...first.filter(Boolean),
          ...(b[k] ? [b[k]] : []),
          ...(a[k] ? [a[k]] : []),
          ...like(re),
        ]),
      ].slice(0, 5);
      return o.map(c => opt(k, c, c)).join('') + opt(k, '', 'None');
    };
  const name = (kind, n, x) =>
    `<button class="file" data-name="${kind}" data-n="${esc(n)}" style="flex:1">` +
    `<span class="cut">${esc(x)}</span><small>rename</small></button>`;
  const steps = [
    {
      t: 'Temperatures',
      x: 'Pick what the Temps card shows as a number, and what it draws as a line.',
      h: () =>
        `<div class="grid2">${prefs.sensors
          .map(
            s =>
              `<div class="row">${name('sname', s.name, sname(s.name))}<button data-l="show" data-n="${esc(s.name)}" class="${b.show.includes(s.name) ? 'on' : ''}">Show</button>` +
              `<button data-l="graph" data-n="${esc(s.name)}" class="${b.graph.includes(s.name) ? 'on' : ''}" ${colour(s.name) ? '' : 'disabled'}>Graph</button>` +
              `</div>`
          )
          .join('')}` + `</div>`,
    },
    heaters.length && {
      t: 'One-tap temperatures',
      x: 'Up to three buttons next to the keypad, for what you print most.',
      h: () =>
        heaters
          .map(s =>
            line(
              esc(sname(s.name)),
              [0, 1, 2]
                .map(
                  i =>
                    `<button data-q="${i}" data-n="${esc(s.name)}">${b.quick[s.name][i] ? b.quick[s.name][i] + '°' : 'Not set'}` +
                    `</button>`
                )
                .join('')
            )
          )
          .join(''),
    },
    cams.length && {
      t: 'Cameras',
      x: 'The first one you pick is shown first. With more than one, the card gets a Switch button.',
      h: () =>
        `<div class="grid2">${cams
          .map(c => {
            const i = b.cams.indexOf(c.name);
            return (
              `<button class="file ${i >= 0 ? 'on' : ''}" data-l="cams" data-n="${esc(c.name)}">` +
              `<span class="cut">${esc(c.name)}</span><b class="${i >= 0 ? '' : 'dim'}">` +
              `${i < 0 ? 'Off' : i ? 'On' : 'First'}</b>` +
              `</button>`
            );
          })
          .join('')}` +
        `</div>${line(
          'Pictures per second',
          [
            [1, '1'],
            [2, '2'],
            [5, '5'],
            [0, 'Full video'],
          ]
            .map(([v, l]) => opt('fps', v, l))
            .join('')
        )}`,
    },
    prefs.switches.length && {
      t: 'Lights and fans',
      x: 'What the Lights card can switch. A pin can be anything, so only show one if you know what it does.',
      h: () =>
        `<div class="grid2">${prefs.switches
          .map(
            s =>
              `<div class="row">${name('wname', s.name, wname(s.name))}<button data-l="sw" data-n="${esc(s.name)}" class="${b.sw.includes(s.name) ? 'on' : ''}" style="width:100px">` +
              `${b.sw.includes(s.name) ? 'Shown' : 'Show'}</button>` +
              `</div>`
          )
          .join('')}` + `</div>`,
    },
    {
      t: 'Home and level',
      x: 'What the two big buttons on the Move card run.',
      h: () =>
        line('Home', cmds('home', ['G28'], /home|g28|g32/i)) +
        line('Level', cmds('level', [lv && lv[1]], /level|qgl|tilt|g32|bed_mesh/i)),
    },
    objects.includes('AFC') && {
      t: 'Filament changer',
      x: 'The filament path comes up by itself while a lane loads or unloads.',
      h: () =>
        line('Also during a print', yn('swap')) +
        line(
          'Warn when a spool has less than',
          [50, 100, 150, 200].map(v => opt('low', v, v + ' g')).join('')
        ) +
        line('Name of the buffer', `<button data-name="buffer">${esc(b.buffer)}</button>`),
    },
    {
      t: 'Safety',
      x: 'How long STOP must be held, and which macros you may start while a print is running. Only allow macros that never move the toolhead.',
      h: () =>
        line(
          'STOP',
          [
            [0, 'Tap'],
            [0.5, '½ second'],
            [1, '1 second'],
            [2, '2 seconds'],
          ]
            .map(([v, l]) => opt('stop', v, l))
            .join('')
        ) +
        (allMacros.length
          ? `<div class="gh">Allowed while printing</div><div class="grid4">${allMacros
              .map(
                m =>
                  `<button data-l="ok" data-n="${esc(m)}" class="cut ${b.ok.includes(m) ? 'on' : ''}" ${
                    Conf.glob(
                      prefs.okPrint.filter(p => p.includes('*')),
                      m
                    )
                      ? 'disabled'
                      : ''
                  }>` + `${esc(nice(m))}</button>`
              )
              .join('')}` + `</div>`
          : ''),
    },
    {
      t: 'Looks',
      x: 'Your own pictures show up here once they are next to printer.cfg.',
      h: () =>
        `<div class="grid4 six">${picList()
          .map(
            n =>
              `<button class="bgb ${n == b.bg ? 'on' : ''}" data-k="bg" data-v="${esc(n)}">` +
              `${n ? `<img src="${esc(picUrl(n))}" alt="" loading="lazy">` : '<i></i>'}` +
              `<span class="cut">${BUILTIN[n] || (n ? esc(n.replace(/^.*\//, '').replace(/\.\w+$/, '')) : 'Hexagons')}` +
              `</span>` +
              `</button>`
          )
          .join('')}` +
        `</div>${line('Picture behind the cards', UNDER.map(([v, l]) => opt('under', v, l)).join(''))}${line('Selected buttons', ['grey', 'red', 'blue'].map(v => opt('accent', v, v)).join(''))}${line('Clock when no cards are open', yn('clock'))}`,
    },
    {
      t: 'Cards',
      x: 'Cards you turn off here never show up. Auto switches the cards by itself when the printer starts, pauses or finishes.',
      h: () =>
        `<div class="grid4">${Object.keys(CARD_SIZES)
          .filter(k => !objects.length || !has[k] || has[k]() || b.hide.includes(k))
          .map(
            k =>
              `<button data-l="hide" data-n="${k}" class="${b.hide.includes(k) ? '' : 'on'}">${esc(title(k))}</button>`
          )
          .join('')}` + `</div>${line('Start in Auto', yn('auto'))}`,
    },
  ].filter(Boolean);
  // what Save writes, and the same in words
  const diff = () => {
    const w = [],
      c = [],
      add = (t, ...x) => {
        w.push(t);
        c.push(...x);
      },
      sen = n => (sensor(n).found ? [[`sensor ${n}`, 'source', sensor(n).source]] : []),
      ord = l => prefs.sensors.map(s => s.name).filter(n => l.includes(n));
    const ns = n => b.sname[n] || n;
    for (const [k, t] of [
      ['show', 'Temps card'],
      ['graph', 'Graph'],
    ])
      if (!same(ord(a[k]), ord(b[k])))
        add(`${t}: ${ord(b[k]).map(ns).join(', ') || 'nothing'}`, ...ord(b[k]).flatMap(sen), [
          'temps',
          k,
          ord(b[k]).join(', '),
        ]);
    for (const s of heaters)
      if (!same(a.quick[s.name], b.quick[s.name]))
        add(
          `${ns(s.name)}: ${b.quick[s.name].map(x => x + '°').join(', ') || 'no one-tap temperatures'}`,
          ...sen(s.name),
          [`sensor ${s.name}`, 'quick', b.quick[s.name].join(', ')]
        );
    if (!same(a.cams, b.cams))
      add(`Cameras: ${b.cams.join(', ') || 'none'}`, ['cameras', 'show', b.cams.join(', ')]);
    if (+a.fps != +b.fps)
      add(`Camera: ${+b.fps ? b.fps + ' pictures per second' : 'full video'}`, [
        'cameras',
        'pictures_per_second',
        b.fps,
      ]);
    for (const x of prefs.switches) {
      const i = a.sw.includes(x.name),
        o = b.sw.includes(x.name),
        n = `switch ${x.name}`;
      if (i != o)
        add(
          `${wname(x.name)}: ${o ? 'shown' : 'not shown'}`,
          ...(x.found
            ? [
                [n, 'on', x.on],
                [n, 'off', x.off],
                [n, 'state', x.state],
              ]
            : [[n, 'show', o ? 'yes' : 'no']])
        );
    }
    if (a.home != b.home)
      add(`Home: ${b.home || 'no button'}`, ['buttons', 'home', b.home || 'none']);
    if (a.level != b.level)
      add(
        `Level: ${b.level || 'no button'}`,
        ['buttons', 'level', b.level || 'none'],
        ...(b.level && !prefs.levelName
          ? [['buttons', 'level_name', lv && lv[1] == b.level ? lv[0] : 'Level']]
          : [])
      );
    if (String(a.swap) != String(b.swap))
      add(`Loads and unloads during a print: ${String(b.swap) == 'true' ? 'shown' : 'not shown'}`, [
        'dashboard',
        'layout_during_toolchange',
        String(b.swap) == 'true' ? 'yes' : 'no',
      ]);
    if (+a.low != +b.low) add(`Low spool: under ${b.low} g`, ['afc', 'low_spool', b.low]);
    if (a.buffer != b.buffer) add(`Buffer: ${b.buffer}`, ['afc', 'buffer_name', b.buffer]);
    if (+a.stop != +b.stop)
      add(`STOP: ${+b.stop ? `hold ${b.stop} s` : 'a single tap'}`, [
        'dashboard',
        'stop_hold',
        b.stop,
      ]);
    const on = b.ok.filter(m => !a.ok.includes(m)),
      no = a.ok.filter(m => !b.ok.includes(m));
    if (on.length || no.length) {
      if (on.length) w.push(`Allowed while printing: ${on.map(nice).join(', ')}`);
      if (no.length) w.push(`Locked while printing: ${no.map(nice).join(', ')}`);
      const ex = l => m => l.some(x => x.toLowerCase() == m.toLowerCase()),
        ok = prefs.okPrint.filter(m => !ex(no)(m)),
        lock = [...prefs.lockPrint];
      for (const m of no) if (!Conf.glob(lock, m)) lock.push(m);
      c.push(['macros', 'allow_while_printing', [...ok, ...on].join(', ')]);
      if (lock.length != prefs.lockPrint.length)
        c.push(['macros', 'lock_while_printing', lock.join(', ')]);
    }
    if (a.bg != b.bg)
      add(`Background: ${BUILTIN[b.bg] || b.bg || 'hexagons'}`, [
        'background',
        'image',
        b.bg || 'none',
      ]);
    if (+a.under != +b.under)
      add(`Picture behind the cards: ${(UNDER.find(x => x[0] == +b.under) || [0, b.under])[1]}`, [
        'background',
        'behind_cards',
        b.under,
      ]);
    if (a.accent != b.accent)
      add(`Selected buttons: ${b.accent}`, ['dashboard', 'accent', b.accent]);
    if (String(a.clock) != String(b.clock))
      add(`Clock: ${String(b.clock) == 'true' ? 'on' : 'off'}`, [
        'background',
        'clock',
        String(b.clock) == 'true' ? 'yes' : 'no',
      ]);
    if (!same([...a.hide].sort(), [...b.hide].sort()))
      add(
        b.hide.length ? `Never shown: ${b.hide.map(title).join(', ')}` : 'All cards can be shown',
        ['dashboard', 'hide', b.hide.join(', ') || 'none']
      );
    if (String(a.auto) != String(b.auto))
      add(`Start in Auto: ${String(b.auto) == 'true' ? 'yes' : 'no'}`, [
        'dashboard',
        'auto_layout',
        String(b.auto) == 'true' ? 'yes' : 'no',
      ]);
    for (const [kind, k] of [
      ['sensor', 'sname'],
      ['switch', 'wname'],
    ])
      for (const n in b[k])
        if (b[k][n] != n) {
          const x = (kind == 'sensor' ? prefs.sensors : prefs.switches).find(q => q.name == n);
          add(
            `${n} is now called ${b[k][n]}`,
            ...(x.found
              ? kind == 'sensor'
                ? sen(n)
                : [
                    [`switch ${n}`, 'on', x.on],
                    [`switch ${n}`, 'off', x.off],
                    [`switch ${n}`, 'state', x.state],
                    ...(b.sw.includes(n) ? [] : [[`switch ${n}`, 'show', 'no']]),
                  ]
              : []),
            t => Conf.rename(t, kind, n, b[k][n])
          );
        }
    return { w, c };
  };
  const bar = (l, x = '') => `<div class="r gb">${l}${x}</div>`;
  const welcome = () =>
    gpop(
      760,
      `<div class="col"><div class="top"><b style="font-size:20px">${onPrinter ? 'Setup guide' : 'Welcome'}</b>` +
        `</div><div style="flex:1;padding:4px 6px;font-size:17px"><p style="margin:0 0 10px">` +
        `${onPrinter ? 'A few questions, with your current settings filled in. Nothing changes until you tap Save at the end. Your own layouts and comments stay.' : `This printer has: ${esc(found())}.`}` +
        `</p>${onPrinter ? '' : '<p style="margin:0">Everything already works with the names Klipper uses. Answer a few questions to make it yours, or start right away. You can come back any time: Setup, About.</p>'}` +
        `</div>${bar(
          `<button data-x="1">${onPrinter ? 'Close' : 'Not now'}</button>${onPrinter ? '' : '<button data-asis="1">Use it as it is</button>'}` +
            `<button data-go="0" class="go">Start</button>`
        )}` +
        `</div>`,
      async d => {
        if (d.asis) {
          if (await save([])) say(`Saved as ${FILE}`);
          return shut();
        }
        if (d.go) step(0);
      }
    );
  function step(i, keep) {
    if (i < 0) return welcome();
    if (i >= steps.length) return end();
    const s = steps[i],
      o = $('#pop .scroll'),
      y = keep && o ? o.scrollTop : keep === undefined ? 0 : keep;
    gpop(
      920,
      `<div class="col"><div class="top"><b style="flex:none;font-size:19px;padding-right:8px">${esc(s.t)}</b>` +
        `<span class="dim" style="flex:1;font-size:14px;line-height:1.2">${esc(s.x)}</span>` +
        `<span class="dim">${i + 1} of ${steps.length}</span></div>` +
        `<div class="scroll guide">${s.h()}</div>${bar(
          `<button data-quit="1">Close</button><button data-go="${i - 1}">Back</button>` +
            `<button data-go="${i + 1}" class="go">Next</button>`
        )}` +
        `</div>`,
      d => {
        const top = $('#pop .scroll').scrollTop,
          back = () => step(i, top);
        if (d.quit) return diff().w.length ? end() : shut();
        if (d.go != null) return step(+d.go);
        if (d.l) {
          flip(b[d.l], d.n);
          return step(i, true);
        }
        if (d.q != null) {
          const q = b.quick[d.n],
            h = sensor(d.n);
          return numberPad(sname(d.n), q[d.q], (heatMax[h.source.toLowerCase()] || 125) - 5, v => {
            if (v) q[Math.min(+d.q, q.length)] = v;
            else if (v === 0) q.splice(+d.q, 1);
            back();
          });
        }
        if (d.name == 'buffer')
          return keyboard('Name of the buffer', b.buffer, v => {
            if (v) b.buffer = v;
            back();
          });
        if (d.name) {
          const all =
              d.name == 'sname'
                ? prefs.sensors.map(s => [s.name, sname(s.name)])
                : prefs.switches.map(s => [s.name, wname(s.name)]),
            cur = b[d.name][d.n] || d.n;
          return keyboard('New name', cur, v => {
            if (
              v &&
              all.some(
                ([o, n]) =>
                  o != d.n &&
                  (n.toLowerCase() == v.toLowerCase() || o.toLowerCase() == v.toLowerCase())
              )
            )
              say(`There already is a ${v}`, 1);
            else if (v) {
              if (v == d.n) delete b[d.name][d.n];
              else b[d.name][d.n] = v;
            }
            back();
          });
        }
        if (d.k) {
          b[d.k] = d.v;
          return step(i, true);
        }
      }
    );
    $('#pop .scroll').scrollTop = y;
  }
  function end() {
    const { w, c } = diff();
    gpop(
      760,
      `<div class="col"><div class="top"><b style="font-size:20px">${w.length ? 'This is what changes' : onPrinter ? 'Nothing to change' : 'Ready'}` +
        `</b>` +
        `</div><div class="scroll" style="font-size:16px;padding:2px 6px">${
          w.map(x => `<p style="margin:0 0 6px">${esc(x)}</p>`).join('') ||
          `<p style="margin:0">${onPrinter ? 'Your settings are already like this.' : 'Everything stays as it was found.'}` +
            `</p>`
        }` +
        `</div>${bar(
          `<button data-x="1">${w.length ? 'Throw away' : 'Close'}</button><button data-go="1">Back</button>` +
            `${w.length || !onPrinter ? '<button data-save="1" class="go">Save</button>' : ''}`
        )}` +
        `</div>`,
      async d => {
        if (d.go) return step(steps.length - 1);
        if (d.save && (await save(c))) {
          applied = null;
          arranged = 0;
          say(`Saved to ${FILE}`);
          shut();
        }
      }
    );
  }
  welcome();
}
