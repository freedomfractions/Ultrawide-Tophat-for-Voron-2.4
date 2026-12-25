// Filament colors on the Spools card: plain colors and their shades, the maker's own colors from Spoolman's catalog,
// and the page that picks one. That page is a step of a new filament, and "Change color" on a spool.
const COLORS = [
  ['Black', '000000'],
  ['White', 'FFFFFF'],
  ['Gray', '8C8C8C'],
  ['Red', 'E42424'],
  ['Orange', 'F07A1E'],
  ['Yellow', 'F2C618'],
  ['Green', '2EA043'],
  ['Teal', '049DB3'],
  ['Blue', '1F6FEB'],
  ['Purple', '7B3FE4'],
  ['Pink', 'E24D8B'],
  ['Brown', '6B4226'],
  ['Natural', 'E8E2D0'],
  ['Clear', 'C9D6D6'],
];
// Dark to light: [name, color, other names for it]
const GRAYS = [
  ['Black', '000000', []],
  ['Charcoal', '2B2B2B', ['Black', 'Anthracite']],
  ['Dark Gray', '4A4A4A', ['Gray', 'Graphite']],
  ['Gray', '8C8C8C', []],
  ['Light Gray', 'B8B8B8', ['Gray', 'Silver']],
  ['Pale Gray', 'DCDCDC', ['White', 'Silver']],
  ['White', 'FFFFFF', []],
];
const RAMPS = {
  Black: GRAYS,
  Gray: GRAYS,
  White: GRAYS,
  Natural: [
    ['Tan', 'C2A878', ['Natural', 'Sand']],
    ['Beige', 'D9C7A3', ['Natural', 'Sand']],
    ['Natural', 'E8E2D0', []],
    ['Ivory', 'F4F0E2', ['Natural', 'Cream']],
  ],
  Clear: [
    ['Smoke', '8A9496', ['Clear Gray', 'Clear']],
    ['Clear', 'C9D6D6', ['Transparent']],
    ['Frosted', 'E3ECEC', ['Clear', 'Transparent']],
  ],
};
const ALSO = {
  Red: ['Maroon', 'Coral'],
  Orange: ['Rust', 'Peach'],
  Yellow: ['Gold', 'Lemon'],
  Green: ['Forest Green', 'Mint'],
  Teal: ['Petrol', 'Aqua'],
  Blue: ['Navy', 'Sky Blue'],
  Purple: ['Plum', 'Lavender'],
  Pink: ['Magenta', 'Rose'],
  Brown: ['Chocolate', 'Caramel'],
};
const SHADES = [
  ['Very Dark', 0, 0.7],
  ['Dark', 0, 0.48],
  ['Deep', 0, 0.24],
  ['', 0, 0],
  ['Light', 255, 0.3],
  ['Pale', 255, 0.55],
  ['Very Pale', 255, 0.8],
];
function shades(family) {
  return (RAMPS[family] ||= SHADES.map(([word, to, k], i) => [
    `${word} ${family}`.trim(),
    COLORS.find(c => c[0] == family)[1].replace(/../g, h =>
      Math.round(parseInt(h, 16) * (1 - k) + to * k)
        .toString(16)
        .padStart(2, '0')
        .toUpperCase()
    ),
    i == 3 ? [] : [family, ALSO[family][i < 3 ? 0 : 1]],
  ]));
}
// How different two colors look (CIE76): below 23 or so they could be two makes of the same color. Plain RGB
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
// The plain color and shade a color comes closest to: {family, shade, name, names}. Never Clear: a color can't say that.
function colorLike(hex) {
  let best = null;
  for (const [family] of COLORS.filter(c => c[0] != 'Clear'))
    shades(family).forEach(([name, h, more], shade) => {
      const d = colorDiff('#' + hex, '#' + h);
      if (!best || d < best.d) best = { d, family, shade, name, names: [name, ...more] };
    });
  // Black, Gray and White share their shades
  if (RAMPS[best.family] == GRAYS)
    best.family = best.shade < 2 ? 'Black' : best.shade > 4 ? 'White' : 'Gray';
  return best;
}

// ---------- the maker's colors, from the catalog Spoolman carries (SpoolmanDB)
const makerKey = s =>
  (s || '')
    .toLowerCase()
    .replace(/\b(3d|filaments?|inc|llc|gmbh|official)\b/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
const isMaterial = (m, want) =>
  (m || '').toUpperCase().startsWith(want.toUpperCase()) && !/^[a-z]/i.test(m.slice(want.length));
const american = s =>
  s
    .replace(/[™®©]/g, '')
    .replace(/\bgr(e)y(ish)?\b/gi, (w, e) => w.replace(/e/i, e == 'E' ? 'A' : 'a'))
    .replace(/colour/g, 'color')
    .replace(/Colour/g, 'Color')
    .replace(/\s+/g, ' ')
    .trim();
const hex6 = h => (/^[0-9a-f]{6}([0-9a-f]{2})?$/i.test(h || '') ? h.slice(0, 6).toUpperCase() : '');
const FAMILIES = ['Black', 'Gray', 'White', ...COLORS.map(c => c[0]).slice(3)];
// rows of the catalog -> the colors this maker sells in this material: one of each, for 1.75 mm, like next to like
function makerColors(rows, maker, material) {
  const want = makerKey(maker).replace(/ /g, ''),
    of = r => makerKey(r.manufacturer).replace(/ /g, '');
  if (!want) return [];
  // "Bambu" is Bambu Lab, if no maker is called just that
  const all = [...new Set(rows.map(of))],
    near = all.filter(
      m => Math.min(m.length, want.length) > 3 && (m.startsWith(want) || want.startsWith(m))
    ),
    name = all.includes(want) ? want : near.length == 1 ? near[0] : null;
  const got = new Map();
  for (const r of rows) {
    if (of(r) != name || r.diameter != 1.75 || !isMaterial(r.material, material)) continue;
    const hexes = (r.color_hexes || []).map(hex6).filter(Boolean),
      hex = hexes[0] || hex6(r.color_hex);
    if (!hex) continue;
    const c = {
        id: r.id,
        name: american(r.name),
        hex,
        hexes: hexes.length > 1 ? hexes : null,
        along: hexes.length > 1 ? r.multi_color_direction || 'coaxial' : null,
        material: r.material,
        density: r.density,
        weight: r.weight,
        spool: r.spool_weight,
        nozzle: r.extruder_temp,
        bed: r.bed_temp,
      },
      k = [c.name, c.material, hexes.join() || hex].join('|');
    if (!got.has(k) || (c.weight == 1000 && got.get(k).weight != 1000)) got.set(k, c);
  }
  const list = [...got.values()];
  // "PolyLite Black", "PolyLite Red", ...: what they all start with is not worth the room
  const words = list.map(c => c.name.split(' '));
  let same = 0;
  while (list.length > 1 && words.every(w => w.length > same + 1 && w[same] == words[0][same]))
    same++;
  for (const [i, c] of list.entries()) {
    c.short = words[i].slice(same).join(' ');
    // An off-white the maker calls white is white; the color itself decides when the name says none, or two
    const said = COLORS.map(x => x[0]).filter(n => new RegExp(`\\b${n}\\b`, 'i').test(c.name));
    c.family = said.length == 1 ? said[0] : colorLike(c.hex).family;
    const light = [0.3, 0.59, 0.11].reduce(
      (s, k, j) => s + k * parseInt(c.hex.substr(2 * j, 2), 16),
      0
    );
    c.at = FAMILIES.indexOf(c.family) * 1000 + light;
  }
  return list.sort((a, b) => a.at - b.at || a.name.localeCompare(b.name));
}
if (typeof module != 'undefined')
  module.exports = {
    COLORS,
    shades,
    colorDiff,
    colorLike,
    makerKey,
    isMaterial,
    american,
    makerColors,
  };

const CAT = new Map(); // 'maker|material' -> {at, list}
function catalog(maker, material) {
  const k = maker + '|' + material,
    had = CAT.get(k);
  if (had && (!had.list || Date.now() - had.at < (had.failed ? 60000 : 864e5))) return had;
  const c = { at: Date.now(), list: makerKey(maker) && material ? null : [] };
  CAT.set(k, c);
  if (c.list) return c;
  (async () => {
    const rows = [],
      q = encodeURIComponent(`${makerKey(maker)} ${material}`);
    try {
      // A hundred at a time: that is the most Spoolman gives
      for (let o = 0; o < 2000; o += 100) {
        const r = await sm(
          'GET',
          '/external/filament/search',
          null,
          `query=${q}&limit=100&offset=${o}`
        );
        rows.push(...(r || []));
        if (!r || r.length < 100) break;
      }
    } catch {
      c.failed = true; // an older Spoolman, or no catalog: the plain colors are there
    }
    c.list = makerColors(rows, maker, material);
    draw();
  })();
  return c;
}

// ---------- the page. c: {maker, material, tab, family, hex, hexes, along, name, cat, base}
const colorStart = (maker, material, more) => ({
  maker,
  material,
  tab: '',
  family: '',
  hex: '',
  name: '',
  ...more,
});
const swatch = (hex, hexes) =>
  hexes ? `linear-gradient(90deg, ${hexes.map(h => '#' + h).join(', ')})` : '#' + hex;
function colorSet(c, hex, name, cat) {
  Object.assign(c, {
    hex,
    name,
    cat: cat || null,
    hexes: (cat && cat.hexes) || null,
    along: (cat && cat.along) || null,
  });
}
// "Dark Gray" + ABS; a name that has the material in it already stays as it is
const colorName = (c, material) =>
  c.name.toUpperCase().includes(material.toUpperCase()) ? c.name : `${c.name} ${material}`;
function colorPage(c, foot, title) {
  const cat = catalog(c.maker, c.material),
    list = cat.list || [],
    own = c.tab ? c.tab == 'own' : cat.list && !list.length,
    chip = (act, v, l, on) =>
      `<button class="sp-chip ${on ? 'on' : ''}" data-sp="${act}" data-v="${esc(v)}">${l}</button>`;
  const dot = (act, v, hex, on, label) =>
    `<button class="sp-dot ${on ? 'on' : ''}" style="--c:#${hex}" data-sp="${act}" data-v="${esc(v)}" aria-label="${esc(label)}"></button>`;
  const many = !own && list.length > 30,
    has = new Set(list.map(x => x.family));
  const tabs =
    cat.list && !list.length
      ? `<small class="dim">${makerKey(c.maker) && c.material ? `Spoolman has no list of ${esc(c.maker)} ${esc(c.material)} colors. ` : ''}Pick the closest color, then its shade.</small>`
      : `<div class="sp-bar">${chip('ctab', 'maker', `${esc(c.maker)}${list.length ? ` <em>${list.length}</em>` : ''}`, !own)}` +
        `${chip('ctab', 'own', '<i class="sp-wheel"></i>Custom', own)}` +
        `${
          many
            ? `<i></i>${chip('cfam', '', 'All', !c.family)}${FAMILIES.filter(n => has.has(n))
                .map(n => dot('cfam', n, COLORS.find(x => x[0] == n)[1], c.family == n, n))
                .join('')}`
            : ''
        }</div>`;
  let body;
  if (!own) {
    body = cat.list
      ? `<div class="scroll sp-cols" data-list="colors ${esc(c.maker + c.material + c.family)}">${list
          .filter(x => !many || !c.family || x.family == c.family)
          .map(
            x =>
              `<button class="${c.cat && c.cat.id == x.id ? 'on' : ''}" data-sp="ccat" data-v="${esc(x.id)}"><i class="sp-sw" style="--c:${swatch(x.hex, x.hexes)}"></i>` +
              `<span>${esc(x.short)}${x.material.toUpperCase() == c.material.toUpperCase() ? '' : ` <small>${esc(x.material)}</small>`}</span></button>`
          )
          .join('')}</div>`
      : `<div class="empty">Reading ${esc(c.maker)}'s colors…</div>`;
  } else {
    const like = c.hex ? colorLike(c.hex) : null,
      base = like && (c.base || like.family),
      at = like && shades(base).find(x => x[1] == c.hex),
      names = like ? (at ? [at[0], ...at[2]] : [...like.names]) : [];
    if (like && c.name && !names.includes(c.name)) names.push(c.name);
    body =
      `<div class="sp-own"><small>Color</small><div>${COLORS.map(([n, h]) => dot('cbase', n, h, base == n, n)).join('')}` +
      `<button class="sp-chip" data-sp="chex">Hex code</button></div>` +
      (like
        ? `<small>Shade</small><div class="sp-shades">${shades(base)
            .map(
              ([n, h]) =>
                `<button class="${h == c.hex ? 'on' : ''}" style="--c:#${h}" data-sp="cshade" data-v="${h}" aria-label="${n}"></button>`
            )
            .join(
              ''
            )}</div><small>Name</small><div>${names.map(n => chip('cname', n, esc(n), n == c.name)).join('')}</div>`
        : '') +
      `</div>`;
  }
  return `${tabs}${body}<div class="sp-foot">${
    c.hex
      ? `<i class="sp-sw" style="--c:${swatch(c.hex, c.hexes)}"></i><span><b>${esc(title || colorName(c, (c.cat && c.cat.material) || c.material))}</b><small>${(c.hexes || [c.hex]).map(h => '#' + h).join(' ')}</small></span>`
      : '<span class="dim">Pick a color</span>'
  }${foot}</div>`;
}
// What a tap on the page does
const COLOR_TAPS = {
  ctab: (c, v) => (c.tab = v),
  cfam: (c, v) => (c.family = v),
  ccat: (c, v) => {
    const x = catalog(c.maker, c.material).list.find(x => x.id == v);
    c.base = null;
    if (x) colorSet(c, x.hex, x.name, x);
  },
  cbase: (c, v) => {
    c.base = v;
    colorSet(c, COLORS.find(x => x[0] == v)[1], v);
  },
  cshade: (c, v) => {
    const l = colorLike(v);
    if (!c.base || RAMPS[c.base] == GRAYS) c.base = l.family;
    colorSet(c, v, shades(c.base).find(x => x[1] == v)[0]);
  },
  cname: (c, v) => (c.name = v),
  chex: c =>
    colorPad(c.hex, hex => {
      c.base = null;
      colorSet(c, hex, colorLike(hex).name);
      draw();
    }),
};
function colorPad(was, done) {
  let v = '';
  const r = () => {
    pop(
      640,
      `<div style="width:150px;display:flex;flex-direction:column;gap:6px"><b>Hex code</b>` +
        `<div class="sp-hex" style="--c:#${v.length == 6 ? v : was || '2A343B'}"></div><div class="big">#${v || '–'}</div>` +
        `<small class="dim">Often on the maker's page</small><button data-x="1" style="margin-top:auto">Cancel</button></div><div id="pad" class="hexpad">${[
          ...'123ABC456DEF7890',
          '⌫',
          'Set',
        ]
          .map(
            x =>
              `<button data-n="${x}" ${x == 'Set' ? `class="go" ${v.length == 6 ? '' : 'disabled'}` : ''}>${x}</button>`
          )
          .join('')}</div>`,
      d => {
        if (d.n == 'Set') {
          shut();
          return done(v);
        }
        if (d.n == '⌫') v = v.slice(0, -1);
        else if (d.n != null && v.length < 6) v += d.n;
        r();
      }
    );
    popOn = 'spools';
  };
  r();
}
// How Spoolman keeps a color: one, or several with how they run
const colorBody = c =>
  c.hexes
    ? { color_hex: null, multi_color_hexes: c.hexes.join(), multi_color_direction: c.along }
    : { color_hex: c.hex, multi_color_hexes: null, multi_color_direction: null };
