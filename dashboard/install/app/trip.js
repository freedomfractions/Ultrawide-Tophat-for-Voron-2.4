// Where the tip of the filament is while AFC moves it, and the best guess when something went wrong.
// There are only a few switches on the way. Between two of them the tip is worked out from AFC's own lengths and speeds, so it is
// right again as soon as those are calibrated. The switches have the last word: the tip waits just short of the next one.
// Only the short bit between the extruder's two switches has no length in AFC, so its time is remembered from the last load.
const Trip = (() => {
  const UNCALIBRATED = [900, 1725]; // the Bowden lengths AFC and its example files start with
  const low = s => String(s).toLowerCase(),
    mem = (() => {
      try {
        return (
          JSON.parse(
            localStorage.getItem('ultrawide-dash.gears') || localStorage.getItem('voron-dash.gears')
          ) || {}
        );
      } catch {
        return {};
      }
    })();
  let run = null,
    seen = null,
    last = null,
    bad = {};
  // AFC looks for a speed at the lane, then its unit, then [AFC].
  const look = (set, x) => {
    const u = Object.keys(set).find(
        k =>
          k.startsWith('afc_') &&
          k.endsWith(' ' + low(x.unit)) &&
          !/^afc_(hub|buffer|led|extruder|lane|stepper) /.test(k)
      ),
      from = [
        set['afc_stepper ' + low(x.id)],
        set['afc_lane ' + low(x.id)],
        set[u],
        set.afc,
      ].filter(Boolean);
    return k => +(from.find(o => o[k] != null) || {})[k] || 0;
  };
  function plan(L, v, a) {
    if (!(L > 0 && v > 0)) return null;
    a = a || 400;
    const r = Math.min((v * v) / a / 2, L / 2);
    return { L, v, a, T: L - 2 * r > 1e-9 ? (2 * v) / a + (L - 2 * r) / v : 2 * Math.sqrt(L / a) };
  }
  const dist = (p, t) => {
    if (t >= p.T) return p.L;
    if (t <= 0) return 0;
    const up = Math.min(p.v / p.a, p.T / 2),
      end = p.T - t;
    return end < up
      ? p.L - (p.a * end * end) / 2
      : t < up
        ? (p.a * t * t) / 2
        : (p.a * up * up) / 2 + (t - up) * p.v;
  };
  function bowden(status, set, x, dir) {
    const A = status.AFC || {},
      hub = status['AFC_hub ' + x.hub] || {},
      h = set['afc_hub ' + low(x.hub)] || {},
      one = look(set, x),
      L0 = +hub.afc_bowden_length || +h.afc_bowden_length || 0;
    if (!L0 || UNCALIBRATED.includes(L0)) return null;
    const own = +h.afc_unload_bowden_length,
      L = dir < 0 && own && own != +h.afc_bowden_length ? own : L0;
    let v = A.quiet_mode ? +(set.afc || {}).quiet_moves_speed || 50 : one('long_moves_speed');
    // AFC leaves its reverse factor out when it moves until a switch changes, which is what newer versions do.
    if (dir < 0 && !A.quiet_mode && !(x.endstops && (set.afc || {}).homing_enabled))
      v *= one('rev_long_moves_speed_factor') || 1;
    return plan(L, v, one(A.quiet_mode ? 'short_moves_accel' : 'long_moves_accel'));
  }
  function short(status, set, x, L) {
    const one = look(set, x);
    return plan(
      L,
      (status.AFC || {}).quiet_mode
        ? +(set.afc || {}).quiet_moves_speed || 50
        : one('short_moves_speed'),
      one('short_moves_accel')
    );
  }
  function see({ status, set, lanes, moving, ok, t }) {
    // after every update from the printer. ok = Klipper runs, t in seconds
    const A = status.AFC;
    if (!A || !lanes.length) {
      run = seen = null;
      bad = {};
      return;
    } // what went wrong is kept while Klipper restarts
    const x = (ok && moving && lanes.find(l => l.id == A.current_lane)) || null,
      y =
        x ||
        (last && lanes.find(l => l.id == last.lane)) ||
        lanes.find(l => l.tool_loaded) ||
        lanes[0];
    const hub = status['AFC_hub ' + y.hub],
      ex = status['AFC_extruder ' + y.extruder] || {},
      real = hub && hub.state != null && ex.tool_start != 'buffer',
      h = !!(hub && hub.state);
    const raw = {
        tin: !!(ex.tool_start ? ex.tool_start_status : ex.tool_end_status),
        tout: !!(ex.tool_end && ex.tool_end_status),
      },
      loaded = lanes.some(l => l.tool_loaded && l.extruder == y.extruder);
    // Filament at the toolhead while the hub is empty and nothing is loaded: a piece left behind, or a stuck switch. Not believed until it lets go.
    for (const k in raw)
      if (!raw[k] || loaded || !real) bad[k] = false;
      else if (!h) bad[k] = true;
    const o = raw.tout && !bad.tout,
      i = (raw.tin && !bad.tin) || o,
      now = (h ? 1 : 0) + (i ? 2 : 0) + (o ? 4 : 0);
    if (run && run.kind == 'park' && t - run.t0 > run.p.T) run = null;
    if (!x) {
      if (seen && (A.error_state || !ok) && seen.dir) {
        const m = run && run.kind == 'main' ? run : null,
          d = m && dist(m.p, t - m.t0);
        last = {
          lane: seen.lane,
          dir: seen.dir,
          now,
          raw,
          before: seen.before,
          afc: ok,
          full: !!m && t - m.t0 >= m.p.T,
          L: m ? m.p.L : 0,
          mm: m ? (m.dir > 0 ? d : m.p.L - d) : null,
          pulled:
            ok && ex.tool_start != 'buffer'
              ? (+ex.tool_stn_unload || 0) * look(set, y)('tool_max_unload_attempts')
              : 0,
        };
      }
      if (run && (run.kind != 'park' || !ok)) run = null;
      seen = null;
      if (last && ok) {
        if (now == last.now) last.t = 0;
        else if (!last.t) last.t = t;
        else if (t - last.t > 3) last = null;
      } // someone moved the filament
      if (last && ok && !A.error_state && loaded && now == 7) last = null;
      return;
    }
    last = null;
    const dir = { Loading: 1, Unloading: -1 }[A.current_state] || 0,
      fresh = !seen || seen.lane != x.id || seen.dir != dir;
    const go = (kind, d, p, from, to) => {
      run = p && { kind, lane: x.id, dir: d, p, from, to, t0: t };
    };
    if (fresh) {
      if (run && run.kind != 'park') run = null;
      seen = { lane: x.id, dir, now, before: { ...bad }, fed: false };
    }
    const was = seen.now,
      hs = set['afc_hub ' + low(x.hub)] || {},
      nz = status[x.extruder];
    // from its parking place to the hub, once the nozzle is hot enough for AFC to start
    if (
      dir > 0 &&
      !now &&
      !seen.fed &&
      x.load &&
      !(nz && nz.target != null && (nz.target <= 0 || nz.temperature < nz.target - 5))
    ) {
      seen.fed = true;
      go(
        'feed',
        1,
        short(status, set, x, x.loaded_to_hub ? +hs.hub_clear_move_dis : +x.dist_hub),
        x.loaded_to_hub ? 0.62 : 0.25,
        1
      );
    }
    if (was != now) {
      if (dir > 0 && h && !i && !(was & 1)) {
        if (seen.held && t - seen.held.t < 1) run = seen.held.run;
        else go('main', 1, bowden(status, set, x, 1), 0, 1);
        seen.held = null;
      } else if (dir > 0 && !h && !i && was == 1) {
        seen.held = { run, t };
        run = null;
      } // the hub switch may flicker as the tip passes
      else if (dir > 0 && o && !(was & 4)) {
        const g = t - seen.gears;
        if (g > 0.2 && g < 15) {
          mem[x.extruder] = +g.toFixed(2);
          try {
            localStorage.setItem('ultrawide-dash.gears', JSON.stringify(mem));
          } catch {
            // storage full or switched off: the estimate is just not remembered
          }
        }
        go('tail', 1, plan(+ex.tool_stn, +ex.tool_load_speed, 1e4), 0, 1);
      } else if (dir > 0 && i && !(was & 2)) {
        seen.gears = t;
        const g = mem[x.extruder];
        go('gears', 1, g ? { L: 1, v: 1 / g, a: 1e4, T: g } : null, 0, 1);
      } else if (dir < 0 && h && !i && was & 2) go('main', -1, bowden(status, set, x, -1), 1, 0);
      else if (dir < 0 && !h && was & 1)
        go('park', -1, short(status, set, x, +hs.hub_clear_move_dis), 1, 0.62);
      else if (!run || run.kind != 'park') run = null;
      seen.now = now;
    }
  }
  const over = t => !!run && run.kind != 'park' && t - run.t0 > run.p.T * 1.25 + 1.5;
  // where the tip is on its stretch now: null = only the switches know
  const at = t => {
    if (!run || over(t)) return null;
    const q = dist(run.p, t - run.t0) / run.p.L;
    return {
      kind: run.kind,
      lane: run.lane,
      dir: run.dir,
      n: run.from + (run.to - run.from) * (run.kind == 'park' ? q : Math.min(0.97, q)),
    };
  };
  // what went wrong, in words. name = what to call a lane
  function tell(name) {
    const ten = x => Math.round(x / 10) * 10,
      sw = r => (r.tin && r.tout ? 'Toolhead In and Out' : r.tin ? 'Toolhead In' : 'Toolhead Out');
    if (last) {
      const n = name(last.lane),
        b = last.before,
        h = last.now & 1,
        i = last.now & 2,
        o = last.now & 4,
        near = `Its tip is about ${ten(last.mm)} mm past the hub, of ${ten(last.L)}.`,
        out = (say, ...why) => ({ say, why, last });
      if (last.dir > 0) {
        if (b.tin || b.tout)
          return out(
            `${n} isn't loaded`,
            `${sw(b)} ${b.tin && b.tout ? 'were' : 'was'} on before the load began, so AFC`,
            'stopped early. Clear out the old piece, or check the switch.'
          );
        if (o) return out(`${n} reached the toolhead`, 'The load stopped after that.');
        if (i)
          return out(
            `${n} stopped at the extruder`,
            "It reached In but not Out. The gears didn't grab it,",
            "or the Out switch isn't working."
          );
        if (!h)
          return out(
            `${n} isn't in the hub`,
            'It jammed or slipped before the hub, or AFC pulled it',
            "back out, or the hub switch isn't working."
          );
        if (last.mm == null)
          return out(
            `${n} stopped after the hub`,
            'Its tip is somewhere between the hub and the toolhead.'
          );
        return last.full
          ? out(
              `${n} didn't reach the toolhead`,
              `AFC fed all ${ten(last.L)} mm. It jammed or slipped after the hub,`,
              "or the toolhead switch isn't working."
            )
          : out(`${n} stopped on its way in`, near);
      }
      if (i)
        return last.pulled
          ? out(
              `${sw(last.raw)} still ${last.raw.tin && last.raw.tout ? 'see' : 'sees'} filament`,
              `AFC pulled ${n} back about ${ten(last.pulled)} mm. If it did move,`,
              'a piece broke off or the switch is stuck.'
            )
          : out(`${n} is still in the toolhead`, 'The unload stopped before it came out.');
      if (!h) return out(`${n} is out of the hub`, 'The unload stopped after that.');
      if (last.mm == null)
        return out(
          `${n} stopped on its way back`,
          'Its tip is somewhere between the hub and the toolhead.'
        );
      return last.full
        ? out(
            `${n} didn't clear the hub`,
            `AFC pulled back all ${ten(last.L)} mm. It is stuck, a piece`,
            'broke off, or the hub switch is stuck.'
          )
        : out(`${n} stopped on its way back`, near);
    }
    if (bad.tin || bad.tout)
      return {
        say: `${sw(bad)} ${bad.tin && bad.tout ? 'see' : 'sees'} filament`,
        why: [
          "The hub doesn't, and nothing is loaded. So it is a piece",
          'left behind, or a stuck switch.',
        ],
        bad: true,
      };
    return null;
  }
  return {
    see,
    at,
    tell,
    bowden,
    late: t => over(t) && run.kind == 'main',
    get run() {
      return run;
    },
    get last() {
      return last;
    },
    get bad() {
      return bad;
    },
    reset() {
      run = seen = last = null;
      bad = {};
    },
  };
})();
if (typeof module != 'undefined') module.exports = Trip;
