// The controls under the demo screen.
(() => {
  const names = {
    idle: 'Idle',
    heating: 'Warming up',
    first_layer: 'First layer',
    printing: 'Printing',
    filament: 'Filament change',
    paused: 'Paused',
    finished: 'Finished',
    problem: 'AFC problem',
    asleep: 'Asleep',
    runout: 'Filament runout',
  };
  let sp = 'on';
  const bar = (id, o, cur, go) => {
    const e = document.getElementById(id);
    e.innerHTML = Object.entries(o)
      .map(([k, v]) => `<button data-k="${k}" class="${k == cur() ? 'on' : ''}">${v}</button>`)
      .join('');
    e.onclick = ev => {
      const b = ev.target.closest('button');
      if (b) {
        go(b.dataset.k);
        bar(id, o, cur, go);
      }
    };
  };
  const scenes = () =>
    bar(
      'd-scene',
      names,
      () => printer.sceneName,
      k => {
        arranged = 0;
        if (popOn) shut();
        contextTracker.low = null;
        contextTracker.busy = 0;
        printer.scene(k);
        tick();
      }
    );
  const ta = document.getElementById('d-conf'),
    lg = document.getElementById('d-log');
  scenes();
  bar(
    'd-spool',
    { on: 'Connected', offline: 'Offline', none: 'Not set up' },
    () => sp,
    k => {
      sp = k;
      printer.spoolman(k);
      draw();
    }
  );
  // Tags held to the pretend reader, and a spool put into a lane.
  const TAGS = [
    ['Spool #2 (shelf)', '04D2D2E1F0A9C1'],
    ['Spool #10 (lane 1)', '04A1B2C3D4E5F6'],
    ['Blank tag', '04BEEF00C0FFEE'],
    ['Old link to #6', '04D00DFEED1234', { format: 'spool_id_link', spool_id: 6 }],
    ['Used-up #5', '04FF00112233AA'],
  ];
  const tg = document.getElementById('d-tag');
  tg.innerHTML =
    TAGS.map((t, i) => `<button data-t="${i}">${t[0]}</button>`).join('') +
    '<button data-fill="lane3">Spool into lane 3</button>';
  tg.onclick = ev => {
    const b = ev.target.closest('button');
    if (!b) return;
    if (b.dataset.fill) return printer.fill(b.dataset.fill);
    const t = TAGS[b.dataset.t];
    printer.tap(t[1], t[2]);
  };
  ta.value = DEFAULT_CONF;
  document.getElementById('d-save').onclick = () => printer.write(FILE, ta.value);
  printer
    .on('demo_conf', () => {
      ta.value = printer.conf;
    })
    .on('demo_scene', () => {
      arranged = 0;
      scenes();
    })
    .on('demo_log', () => {
      lg.textContent = printer.log.slice(-40).join('\n');
      lg.scrollTop = 1e6;
    });
})();
