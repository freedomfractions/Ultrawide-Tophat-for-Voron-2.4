// node test/docs.js   : checks that the guides and examples match the program.
const fs = require('fs'),
  path = require('path'),
  Conf = require('../app/config.js'),
  root = path.resolve(__dirname, '../..'),
  rd = p => fs.readFileSync(path.join(root, p), 'utf8');
let bad = 0;
const fail = m => {
  bad++;
  console.log('FAIL', m);
};
const src = rd('install/app/config.js'),
  pages = [
    'README.md',
    'install/README.md',
    'install/examples/README.md',
    ...fs
      .readdirSync(path.join(root, 'docs'))
      .filter(f => f.endsWith('.md'))
      .map(f => 'docs/' + f),
  ];
const CARDS = Conf.CARDS,
  KNOWN = {
    dashboard:
      'auto_layout hold_after_arranging layout_during_toolchange finished_minutes stop_hold accent hide',
    titles: CARDS.join(' '),
    console: 'keyboard keyboard_size',
    when: Object.keys(Conf.WHEN).join(' '),
    layout: 'cards',
    background: 'image clock behind_cards when_asleep awake_after_touch',
    spools: 'full_screen',
    temps: 'show graph graph_minutes',
    sensor: 'source quick',
    buttons: 'home level level_name',
    tune: 'part_fan',
    afc: 'load unload eject full_spool low_spool buffer_name buffer_full_sensor buffer_empty_sensor',
    cameras: 'show pictures_per_second slow_down slow_down_cpu slow_down_temp',
    macros: 'lock_while_printing allow_while_printing lock_while_paused allow_while_paused',
    macro_group: 'macros show_while',
    switch: 'on off state show',
    screen: 'moonraker api_key web settings_file controls rotation port engine output',
  };
for (const k in KNOWN) KNOWN[k] = KNOWN[k].split(' ');
const kind = h => h.trim().toLowerCase().split(/\s+/)[0];

// every name the program reads is in the list above, and the list is in the reference
const read = new Set(
    [...src.matchAll(/\b(?:d|t|b|a|m|o|[xlg]\.o|one\('\w+'\))\.([a-z]+(?:_[a-z]+)+)\b/g)].map(
      m => m[1]
    )
  ),
  all = new Set(Object.values(KNOWN).flat());
for (const k of read)
  if (!all.has(k)) fail(`config.js reads ${k}, which test/docs.js doesn't know`);
if (read.size < 15) fail('too few options found in config.js, has it changed?');
const ref = rd('docs/settings.md').split(/^## /m);
for (const k in KNOWN) {
  const s = ref.find(
    x =>
      x.startsWith(k == 'screen' ? 'screen.conf' : `[${k}`) &&
      !x.startsWith('[macros') == (k != 'macros')
  );
  if (!s) {
    fail(`settings.md has no part about [${k}]`);
    continue;
  }
  for (const o of KNOWN[k])
    if (!s.includes('`' + o + '`')) fail(`settings.md, [${k}]: ${o} is missing`);
}
for (const o of rd('install/server.py')
  .match(/DEFAULTS = dict\(([\s\S]*?)\)/)[1]
  .matchAll(/(\w+)=/g))
  if (!KNOWN.screen.includes(o[1])) fail(`server.py has ${o[1]}, which is not in the reference`);

// examples
function check(text, where, whole) {
  let sec = null;
  for (const l of text.split(/\r?\n/)) {
    if (/^\s*#/.test(l) || !l.trim()) continue;
    const h = l.match(/^\[([^\]]+)\]/);
    if (h) {
      sec = kind(h[1]);
      if (!KNOWN[sec]) fail(`${where}: no section [${h[1]}]`);
      continue;
    }
    const o = l.match(/^(\w+)\s*[:=]/);
    if (!o || !sec) fail(`${where}: can't read "${l}"`);
    else if (KNOWN[sec] && !KNOWN[sec].includes(o[1])) fail(`${where}: [${sec}] has no ${o[1]}`);
  }
  const w = Conf.parse(text).warn.filter(
    x => whole || !/no layout called|no sensor called/.test(x)
  );
  for (const x of w) fail(`${where}: ${x}`);
}
let blocks = 0;
for (const p of pages) {
  let n = 0;
  for (const m of rd(p).matchAll(/```ini\r?\n([\s\S]*?)```/g)) {
    n++;
    if (/\[gcode_macro|\[authorization/.test(m[1])) continue;
    blocks++;
    check(m[1], `${p}, example ${n}`);
  }
}
const ex = fs.readdirSync(path.join(root, 'install/examples')).filter(f => f.endsWith('.conf'));
for (const f of ex) {
  check(rd('install/examples/' + f), f, true);
  if (!rd('install/examples/README.md').includes(`(${f})`))
    fail(`${f} is not in the list of examples`);
}

// links and pictures
const slug = h =>
    h
      .trim()
      .toLowerCase()
      .replace(/[`*]/g, '')
      .replace(/[^\p{L}\p{N}\s_-]/gu, '')
      .replace(/ /g, '-'),
  heads = p =>
    [
      ...rd(p)
        .replace(/```[\s\S]*?```/g, '')
        .matchAll(/^#+ (.+)$/gm),
    ].map(m => slug(m[1]));
let links = 0;
const used = new Set();
for (const p of pages)
  for (const m of rd(p)
    .replace(/```[\s\S]*?```/g, '')
    .matchAll(/\]\(([^)]+)\)/g)) {
    if (/^https?:/.test(m[1])) continue;
    links++;
    const [f, a] = m[1].split('#'),
      t = f ? path.posix.normalize(path.posix.join(path.posix.dirname(p), f)) : p;
    if (!fs.existsSync(path.join(root, t))) {
      fail(`${p}: ${m[1]} doesn't exist`);
      continue;
    }
    if (a && !heads(t).includes(a)) fail(`${p}: no heading #${a} in ${t}`);
    if (/\.(png|jpg)$/.test(t)) used.add(path.basename(t));
  }
for (const f of fs.readdirSync(path.join(root, 'docs/images')))
  if (!used.has(f)) fail(`picture ${f} is not used`);

// install.sh: every option in the guide, and the other way round
const opts = s => new Set(s.match(/--[a-z][a-z-]+/g)),
  help = rd('install/install.sh')
    .split('\n')
    .filter(l => /^  --/.test(l))
    .map(l => l.trim().split(/\s/)[0]),
  guide = opts(rd('docs/install.md'));
for (const o of help) if (!guide.has(o)) fail(`install.md doesn't mention ${o}`);
// only made-up addresses in the guides
for (const p of pages)
  for (const m of rd(p).match(/\b\d{1,3}(?:\.\d{1,3}){3}\b|[\w.+-]+@[\w-]+\.\w+/g) || [])
    if (!/^(127\.0\.0\.1|192\.168\.1\.2[01])$/.test(m))
      fail(`${p}: ${m} looks like a real address`);
console.log(
  bad
    ? `${bad} FAILED`
    : `docs: ${blocks} examples, ${ex.length} files, ${links} links, ${read.size} options, all fine`
);
process.exit(bad ? 1 : 0);
