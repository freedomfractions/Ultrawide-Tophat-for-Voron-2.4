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
