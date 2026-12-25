// node test/browser.mjs <folder for screenshots> [live page address]
// Drives the demo page (or a live page opened with ?readonly) in headless Chrome with real clicks and touches.
import { spawn } from 'child_process';
import http from 'http';
import fs from 'fs';
import path from 'path';
import os from 'os';
import { pathToFileURL } from 'url';
const out = path.resolve(process.argv[2] || 'shots'),
  live = process.argv[3];
fs.mkdirSync(out, { recursive: true });
const prof = fs.mkdtempSync(path.join(os.tmpdir(), 'vdash-'));
const extra = (process.env.CHROME_ARGS || '').split('|').filter(Boolean);
const ch = spawn(
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  [
    '--headless=new',
    '--no-first-run',
    '--hide-scrollbars',
    `--user-data-dir=${prof}`,
    '--remote-debugging-port=0', // a free one: runs side by side must not end up in the same browser
    '--window-size=1600,900',
    ...extra,
    'about:blank',
  ],
  { stdio: 'ignore' }
);
const sleep = ms => new Promise(r => setTimeout(r, ms));
let t;
for (let i = 0; i < 50 && !t; i++) {
  await sleep(200);
  try {
    const [port] = fs.readFileSync(path.join(prof, 'DevToolsActivePort'), 'utf8').split('\n');
    t = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find(x => x.type == 'page');
  } catch {}
}
const ws = new WebSocket(t.webSocketDebuggerUrl);
await new Promise(r => (ws.onopen = r));
let id = 0;
const wait = new Map(),
  errs = [];
ws.onmessage = e => {
  const m = JSON.parse(e.data);
  if (m.id) {
    wait.get(m.id)(m);
    wait.delete(m.id);
  } else if (m.method == 'Runtime.exceptionThrown')
    errs.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text);
  else if (m.method == 'Runtime.consoleAPICalled' && m.params.type == 'error')
    errs.push(JSON.stringify(m.params.args.map(a => a.value)));
};
const cmd = (method, params = {}) =>
  new Promise(r => {
    wait.set(++id, r);
    ws.send(JSON.stringify({ id, method, params }));
  });
const ev = async x => {
  const r = await cmd('Runtime.evaluate', {
    expression: x,
    awaitPromise: true,
    returnByValue: true,
  });
  if (r.result.exceptionDetails)
    throw new Error(
      x.slice(0, 80) +
        ' -> ' +
        (r.result.exceptionDetails.exception?.description || r.result.exceptionDetails.text)
    );
  return r.result.result.value;
};
await cmd('Runtime.enable');
await cmd('Page.enable');
await cmd('Emulation.setDeviceMetricsOverride', {
  width: live ? 1480 : 1520,
  height: live ? 320 : 900,
  deviceScaleFactor: 1,
  mobile: false,
});
await cmd('Page.navigate', {
  url: live || pathToFileURL(path.resolve('demo/ultrawide-dash-demo.html')).href,
});
await sleep(live ? 5000 : 1500);
const box = async s =>
  ev(
    `(()=>{const e=[...document.querySelectorAll(${JSON.stringify(s)})].find(e=>e.offsetParent&&!e.closest('[inert]'));if(!e)return null;const r=e.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2,w:r.width,h:r.height}})()`
  );
const tap = async s => {
  const b = await box(s);
  if (!b) throw new Error('nothing to tap: ' + s);
  // both at once: on a busy computer a wait in between turns the tap into a press-and-hold
  await Promise.all(
    ['mousePressed', 'mouseReleased'].map(type =>
      cmd('Input.dispatchMouseEvent', { type, x: b.x, y: b.y, button: 'left', clickCount: 1 })
    )
  );
  await sleep(130);
};
const press = async (s, ms) => {
  const b = await box(s);
  await cmd('Input.dispatchMouseEvent', {
    type: 'mousePressed',
    x: b.x,
    y: b.y,
    button: 'left',
    clickCount: 1,
  });
  await sleep(ms);
  await cmd('Input.dispatchMouseEvent', {
    type: 'mouseReleased',
    x: b.x,
    y: b.y,
    button: 'left',
    clickCount: 1,
  });
};
const swipe = async (x, y, dx, dy) => {
  const p = (a, b) => [{ x: a, y: b, id: 1 }];
  await cmd('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: p(x, y) });
  for (let i = 1; i <= 10; i++) {
    await cmd('Input.dispatchTouchEvent', {
      type: 'touchMove',
      touchPoints: p(x + (dx * i) / 10, y + (dy * i) / 10),
    });
    await sleep(20);
  }
  await cmd('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await sleep(300);
};
const drag = async (x1, y, x2) => {
  await cmd('Input.dispatchMouseEvent', {
    type: 'mousePressed',
    x: x1,
    y,
    button: 'left',
    clickCount: 1,
  });
  for (let i = 1; i <= 8; i++) {
    await cmd('Input.dispatchMouseEvent', {
      type: 'mouseMoved',
      x: x1 + ((x2 - x1) * i) / 8,
      y,
      button: 'left',
      buttons: 1,
    });
    await sleep(25);
  }
  await cmd('Input.dispatchMouseEvent', {
    type: 'mouseReleased',
    x: x2,
    y,
    button: 'left',
    clickCount: 1,
  });
  await sleep(150);
};
const shot = async n => {
  const r = await ev(
    `(()=>{const r=document.querySelector('#scr').getBoundingClientRect();return {x:r.x+scrollX,y:r.y+scrollY,width:r.width,height:r.height,scale:1}})()`
  );
  const s = await cmd('Page.captureScreenshot', { clip: r });
  fs.writeFileSync(path.join(out, n + '.png'), Buffer.from(s.result.data, 'base64'));
};
// Anything cut off, or too small for a finger (8 mm = 44 px)?
const audit = () =>
  ev(
    `(()=>{const bad=[];document.querySelectorAll('#scr button').forEach(b=>{if(!b.offsetParent||b.closest('[inert]'))return;const r=b.getBoundingClientRect(),n=(b.ariaLabel||b.textContent).trim().slice(0,24);if(Math.min(r.width,r.height)<43.5)bad.push('small '+n+' '+Math.round(r.width)+'x'+Math.round(r.height));const p=b.closest('.scroll,.mac')||b.closest('.card,#rail,#pop');if(p){const q=p.getBoundingClientRect();if(r.right>q.right+1||(!b.closest('.scroll,.mac')&&r.bottom>q.bottom+1))bad.push('cut off '+n)}});document.querySelectorAll('.bd,.lane,.spool,.tp,.side,.heat button,.now').forEach(e=>{if(e.offsetParent&&(e.scrollWidth>e.clientWidth+1||e.scrollHeight>e.clientHeight+1))bad.push('overflow '+(e.closest('.card')?.dataset.k||'pop')+' .'+e.className+' '+e.scrollWidth+'/'+e.clientWidth+' '+e.scrollHeight+'/'+e.clientHeight)});const d=document.querySelector('#deck');if(d.scrollWidth>d.clientWidth+1)bad.push('deck scrolls '+d.scrollWidth+'/'+d.clientWidth);return [...new Set(bad)].join(' | ')})()`
  );
let bad = 0;
const only = process.env.ONLY;
const ok = (n, c, x = '') => {
    if (!c) bad++;
    console.log(c ? 'ok  ' : 'FAIL', n, c ? '' : x);
  },
  look = async n => {
    const a = await audit();
    ok('looks right: ' + n, !a, a);
    await shot(n);
  };
const pg = async d => {
  await tap(`[data-page="${d}"]`);
  await sleep(350);
};
const cards = () => ev('open.join()'),
  log = () => ev('printer.log?printer.log.join("|"):""');
try {
  if (live) {
    await look('live');
    await ev('open=[];arranged=Date.now();paint()');
    await sleep(300);
    await look('live-bg');
    console.log('     pictures on the printer:', await ev('pics.join()'));
    await ev(`apply('Printing')`);
    await sleep(1500);
    ok('connected', await ev('live&&klippy=="ready"'));
    console.log(
      '     state:',
      await ev(
        'JSON.stringify({context,layName,cards:open,progress:document.querySelector(".card[data-k=print] .bd")?.innerText.replace(/\\n/g," "),sensors:prefs.sensors.map(s=>[s.name,temp(s)]),hist:prefs.sensors.map(s=>(hist[s.source]||[]).length),cams:cams.map(c=>c.name),groups:groups.map(g=>g.name),macros:Object.keys(macroDef).length,heatMax,spoolman,files:files.length,onPrinter,warn:prefs.warn,pics:[...document.querySelectorAll(".cam img")].map(i=>i.naturalWidth)})'
      )
    );
    ok(
      'nothing can be sent in read-only mode',
      await ev(
        `(async()=>{let n=0;for(const m of ['printer.gcode.script','printer.emergency_stop','printer.print.pause','printer.print.cancel','printer.firmware_restart','server.files.delete_file'])await printer.rpc(m,{}).catch(()=>n++);await printer.write('x','').catch(()=>n++);return n==7})()`
      )
    );
    await tap('[data-setup]');
    await look('live-setup');
    await tap('[data-x]');
    for (const l of ['Filament path', 'Filament', 'Setup', 'First layer']) {
      await ev(`apply(${JSON.stringify(l)});arranged=Date.now();applied=context`);
      await sleep(1200);
      await look('live-' + l);
    }
  } else {
    if (!only) {
      const want = {
        idle: 'Setup',
        heating: 'Warm up',
        first_layer: 'First layer',
        printing: 'Printing',
        filament: 'Filament path',
        paused: 'Filament',
        finished: 'Finished',
        problem: 'Problem',
      };
      let spot, but;
      for (const s in want) {
        await tap(`#d-scene [data-k=${s}]`);
        await sleep(1300);
        const g = await ev('layName');
        ok(`${s} brings up ${want[s]}`, g == want[s], g);
        await look(s);
        const r = await ev(
          `(()=>{const e=document.querySelector('.card[data-k=print]');if(!e||!cardsNow().includes('print'))return '';const c=e.getBoundingClientRect(),b=[...e.querySelectorAll('button')].find(x=>/^(Pause|Resume)$/.test(x.innerText.trim())),q=b&&b.getBoundingClientRect();return Math.round(c.left)+','+Math.round(c.width)+(q?' '+[q.left,q.top,q.width].map(Math.round):'')})()`
        );
        if (r) {
          const [card, b] = r.split(' ');
          spot ??= card;
          ok(`${s}: Print stays where it was`, card == spot, r);
          if (b) {
            but ??= b;
            ok(`${s}: Pause and Resume share one place`, b == but, b);
          }
        }
      }
      // Z offset on the first layer
      await tap('#d-scene [data-k=first_layer]');
      await sleep(300);
      await tap('[data-zstep="0.025"]');
      await ev('printer.log.length=0');
      await tap('[data-g*="Z_ADJUST=-"]');
      ok(
        'Z offset goes down by the chosen step',
        (await log()).includes('SET_GCODE_OFFSET Z_ADJUST=-0.025 MOVE=1'),
        await log()
      );
      ok(
        'and shows it',
        (await ev('document.querySelector(".card[data-k=tune]").innerText')).includes('-0.025')
      );
      await tap('#d-scene [data-k=printing]');
      await sleep(200);
      ok('Tune leaves after the first layer', !(await cards()).includes('tune'));
      // locks while printing
      ok(
        'lane buttons locked while printing',
        await ev(
          `[...document.querySelectorAll('[data-g*="LANE"],[data-g=TOOL_UNLOAD]')].every(b=>b.disabled)`
        )
      );
      await ev('printer.log.length=0;send("G28","home","x")');
      await sleep(100);
      ok('a move is refused at send time too', (await log()) == '', await log());
      // spool bars
      ok(
        'one lane marked as in the tool',
        (await ev(`document.querySelectorAll('.lane.cur').length`)) == 1
      );
      await tap('#d-spool [data-k=none]');
      ok(
        'no Spoolman gives striped bars',
        (await ev(`document.querySelectorAll('.spool.guess').length`)) == 4
      );
      await look('no-spoolman');
      await tap('#d-spool [data-k=offline]');
      await look('spoolman-offline');
      await tap('#d-spool [data-k=on]');
      await ev(
        `printer.push({'AFC_stepper lane3':{weight:62},'AFC_stepper lane2':{load:false,prep:false}})`
      );
      await sleep(400);
      ok(
        'low spool is marked',
        (await ev(`document.querySelectorAll('.lane')[2].innerText`)).includes('Low')
      );
      await look('low-and-empty');
      await tap('#d-spool [data-k=on]');
      await ev(`printer.push({'AFC_stepper lane2':{load:true,prep:true}})`);
      ok(
        'black spools are drawn so you can see what is left',
        (await ev(
          `[...document.querySelectorAll('.spool')].map(e=>+e.classList.contains('dk')).join('')`
        )) == '0011' &&
          (await ev(
            `getComputedStyle(document.querySelector('.spool.dk i')).backgroundImage.includes('linear-gradient(90deg')`
          ))
      );
      // printed height: lifts, purges and the filament changer don't count
      {
        const h = () => ev(`(document.querySelector('.now .z')||{}).textContent`),
          z = async (v, o = '') => {
            await ev(
              `recentZ=[];for(const z of [${v}])printer.push({gcode_move:{gcode_position:[1,1,z,0]},motion_report:{live_extruder_velocity:5}${o}})`
            );
            await sleep(400);
          };
        await z('12.4,12.9,12.4');
        ok('printed height, without nozzle lifts', (await h()) == 'Z 12.40 of 34.85', await h());
        await look('height');
        await ev(
          `meta.object_height=250;printer.push({gcode_move:{gcode_position:[1,1,123.4,0]}})`
        );
        await z('123.4');
        ok('a tall print fits too', (await h()) == 'Z 123.40 of 250.00', await h());
        await look('height-tall');
        await ev('meta.object_height=34.85');
        await z('12.4');
        await ev(`printer.push({AFC:{current_state:'Loading'}})`);
        await z('3');
        ok(
          'a purge while changing filament is ignored',
          (await h()) == 'Z 12.40 of 34.85',
          await h()
        );
        await ev(`printer.push({AFC:{current_state:'Idle'}})`);
      }
      // the filament path comes up by itself in the middle of a print, and Print is back in its place after
      await ev(`arranged=0;printer.scene('printing')`);
      await sleep(1300);
      await ev(`contextTracker.busy=0`);
      await sleep(1300);
      ok('printing first', (await ev('layName')) == 'Printing', await ev('layName'));
      await ev(`printer.push({AFC:{current_state:'Loading'}})`);
      await sleep(1400);
      ok(
        'a load mid-print shows the filament path',
        (await ev('layName')) == 'Filament path' &&
          (await ev(`document.querySelector('.flow').getBoundingClientRect().width>600`)),
        await ev('layName')
      );
      await ev(`printer.push({AFC:{current_state:'Idle'}});contextTracker.busy=1`);
      await sleep(1400);
      ok('and then goes back', (await ev('layName')) == 'Printing', await ev('layName'));
      // which lane takes over
      {
        const nx = async () =>
          ev(
            `[...document.querySelectorAll('.card[data-k=afc] .nx')].map(e=>e.textContent.trim()+(e.classList.contains('low')?'!':'')).join()`
          );
        ok(
          'says which lane takes over, and warns about another color',
          (await nx()) == 'then lane 4!,,,then lane 3',
          await nx()
        );
        await ev(`printer.push({'AFC_stepper lane3':{prep:false,load:false}})`);
        await sleep(400);
        ok('warns when the next lane is empty', (await nx()).endsWith('then lane 3!'), await nx());
        await ev(`printer.push({'AFC_stepper lane3':{prep:true,load:true}})`);
        await sleep(300);
        // and changing it from the card, also while printing
        const was = await ev(`klipperStatus['AFC_stepper lane4'].runout_lane`),
          next4 = () => ev(`klipperStatus['AFC_stepper lane4'].runout_lane`);
        await ev(`pick='lane4';paint()`);
        await sleep(300);
        ok(
          'runout: tells red from orange, and takes two reds for one',
          await ev(
            `colorDiff('#E42424','#F07A1E')>23 && colorDiff('#E42424','#FF0000')<23 && colorDiff('#000000','#1A1A1A')<23 && colorDiff('#049DB3','#1F6FEB')>23`
          )
        );
        ok(
          'runout: the button names the lane that takes over',
          (await ev(`document.querySelector('[data-runout=lane4]').textContent`)) == 'Lane 3' &&
            (await ev(`!!document.querySelector('[data-runout=lane4] svg')`))
        );
        await tap('[data-runout=lane4]');
        await look('runout-pick');
        ok(
          'runout: warns about another color',
          /Other color/.test(await ev(`$('#pop').textContent`))
        );
        await tap('#pop [data-v=lane1]');
        await sleep(400);
        ok('runout: another lane', (await next4()) == 'lane1', String(await next4()));
        await tap('[data-runout=lane4]');
        await tap('#pop [data-v=NONE]');
        await sleep(400);
        ok(
          'runout: or pause',
          (await next4()) === null &&
            (await ev(`document.querySelector('[data-runout=lane4]').textContent`)) == '' &&
            /pause$/.test(await ev(`document.querySelector('[data-runout=lane4]').ariaLabel`))
        );
        await look('runout-none');
        await ev(`printer.push({'AFC_stepper lane4':{runout_lane:'${was}'}})`);
        await sleep(300);
      }
      // lanes and tools are two things: swapped (as AFC does after a runout), shared, none, and the older text form
      {
        const tl = async () =>
            ev(
              `[...document.querySelectorAll('.card[data-k=afc] .tl')].map(e=>e.textContent+(e.classList.contains('mv')?'*':'')).join()`
            ),
          nm = async () =>
            ev(
              `[...document.querySelectorAll('.card[data-k=afc] .ln b')].map(e=>e.textContent).join()`
            );
        ok(
          'lanes by name, tools beside them',
          (await nm()) == 'Lane 1,Lane 2,Lane 3,Lane 4' && (await tl()) == 'T0,T1,T2,T3',
          (await nm()) + ' ' + (await tl())
        );
        await ev(
          `printer.push({'AFC_stepper lane3':{map:['T3'],current_map:'T3'},'AFC_stepper lane4':{map:['T2'],current_map:'T2'}})`
        );
        await sleep(400);
        ok(
          'swapped tools stand out, lanes keep their names',
          (await nm()) == 'Lane 1,Lane 2,Lane 3,Lane 4' && (await tl()) == 'T0,T1,T3*,T2*',
          await tl()
        );
        await look('swapped');
        await tap('[data-full=afc]');
        await sleep(300);
        await tap('[data-full=afc]');
        await sleep(300);
        await look('path-swapped');
        ok(
          'path: names lane and tool',
          (await ev(`document.querySelector('.flow .say').textContent`)).startsWith(
            'Lane 4 (T2) is loaded'
          ),
          await ev(`document.querySelector('.flow .say').textContent`)
        );
        ok(
          'buttons use the lane, not the tool',
          (await ev(
            `[...document.querySelectorAll('.acts [data-g]')].map(b=>b.dataset.g).join()`
          )) == 'CHANGE_TOOL LANE=lane4,TOOL_UNLOAD,LANE_UNLOAD LANE=lane4'
        );
        await ev('full=null;expanded.clear()');
        await ev(
          `printer.push({'AFC_stepper lane1':{map:['T10','T0','T4']},'AFC_stepper lane2':{map:['NONE'],current_map:''},'AFC_stepper lane3':{map:'T2',current_map:'T2'},'AFC_stepper lane4':{map:['T3'],current_map:'T3'}})`
        );
        await sleep(400);
        ok('several tools on a lane, and none', (await tl()) == 'T0 +2,none,T2,T3', await tl());
        await look('shared');
        await ev(
          `printer.push({'AFC_stepper lane1':{map:['T0']},'AFC_stepper lane2':{map:['T1'],current_map:'T1'},'AFC_stepper lane3':{map:['T2']}})`
        );
        await sleep(300);
      }
      // nozzle first, paused sign, filament path
      ok(
        'nozzle comes before bed',
        (await ev(`[...document.querySelectorAll('[data-pad]')].map(b=>b.dataset.pad).join()`)) ==
          'Nozzle,Bed'
      );
      await tap('#d-scene [data-k=paused]');
      await sleep(150);
      ok(
        'paused sign on the thumbnail',
        (await ev(`getComputedStyle(document.querySelector('.th.tv'),'::after').animationName`)) ==
          'blink'
      );
      const on = () =>
          ev(
            `[...document.querySelectorAll('.flow .sw')].map(e=>+e.classList.contains('on')).join('')`
          ),
        said = () => ev(`document.querySelector('.flow .say').textContent`);
      await tap('#d-scene [data-k=printing]');
      await sleep(300);
      await tap('[data-full=afc]');
      await sleep(300);
      await tap('[data-full=afc]');
      await sleep(150);
      await look('path-printing');
      {
        const at = () => ev('FLOW.at'),
          a = await at();
        await sleep(200);
        const b = await at();
        ok(
          'path: filament runs while extruding',
          a != b && (await ev('FLOW.v>1&&+document.querySelector(".flow .mk").style.opacity>.5')),
          `${a} ${b}`
        );
        ok(
          'path: arrows show the order',
          await ev(
            `document.querySelectorAll('.roll path').length==2&&!!document.querySelector('.roll .now')&&!!document.querySelector('.roll .odd')&&document.querySelector('.flow .say').textContent.endsWith(', then lane 3')`
          )
        );
        ok(
          'path: and shows how much',
          /mm³\/s/.test(await ev('document.querySelector(".flow .rate").textContent'))
        );
      }
      ok('path: loaded lane', (await said()).startsWith('Lane 4 (T3) is loaded'), await said());
      ok('path: hub, in and out are on', (await on()).slice(-3) == '111', await on());
      await ev(`printer.push({print_stats:{state:'paused'}})`);
      await sleep(5500);
      ok(
        'path: and stands still when paused',
        await ev('FLOW.v==0&&!FLOW.id&&document.querySelector(".flow .mk").style.opacity=="0"'),
        await ev('FLOW.v')
      );
      await ev(
        `printer.push({print_stats:{state:'printing'}});if(!document.querySelector('.flow')){full='afc';paint()}`
      );
      await sleep(600);
      await ev(`printer.push({'AFC_hub Turtle_1':{state:false}})`);
      await sleep(400);
      ok(
        'path: says when a switch disagrees',
        (await said()).includes('the hub sees no filament'),
        await said()
      );
      await shot('path-mismatch');
      await tap('#d-scene [data-k=runout]');
      await sleep(400);
      if (!(await box('.flow'))) await tap('[data-full=afc]');
      await sleep(300);
      await tap('[data-full=afc]');
      await sleep(100);
      await look('path-runout');
      ok('path: runout', (await said()).includes('run out'), await said());
      await ev(`full=null;expanded.clear()`);
      await tap('#d-scene [data-k=filament]');
      await sleep(1300);
      await look('path-loading');
      ok('path: loading', (await said()) == 'Loading Lane 2 (T1)', await said());
      await ev(
        `printer.scene('idle');printer.push({extruder:{target:265}});apply('Filament path');arranged=Date.now();applied=context`
      );
      await sleep(300);
      await tap('[data-lane=lane1]');
      await ev(`printer.log.length=0;printer.push({'AFC_hub Turtle_1':{afc_bowden_length:400}})`);
      await tap('.acts [data-g^=CHANGE_TOOL]');
      const tips = [];
      const seen = new Set();
      for (let i = 0; i < 64; i++) {
        const h = (await on()).slice(-3),
          w = await said();
        seen.add(h + ' ' + w);
        if (h == '100')
          tips.push([
            w[0],
            await ev(
              `(()=>{const e=document.querySelector('.flow .tip');return e?parseFloat(e.style.strokeDasharray):-1})()`
            ),
          ]);
        if (tips.length == 8) await shot('path-tip');
        await sleep(250);
      }
      {
        const un = tips.filter(x => x[0] == 'U').map(x => x[1]),
          lo = tips.filter(x => x[0] == 'L').map(x => x[1]),
          way = (a, d) =>
            a.length > 8 && a.every((v, i) => v >= 0 && (!i || (v - a[i - 1]) * d >= 0));
        ok(
          'path: the tip travels back on an unload',
          way(un, -1) && un[0] > 80 && un.at(-1) < 10,
          un.map(Math.round).join()
        );
        ok(
          'path: and forward on a load',
          way(lo, 1) && lo[0] < 20 && lo.at(-1) > 90 && lo.at(-1) <= 97,
          lo.map(Math.round).join()
        );
      }
      console.log('     a lane change, step by step:\n       ' + [...seen].join('\n       '));
      ok(
        'path follows a whole lane change',
        (await said()).startsWith('Lane 1 (T0) is loaded') &&
          seen.has('100 Loading Lane 1 (T0)') &&
          seen.has('110 Loading Lane 1 (T0)')
      );
      await shot('path-after');
      await ev(
        `printer.push({'AFC_hub Turtle_1':{state:false},'AFC_extruder extruder':{tool_start_status:false,tool_end_status:false},AFC:{current_state:'Loading',current_lane:'lane2'}})`
      );
      await sleep(400);
      await ev(`printer.push({'AFC_hub Turtle_1':{state:true}})`);
      await sleep(500);
      ok(
        'tip: no dashes while it is drawn',
        await ev(`!!document.querySelector('.flow .tip')&&!document.querySelector('.flow .run')`)
      );
      await ev('Trip.run.t0-=60');
      await sleep(400);
      ok(
        'tip: far too late goes back to the dashes and says so',
        (await ev(
          `!document.querySelector('.flow .tip')&&!!document.querySelector('.flow .run')`
        )) && (await said()) == 'Loading Lane 2 (T1), taking longer than expected',
        await said()
      );
      await shot('path-late');
      await ev(`printer.push({'AFC_hub Turtle_1':{state:false,afc_bowden_length:1725}})`);
      await sleep(1500);
      await ev(`printer.push({'AFC_hub Turtle_1':{state:true}})`);
      await sleep(500);
      ok(
        'tip: never calibrated keeps the dashes',
        (await ev(
          `!document.querySelector('.flow .tip')&&!!document.querySelector('.flow .run')`
        )) && (await said()) == 'Loading Lane 2 (T1)',
        await said()
      );
      await ev(`printer.push({'AFC_hub Turtle_1':{afc_bowden_length:1741.5}})`);
      {
        const why = () =>
            ev(
              `[...document.querySelectorAll('.flow .say,.flow .why')].map(e=>e.textContent).join(' ')`
            ),
          fits = () =>
            ev(
              `(()=>{const r=document.querySelector('.flow').getBoundingClientRect();return [...document.querySelectorAll('.flow .say,.flow .why')].every(e=>e.getBoundingClientRect().right<=r.right+1)})()`
            ),
          sens = (h, i, o) =>
            `'AFC_hub Turtle_1':{state:${h}},'AFC_extruder extruder':{tool_start_status:${i},tool_end_status:${o}}`,
          ERR = `AFC:{current_state:'Error',error_state:true,message:{message:'lane2 (example message)',type:'error'}}`;
        const start = async (i = false) => {
          await ev(
            `printer.push({${sens(false, i, false)},AFC:{current_state:'Idle',current_lane:null,error_state:false,message:{message:'',type:''}},...Object.fromEntries([1,2,3,4].map(n=>['AFC_stepper lane'+n,{tool_loaded:false,loaded_to_hub:true,load:true,prep:true}]))});full='afc';paint()`
          );
          await sleep(4200);
        };
        await start(true);
        ok(
          'fault: a piece in the toolhead',
          (await why()).includes('Toolhead In sees filament') &&
            (await ev(`document.querySelectorAll('.flow .sw.odd').length==1`)) &&
            (await fits()),
          await why()
        );
        await look('fault-piece');
        await ev(`printer.push({AFC:{current_state:'Loading',current_lane:'lane2'}})`);
        await sleep(400);
        await ev(`printer.push({'AFC_hub Turtle_1':{state:true}})`);
        await sleep(1500);
        ok(
          'fault: the stuck switch does not make it look arrived',
          await ev(
            `(()=>{const e=document.querySelector('.flow .tip');return !!e&&parseFloat(e.style.strokeDasharray)<20})()`
          )
        );
        await ev(`printer.push({${ERR}})`);
        await sleep(600);
        ok(
          'fault: says why that load failed',
          (await why()).includes('was on before the load began') && (await fits()),
          await why()
        );
        await look('fault-stuck-load');
        await start();
        await ev(`printer.push({AFC:{current_state:'Loading',current_lane:'lane2'}})`);
        await sleep(400);
        await ev(`printer.push({'AFC_hub Turtle_1':{state:true}})`);
        await sleep(300);
        await ev(`Trip.run.t0-=6`);
        await ev(`printer.push({${ERR}})`);
        await sleep(600);
        ok(
          'fault: about where it stopped',
          /stopped on its way in Its tip is about \d+ mm past the hub/.test(await why()) &&
            (await ev(`!!document.querySelector('.flow .guess')`)) &&
            (await fits()),
          await why()
        );
        await look('fault-halfway');
        await start();
        await ev(`printer.push({AFC:{current_state:'Loading',current_lane:'lane2'}})`);
        await sleep(400);
        await ev(`printer.push({'AFC_hub Turtle_1':{state:true}})`);
        await sleep(300);
        await ev(`Trip.run.t0-=40`);
        await ev(`printer.push({${ERR}})`);
        await sleep(600);
        ok(
          'fault: fed it all',
          (await why()).includes('AFC fed all 1740 mm') && (await fits()),
          await why()
        );
        await look('fault-no-arrival');
        await start();
        await ev(
          `printer.push({${sens(true, true, true)},'AFC_stepper lane2':{tool_loaded:true},AFC:{current_state:'Unloading',current_lane:'lane2'}})`
        );
        await sleep(400);
        await ev(`printer.push({${sens(true, true, false)}})`);
        await sleep(400);
        await ev(`printer.push({${ERR}})`);
        await sleep(600);
        ok(
          'fault: will not leave the toolhead',
          (await why()).includes('back about 420 mm') && (await fits()),
          await why()
        );
        await look('fault-stuck-unload');
        await ev(`full=null;expanded.clear();apply('Problem')`);
        // a busy computer can take longer than 0.7 s to show it
        await sleep(700);
        for (
          let i = 0;
          i < 30 && !(await ev(`$('#alert').innerText`)).includes('back about 420 mm');
          i++
        )
          await sleep(100);
        ok(
          'fault: the message says it when the path is not open',
          (await ev(`$('#alert').innerText`)).includes('back about 420 mm') &&
            !(await box('.flow')),
          await ev(`$('#alert').innerText`)
        );
        await look('fault-message');
        await ev(`printer.scene('idle');full=null;expanded.clear();paint()`);
        await sleep(600);
      }
      await ev(`arranged=0;printer.scene('printing')`);
      await sleep(1300);
      // temperatures
      await tap('[data-setup]');
      await look('setup-temps');
      await tap('[data-gr="Box Turtle"]');
      await sleep(100);
      ok(
        'graph choice is written to the file',
        /^graph: Nozzle, Bed, Filter intake, Box Turtle$/m.test(await ev('printer.conf'))
      );
      await tap('[data-sh="Toolhead"]');
      await sleep(100);
      ok(
        'number choice is written to the file',
        /^show: Nozzle, Bed, Filter intake$/m.test(await ev('printer.conf'))
      );
      ok('comments kept', (await ev('printer.conf')).includes('# The first eight sensors'));
      await tap('[data-tab="Cameras"]');
      await look('setup-cameras');
      await tap('[data-c="Interior Camera"]');
      await sleep(100);
      ok(
        'camera choice is written',
        /^show: Nozzle Camera, Interior Camera$/m.test(await ev('printer.conf'))
      );
      await tap('[data-tab="Auto layout"]');
      await look('setup-auto');
      await tap('[data-w=printing]');
      await look('setup-auto-pick');
      await tap('[data-to="First layer"]');
      await sleep(150);
      ok(
        'state to layout choice is written',
        /^printing: First layer$/m.test(await ev('printer.conf'))
      );
      await tap('[data-tab="About"]');
      await look('setup-about');
      ok(
        'about: the dashboard version from the update list',
        await ev(`document.querySelector('#pop').textContent.includes('Dashboard v1.0.0')`)
      );
      await ev('contextTracker.busy=0');
      await tap('[data-x]');
      await sleep(1200);
      ok('and takes effect at once', (await ev('layName')) == 'First layer', await ev('layName'));
      ok('camera Switch button appears', !!(await box('[data-next]')));
      await tap('[data-next]');
      ok('and switches', (await ev('camNow().name')) == 'Interior Camera');
      // a pretend camera that counts its viewers: never more than one, and none once the card is closed
      {
        const pic = fs.readFileSync(path.resolve('demo/img/noz.jpg'));
        let n = 0,
          most = 0;
        const srv = http.createServer((q, r) => {
          n++;
          most = Math.max(most, n);
          r.writeHead(200, { 'content-type': 'multipart/x-mixed-replace;boundary=f' });
          const t = setInterval(() => {
            r.write(`--f\r\nContent-Type: image/jpeg\r\nContent-Length: ${pic.length}\r\n\r\n`);
            r.write(pic);
            r.write('\r\n');
          }, 100);
          q.on('close', () => {
            clearInterval(t);
            n--;
          });
        });
        await new Promise(r => srv.listen(0, '127.0.0.1', r));
        await ev(
          `window._cam=[printer.url,prefs.camFps,open.slice(),arranged];printer.url=()=>'http://127.0.0.1:${srv.address().port}/?action=stream';prefs.camFps=0;arranged=Date.now();draw()`
        );
        await sleep(900);
        ok(
          'video: plays',
          n == 1 &&
            (await ev(
              `(()=>{const i=document.querySelector('.card[data-k=cam] .bd')._img;return !!i&&!i.hidden&&i.naturalWidth>0})()`
            )),
          n
        );
        await shot('camera-video');
        for (let i = 0; i < 3; i++) {
          await ev(`open=open.filter(k=>k!='cam');paint()`);
          await sleep(400);
          if (!i) ok('video: ends when the card closes', n == 0, n);
          await ev(`open=[..._cam[2]];paint()`);
          await sleep(700);
        }
        ok('video: only one after closing and opening', n == 1, n);
        await ev(`printer.url=_cam[0];prefs.camFps=_cam[1];arranged=_cam[3];draw()`);
        await sleep(400);
        ok('video: ends when single pictures take over', n == 0, n);
        srv.close();
      }
      // the camera eases off while the printer's board is busy, on a pretend clock
      {
        await ev(
          `window._dn=Date.now;window._T=_dn();Date.now=()=>_T;window._fps=prefs.camFps;prefs.camFps=0;Object.assign(EASE,{lv:0,over:0,calm:0,step:0,up:0,wait:120,hot:0});open.includes('cam')||open.push('cam');paint()`
        );
        const feed = (cpu, t, s) =>
            ev(
              `for(let i=0;i<${s};i++){_T+=1000;easeIn({system_cpu_usage:{cpu:${cpu}},cpu_temp:${t}})};camRate()`
            ),
          tag = async () => {
            await sleep(300);
            return ev(`document.querySelector('.card[data-k=cam] .hd i').textContent`);
          };
        ok('ease: a short peak changes nothing', (await feed(85, 60, 5)) == 0);
        ok(
          'ease: 10 s busy, down to 5 a second',
          (await feed(85, 60, 7)) == 5 && (await tag()).includes('5/s, Pi busy'),
          await tag()
        );
        ok('ease: then 2', (await feed(85, 60, 10)) == 2);
        ok('ease: and never below 1', (await feed(85, 60, 60)) == 1);
        ok('ease: calm but not long enough', (await feed(30, 55, 115)) == 1);
        ok('ease: 2 calm minutes, one step up', (await feed(30, 55, 10)) == 2);
        ok(
          'ease: busy again soon after',
          (await feed(85, 60, 12)) == 1 && (await ev('EASE.wait')) == 240,
          await ev('EASE.wait')
        );
        ok(
          'ease: then it waits twice as long',
          (await feed(30, 55, 200)) == 1 && (await feed(30, 55, 50)) == 2
        );
        await feed(30, 55, 1000);
        ok(
          'ease: back to full video, no note',
          (await ev('camRate()')) == 0 && !(await tag()).includes('/s'),
          await tag()
        );
        ok(
          'ease: too hot counts',
          (await feed(20, 80, 12)) == 5 && (await tag()).includes('Pi hot'),
          await tag()
        );
        await feed(20, 55, 1000);
        await ev(`printer.emit('notify_cpu_throttled',{bits:4,flags:['Throttled']})`);
        ok(
          'ease: throttling counts',
          (await feed(20, 55, 12)) == 5 && (await tag()).includes('throttling'),
          await tag()
        );
        await ev(
          `printer.emit('notify_cpu_throttled',{bits:0x40000,flags:['Previously Throttled']})`
        );
        ok('ease: throttling in the past does not', (await feed(20, 55, 1000)) == 0);
        await ev(`prefs.ease.on=false`);
        ok('ease: slow_down no leaves it alone', (await feed(95, 85, 60)) == 0);
        await ev(`Date.now=_dn;prefs.ease.on=true;prefs.camFps=_fps;EASE.lv=0;draw()`);
      }
      // editing the file, as Mainsail would
      await ev(
        `printer.write('dashboard.conf',printer.conf.replace('printing: First layer','printing: Printing').replace('cards: print 330, temps 375, afc 425, cam 370','cards: temps 700, cam 300').replace('show: Nozzle Camera, Interior Camera','show: Nozzle Camera'))`
      );
      await sleep(1500);
      ok('a Mainsail edit updates the screen', (await cards()) == 'temps,cam', await cards());
      await look('edited-in-file');
      await ev(
        `printer.write('dashboard.conf',printer.conf.replace('behind_cards: 25 ','behind_cards: 50 '))`
      );
      await sleep(1500);
      ok(
        'the picture shows through the cards',
        await ev(
          `!$('#under').hidden&&$('#under').style.opacity=='0.5'&&getComputedStyle($('.card')).backgroundColor.startsWith('rgba')`
        )
      );
      await look('see-through');
      await tap('[data-setup]');
      await tap('[data-tab="Background"]');
      await look('setup-background');
      {
        const c = () => ev(`getComputedStyle(document.documentElement).getPropertyValue('--sel')`),
          a = await c();
        await tap('#pop [data-accent]');
        await sleep(250);
        ok(
          'Setup changes the button color',
          /^accent: red /m.test(await ev('printer.conf')) && a != (await c()),
          await c()
        );
        await look('accent-red');
        await tap('#pop [data-accent]');
        await sleep(250);
        await tap('#pop [data-accent]');
        await sleep(250);
        ok('and back', /^accent: gray /m.test(await ev('printer.conf')) && a == (await c()));
      }
      await tap('[data-under]');
      await sleep(200);
      ok('Setup steps it up', /^behind_cards: 100 /m.test(await ev('printer.conf')));
      await tap('[data-under]');
      await sleep(200);
      ok(
        'and off again',
        /^behind_cards: 0 /m.test(await ev('printer.conf')) && (await ev('prefs.under')) == 0
      );
      await tap('[data-x]');
      await ev(
        `printer.write('dashboard.conf',printer.conf.replace('cards: temps 700, cam 300','cards: temps, banana'))`
      );
      await sleep(1300);
      ok(
        'a typo in the file only warns',
        (await ev(`document.querySelector('#toast').textContent`)).includes('banana')
      );
      await ev(`printer.write('dashboard.conf',DEFAULT_CONF)`);
      await sleep(1300);
      ok('back to defaults', (await cards()) == 'print,temps,afc,cam', await cards());
      // layouts by hand
      await tap('[data-tog=macros]');
      ok('five cards', (await cards()).endsWith('macros'));
      await shot('five');
      await sleep(1200);
      ok('auto leaves a rearranged screen alone', (await cards()).includes('macros'));
      await pg(1);
      await shot('rail-layouts');
      await pg(1);
      await shot('rail-layouts-2');
      await tap('[data-save]');
      await shot('save-layout');
      await tap('[data-new]');
      await sleep(200);
      ok(
        'save as new',
        /\[layout My layout 1\]\ncards: print 330, temps 375, afc 425, cam 370, macros 330/.test(
          await ev('printer.conf')
        )
      );
      await pg(-1);
      await tap('[data-preset="Printing"]');
      ok('pick a layout by hand', (await cards()) == 'print,temps,afc,cam');
      ok(
        'that turns Auto off',
        !(await ev('auto')) && !!(await box('[data-preset="Printing"].on'))
      );
      await ev(`arranged=0;printer.scene('paused')`);
      await sleep(1300);
      ok('and then it stays', (await ev('layName')) == 'Printing');
      await tap('[data-auto]');
      await sleep(200);
      ok(
        'Auto follows the printer again',
        (await ev('auto&&layName')) == 'Filament',
        await ev('layName')
      );
      await ev(`arranged=0;printer.scene('printing')`);
      await sleep(1300);
      await look('rail-auto');
      await pg(-1);
      ok('arrow up goes back to the cards', !!(await box('#rail [data-tog]')));
      // drag, resize
      let b = await box('.card[data-k=print] .grip');
      const w0 = (await box('.card[data-k=print]')).w;
      await drag(b.x, b.y, b.x + 70);
      ok('resize by the edge', (await box('.card[data-k=print]')).w > w0 + 50);
      b = await box('.card[data-k=cam] .hd span');
      const p = await box('.card[data-k=print] .hd span');
      await drag(b.x, b.y, p.x);
      ok('reorder by the title', (await cards()).startsWith('cam'), await cards());
      await shot('rearranged');
      // the same with a finger: the card follows it, the others move aside once
      await cmd('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
      {
        await ev(`apply('Printing')`);
        await sleep(200);
        const b = await box('.card[data-k=temps] .hd span'),
          p = x => [{ x, y: b.y, id: 1 }],
          left = () =>
            ev(`document.querySelector('.card[data-k=temps]').getBoundingClientRect().left`),
          l0 = await left(),
          seen = [];
        await cmd('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: p(b.x) });
        for (let d = 10; d <= 420; d += 10) {
          await cmd('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: p(b.x + d) });
          await sleep(12);
          const c = await cards();
          if (seen.at(-1) != c) seen.push(c);
          if (d == 200) {
            const m = await left();
            ok('a dragged card follows the finger', Math.abs(m - l0 - 200) < 12, m - l0);
            await shot('dragging');
          }
        }
        await cmd('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
        await sleep(300);
        ok(
          'and changes places without flicker',
          seen.join(' > ') == 'print,temps,afc,cam > print,afc,temps,cam',
          seen.join(' > ')
        );
        ok(
          'and lands in line',
          await ev(
            `(()=>{const e=document.querySelector('.card[data-k=temps]');return !e.style.transform&&!e.classList.contains('drag')})()`
          )
        );
        await shot('dropped');
      }
      // pinch with two touches
      const a = await box('.card[data-k=afc]'),
        a0 = a.w;
      await ev('printer.log.length=0');
      const tp = d => [
        { x: a.x - d, y: a.y, id: 1 },
        { x: a.x + d, y: a.y, id: 2 },
      ];
      await cmd('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: tp(40) });
      for (let d = 40; d <= 80; d += 8) {
        await cmd('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: tp(d) });
        await sleep(30);
      }
      await cmd('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await sleep(200);
      const a1 = (await box('.card[data-k=afc]')).w;
      ok('pinch to widen', a1 > a0 + 60, `${a0} -> ${a1}`);
      ok('pinch presses nothing', (await log()) == '', await log());
      await ev(`apply('Printing');open.push('macros');touched();paint()`);
      await sleep(150);
      ok('arrow shows there are more cards', !!(await box('#more-r')));
      await shot('more-cards');
      {
        const b = await box('.card[data-k=afc] .bd');
        await swipe(b.x, b.y, -200, 0);
        ok(
          'swipe sideways for more cards',
          (await ev('deck.scrollLeft')) > 60,
          await ev('deck.scrollLeft')
        );
        ok(
          'swiping presses nothing',
          (await log()) == '' && (await cards()) == 'print,temps,afc,cam,macros',
          await log()
        );
      }
      await ev('deck.scrollLeft=1e4');
      await sleep(100);
      {
        const b = await box('.mac');
        ok(
          'list fades where it goes on',
          await ev(`document.querySelector('.mac').classList.contains('dn')`)
        );
        await swipe(b.x - 40, b.y + 40, 0, -110);
        ok(
          'swipe up in a list',
          (await ev(`document.querySelector('.mac').scrollTop`)) > 30,
          await ev(`document.querySelector('.mac').scrollTop`)
        );
        ok('scrolling a list presses nothing', (await log()) == '', await log());
        await shot('list-scrolled');
      }
      await tap('[data-setup]');
      await tap('[data-tab="Temps"]');
      {
        const b = await box('#pop .scroll');
        await swipe(b.x - 150, b.y + 30, 0, -90);
        ok(
          'swipe up in Setup',
          (await ev(`document.querySelector('#pop .scroll').scrollTop`)) > 30
        );
      }
      await tap('[data-x]');
      // swiping the left side turns its pages, presses nothing, and never reaches STOP
      {
        await ev('page=0;paint()');
        const before = await cards(),
          at = await box('#rail [data-tog]'),
          sw = async (dy, y0) => {
            await swipe(at.x, y0 ?? at.y + 90, 0, dy);
            await sleep(400);
          },
          p = () => ev('page');
        await ev('printer.log.length=0');
        await sw(-80);
        ok(
          'swipe up on the left: layouts',
          (await p()) == 1 && !!(await box('[data-auto]')),
          await p()
        );
        ok(
          'and it presses nothing',
          (await cards()) == before && (await log()) == '',
          await cards()
        );
        await shot('rail-swiped');
        await sw(80, at.y + 10);
        ok('swipe down: back to the cards', (await p()) == 0 && (await cards()) == before);
        await sw(80, at.y + 10);
        ok(
          'nothing above the first page',
          (await p()) == 0 && (await ev(`!sliding&&!strip().style.transform`))
        );
        {
          const q = (x, y) => [{ x, y, id: 1 }],
            T = (type, touchPoints) => cmd('Input.dispatchTouchEvent', { type, touchPoints });
          await T('touchStart', q(at.x, at.y + 90));
          for (let i = 1; i <= 8; i++) {
            await T('touchMove', q(at.x, at.y + 90 - i * 10));
            await sleep(16);
          }
          await sleep(150);
          const r = await ev(
            `(()=>{const p=['.pg:not(.above):not(.below)','.pg.below'].map(q=>Math.round($(q).getBoundingClientRect().top)),o=$('.pgs').getBoundingClientRect();return [p[0]-Math.round(o.top),p.at(-1)-p[0],Math.round(o.height)+4].join()})()`
          );
          ok('the next page hangs on to the one you drag', /^-70,(\d+),\1$/.test(r), r);
          await shot('rail-halfway');
          await T('touchMove', q(at.x, at.y + 85));
          await sleep(120);
          await T('touchEnd', []);
          await sleep(400);
          ok('and goes back if you bring it back', (await p()) == 0 && (await cards()) == before);
        }
        await sw(-20);
        ok('a small wobble turns nothing', (await p()) == 0);
        for (let i = 0; i < 6; i++) await sw(-80);
        ok('and it ends at the last page', (await p()) == (await ev('lastPage')));
        await ev('page=0;paint()');
        const s = await box('#estop');
        await swipe(s.x, s.y, 0, -90);
        ok(
          'a swipe that starts on STOP turns no page and stops nothing',
          (await p()) == 0 && !(await log()).includes('emergency'),
          await log()
        );
        await ev('page=0;paint()');
      }
      await cmd('Emulation.setTouchEmulationEnabled', { enabled: false });
      // background
      await ev(`printer.scene('idle');arranged=Date.now()+1e6`);
      for (const k of (await cards()).split(',')) await tap(`#rail [data-tog=${k}]`);
      await sleep(200);
      ok('no cards shows the background', (await cards()) == '' && !!(await box('#bg .clk')));
      await look('bg-plain');
      await tap('[data-setup]');
      await tap('[data-tab="Background"]');
      await sleep(200);
      await look('setup-background');
      ok(
        'every built-in picture loads',
        await ev(
          `Promise.all(Object.keys(BUILTIN).map(n=>new Promise(r=>{const i=new Image();i.onload=()=>r(i.width>=1300&&i.height==320);i.onerror=()=>r(false);i.src=picUrl(n)}))).then(a=>a.length>=11&&a.every(x=>x))`
        )
      );
      ok(
        'and each one has its own button',
        await ev(`Object.keys(BUILTIN).every(n=>$('#pop [data-bg="'+n+'"]'))`)
      );
      await tap('[data-bg="pictures/ridge.jpg"]');
      await sleep(150);
      ok(
        'picture is written to the file',
        /^image: pictures\/ridge\.jpg\s/m.test(await ev('printer.conf'))
      );
      await tap('[data-x]');
      await sleep(300);
      ok('picture is shown', (await ev(`$('#bg').style.backgroundImage.length`)) > 50);
      await look('bg-ridge');
      await ev(`printer.scene('printing')`);
      await sleep(1300);
      await look('bg-printing');
      await tap('#rail [data-tog=temps]');
      ok('a card covers it again', await ev(`$('#bg').hidden`));
      await tap('#rail [data-tog=temps]');
      await pg(1);
      await pg(1);
      await tap('[data-save]');
      await tap('[data-new]');
      await ev('auto=true;page=0');
      await sleep(200);
      ok('an empty layout can be saved', /\]\ncards: none\n$/.test(await ev('printer.conf')));
      await ev(
        `printer.write('dashboard.conf',printer.conf.replace('pictures/ridge.jpg','gone.jpg'))`
      );
      await sleep(1300);
      ok(
        'a missing picture only warns',
        (await ev(`$('#toast').textContent`)).includes('gone.jpg') && !!(await box('#bg .clk'))
      );
      await ev(`printer.write('dashboard.conf',DEFAULT_CONF)`);
      await sleep(500);
      await ev('arranged=0;applied=null');
      await sleep(1300);
      // an expanded card next to an error
      await ev(`arranged=0;printer.scene('problem')`);
      await sleep(1300);
      await look('problem-cards');
      await ev(`open.includes('afc')||open.push('afc');paint()`);
      await tap('[data-full=afc]');
      await sleep(300);
      await tap('[data-full=afc]');
      await sleep(200);
      ok(
        'the filament path fits next to an error',
        (await ev(`!!document.querySelector('.flow')`)) && !!(await box('#alert p')),
        (await box('.card[data-k=afc]')).w
      );
      await look('problem-path');
      await tap('[data-fold]');
      await sleep(150);
      ok('the error folds to a strip', (await box('#alert')).w < 60);
      await look('problem-folded');
      await tap('[data-fold]');
      ok('and opens again', !!(await box('#alert p')));
      await ev(`full=null;expanded.clear();arranged=0;printer.scene('printing')`);
      await sleep(1300);
      // popouts
      await ev(`apply('Printing')`);
      await sleep(100);
      await tap('[data-full=temps]');
      await sleep(300);
      await tap('[data-full=temps]');
      await look('temps-full');
      await tap('#rail [data-tog=afc]');
      ok('side icon switches the expanded card', (await ev('full')) == 'afc');
      await tap('#rail [data-tog=afc]');
      ok(
        'side icon shrinks, never closes',
        (await ev('full')) == null && (await cards()) == 'print,temps,afc,cam',
        await cards()
      );
      ok('it stays expanded in place', await ev(`expanded.has('temps')`));
      await tap('[data-full=temps]');
      await sleep(300);
      ok(
        'no X on an expanded card',
        !(await box('.hd [data-tog]')) && !!(await box('[data-full=temps]'))
      );
      const g = await box('.gr canvas');
      await cmd('Input.dispatchMouseEvent', { type: 'mouseMoved', x: g.x, y: g.y });
      await sleep(100);
      await shot('graph-crosshair');
      await tap('[data-full=temps]');
      await sleep(300);
      await tap('[data-pad="Nozzle"]');
      await look('keypad');
      ok(
        'three one-tap temperatures and Off fit',
        await ev(
          `(()=>{const p=$('#pop').getBoundingClientRect(),b=[...document.querySelectorAll('#pop [data-q]')].map(x=>x.getBoundingClientRect()),n=$('#pop .big').getBoundingClientRect();return b.length==4&&b.every(r=>r.bottom<=p.bottom-8&&r.height>=44)&&n.bottom<=b[0].top})()`
        )
      );
      for (const k of '999') await tap(`[data-n="${k}"]`);
      ok(
        'keypad stops at the heater limit',
        (await ev(`document.querySelector('#pop .big').textContent`)) == '99°'
      );
      await ev('printer.log.length=0');
      await tap('[data-q="0"]');
      ok(
        'heater off mid-print asks first',
        (await log()) == '' &&
          (await ev(`document.querySelector('#pop').innerText`)).includes('A print is running')
      );
      await tap('[data-x]');
      await tap('[data-cancel]');
      await look('cancel-asks');
      await tap('[data-x]');
      ok('No means no', (await log()) == '');
      await tap('#d-scene [data-k=idle]');
      await sleep(300);
      await ev(`apply('Setup')`);
      await sleep(100);
      const tabs = await ev(
        `[...document.querySelectorAll('[data-grp]')].map(x=>x.dataset.grp).join()`
      );
      console.log('     macro groups when idle:', tabs);
      await tap('[data-grp="AFC"]');
      await look('macros-afc');
      await tap('[data-params="BT_LANE_MOVE"]');
      await look('macro-options');
      await tap('[data-p=DISTANCE]');
      await tap('[data-n="5"]');
      await tap('[data-n="0"]');
      await ev('printer.log.length=0');
      await tap('[data-run]');
      await sleep(100);
      ok(
        'macro runs with only what was typed',
        (await log()) == 'printer.gcode.script: BT_LANE_MOVE DISTANCE=50',
        await log()
      );
      ok(
        'cannot jog before homing',
        await ev(`[...document.querySelectorAll('[data-kind=jog]')].every(b=>b.disabled)`)
      );
      await ev(
        `printer.push({toolhead:{homed_axes:'xyz'}});window._lv=[prefs.level,prefs.levelName];prefs.level='QUAD_GANTRY_LEVEL';prefs.levelName='QGL';paint()`
      );
      await sleep(500);
      await look('move-homed');
      {
        const lay = () =>
          ev(`(()=>{const c=document.querySelector('.card[data-k=move]'),r=t=>{const e=[...c.querySelectorAll('[data-kind=jog]')].find(b=>b.innerText.trim()==t).getBoundingClientRect();return e},[yu,xl,yd,xr,zu,zd]=['Y+','X−','Y−','X+','Z+','Z−'].map(r),[h,l]=[...c.querySelectorAll('[data-kind=home]')].map(e=>e.getBoundingClientRect()),prefs=c.querySelector('.bd').getBoundingClientRect();
   return [yu.x==yd.x&&yu.bottom<yd.top,xl.right<yd.left&&yd.right<xr.left&&xl.y==yd.y&&xr.y==yd.y,zu.x==zd.x&&zu.bottom<zd.top&&zu.left-xr.right>15,h.top>yd.bottom&&l.top==h.top&&h.bottom<=prefs.bottom+1,[yu,xl,zu,h,l].every(b=>Math.min(b.width,b.height)>=43.5),[...c.querySelectorAll('.jog button')].every(b=>b.scrollWidth<=b.clientWidth)].join()})()`);
        const want = Array(6).fill('true').join();
        ok(
          'move: the arrows work once homed',
          await ev(`[...document.querySelectorAll('[data-kind=jog]')].every(b=>!b.disabled)`)
        );
        ok('move: arrow keys, Z apart, Home and level below', (await lay()) == want, await lay());
        await ev(
          `window._mv=[open.slice(),{...cardWidths},arranged];open=['print','temps','macros','move'];cardWidths.move=1;arranged=Date.now();paint()`
        );
        await sleep(200);
        await look('move-narrow');
        ok('move: also at its smallest', (await lay()) == want, await lay());
        await ev(`full='move';paint()`);
        await sleep(200);
        await look('move-full');
        ok(
          'move: full width is the expanded one, Home beside the arrows',
          (await lay()) == 'true,true,true,false,true,true' &&
            !!(await box('.card[data-k=move] .bed')),
          await lay()
        );
        await ev(`printer.log.length=0`);
        await tap('.jog .z .jup');
        await sleep(100);
        ok(
          'move: an arrow sends its own move',
          /G91\nG1 Z10 F900/.test(await log()) || (await log()).includes('G1 Z10 F900'),
          await log()
        );
        await sleep(300);
        await ev(
          `full=null;expanded.clear();open=_mv[0];Object.assign(cardWidths,_mv[1]);arranged=_mv[2];prefs.level=_lv[0];prefs.levelName=_lv[1];paint()`
        );
        await sleep(200);
      }
      await tap('[data-files]');
      await look('files');
      await tap('#pop [data-file]');
      await sleep(100);
      await look('file-ask');
      await ev('printer.log.length=0');
      await tap('[data-y]');
      await sleep(100);
      ok('print starts after the question', (await log()).startsWith('printer.print.start'));
      await tap('#d-scene [data-k=filament]');
      await sleep(200);
      await look('filament-loading');
      await ev('printer.log.length=0');
      await tap('[data-setup]');
      await tap('#estop');
      await sleep(1200);
      ok('a tap on STOP does nothing', (await log()) == '', await log());
      await shot('stop-tap');
      await press('#estop', 600);
      await sleep(700);
      ok('letting go early does nothing', (await log()) == '', await log());
      {
        const b = await box('#estop');
        await cmd('Input.dispatchMouseEvent', {
          type: 'mousePressed',
          x: b.x,
          y: b.y,
          button: 'left',
          clickCount: 1,
        });
        await sleep(600);
        await shot('stop-held');
        await sleep(550);
        ok(
          'a one-second hold stops, finger still down',
          (await log()) == 'printer.emergency_stop',
          await log()
        );
        await cmd('Input.dispatchMouseEvent', {
          type: 'mouseReleased',
          x: b.x,
          y: b.y,
          button: 'left',
          clickCount: 1,
        });
      }
      ok(
        'STOP works over an open popout, once',
        (await log()) == 'printer.emergency_stop',
        await log()
      );
      await sleep(1200);
      ok(
        'says Klipper stopped',
        (await ev(`document.querySelector('#alert').innerText`)).includes('Klipper stopped')
      );
      await shot('stopped');
      await ev(`printer.emit('close')`);
      await sleep(100);
      ok(
        'says it lost the printer',
        (await ev(`document.querySelector('#alert').innerText`)).includes('reach the printer')
      );
      await shot('offline');
      await ev(`lostAt-=11000;wake=0;tick()`);
      await sleep(200);
      ok(
        'then shows the background',
        !!(await box('#bg .clk')) &&
          (await ev(`$('#bg').innerText`)).includes('No connection') &&
          !(await box('#alert'))
      );
      await look('offline-bg');
      {
        const a = await ev(`camRun`);
        ok(
          'a lost connection asks for a new video',
          a > 0 &&
            (await ev(
              `camFresh('http://x/cam?action=stream')=='http://x/cam?action=stream&run='+camRun&&camFresh('http://x:8080/')=='http://x:8080/?run='+camRun`
            ))
        );
      }
      await ev(`printer.emit('open')`);
      await sleep(700);
      ok('and the cards when it is back', !(await box('#bg .clk')) && (await cards()).length > 0);
      await ev(`wake=0;printer.scene('asleep');tick()`);
      await sleep(400);
      ok('asleep shows the background', !!(await box('#bg .clk')) && !(await box('.card')));
      await look('asleep');
      {
        const b = await box('#bg');
        for (const type of ['mousePressed', 'mouseReleased'])
          await cmd('Input.dispatchMouseEvent', {
            type,
            x: b.x,
            y: b.y,
            button: 'left',
            clickCount: 1,
          });
        await sleep(200);
        ok('a tap brings the cards back', !(await box('#bg .clk')) && !!(await box('.card')));
      }
      await ev(`wake=0;tick()`);
      await sleep(200);
      const was = await cards();
      await tap('#rail [data-tog]');
      ok(
        'a side icon wakes it without closing a card',
        was.split(',').every(k => k) && (await cards()).includes(was) && !!(await box('.card')),
        was + ' -> ' + (await cards())
      );
      await ev(
        `wake=0;printer.scene('problem');printer.push({idle_timeout:{state:'Idle'}});tick()`
      );
      await sleep(200);
      ok('an error is never covered', !!(await box('#alert')) && !(await box('#bg .clk')));
      await ev(`wake=0;printer.scene('printing');tick()`);
      await sleep(300);
      ok('a print wakes it', !!(await box('.card')));
      // the setup guide on a printer that already has settings: only what was changed is written
      {
        await ev(`printer.scene('idle');wake=Date.now()+1e6;tick()`);
        await sleep(300);
        const old = await ev('printer.conf');
        await tap('[data-setup]');
        await tap('[data-tab="About"]');
        await look('setup-about-guide');
        await tap('[data-guide]');
        await look('guide-again');
        await tap('[data-go="0"]');
        const n = await ev(`+$('#pop .top').innerText.match(/of (\\d+)/)[1]`);
        for (let i = 1; i <= n; i++) {
          await look('guide-' + i);
          await tap(`[data-go="${i}"]`);
        }
        await look('guide-nothing');
        ok(
          'guide: nothing touched, nothing to save',
          !(await box('#pop [data-save]')) && (await ev('printer.conf')) == old
        );
        await tap('[data-go="1"]');
        await tap('[data-k=auto][data-v=false]');
        await tap(`[data-go="${n - 2}"]`);
        await ev(`$('[data-k=accent][data-v=red]').scrollIntoView({block:'center'})`);
        await sleep(150);
        await look('guide-looks');
        await tap('[data-k=accent][data-v=red]');
        await tap('[data-quit]');
        ok('guide: closing shows the changes first', !!(await box('#pop [data-save]')));
        await tap('[data-go="1"]');
        for (let i = n - 2; i >= 0; i--) await tap(`[data-go="${i}"]`);
        await tap('[data-name=sname]');
        await look('guide-keyboard');
        await ev(
          `for(const c of '⌫⌫⌫⌫⌫⌫hot end')document.querySelector('[data-c="'+(c==' '?'space':c)+'"]').click()`
        );
        await shot('guide-typed');
        await tap('[data-ok]');
        ok(
          'guide: the new name shows',
          (await ev(`$('[data-name=sname]').innerText`)).includes('Hot End')
        );
        {
          const b = await box('#shade');
          for (const type of ['mousePressed', 'mouseReleased'])
            await cmd('Input.dispatchMouseEvent', {
              type,
              x: 300,
              y: b.y,
              button: 'left',
              clickCount: 1,
            });
          await sleep(150);
          ok('guide: a tap beside it keeps it open', !!(await box('[data-name=sname]')));
        }
        for (let i = 1; i <= n; i++) await tap(`[data-go="${i}"]`);
        await look('guide-summary');
        ok('guide: nothing written before Save', (await ev('printer.conf')) == old);
        await tap('[data-save]');
        await sleep(400);
        const now = await ev('printer.conf'),
          A = old.split('\n'),
          B = now.split('\n'),
          d = A.flatMap((l, i) => (l == B[i] ? [] : [B[i].trim()]));
        ok(
          'guide: only those lines changed',
          A.length == B.length &&
            d.length == 5 &&
            d.some(x => x.startsWith('auto_layout: no')) &&
            d.some(x => x.startsWith('accent: red')) &&
            d.includes('[sensor Hot End]') &&
            d.some(x => x.startsWith('show: Hot End, Bed')),
          d.join(' | ') + ' ' + A.length + ' ' + B.length
        );
        ok(
          'guide: no complaints after',
          (await ev('problems().length')) == 0,
          await ev('problems().join()')
        );
      }
      // a new printer: the guide offers itself, but not during a print
      await cmd('Page.navigate', { url: 'about:blank' });
      await cmd('Page.navigate', {
        url: pathToFileURL(path.resolve('demo/ultrawide-dash-demo.html')).href + '#basic',
      });
      await sleep(2200);
      ok('guide: not while printing', !(await box('#pop [data-go]')));
      await ev(`printer.scene('idle')`);
      await sleep(1300);
      ok('guide: comes up on a new printer', !!(await box('#pop [data-asis]')));
      await look('guide-welcome');
      await ev(`printer.scene('printing')`);
      await sleep(1300);
      ok('guide: makes way for a print', !(await box('#pop [data-asis]')));
      await ev(`printer.scene('idle')`);
      await sleep(1300);
      ok('guide: asks once', !(await box('#pop [data-asis]')));
      await ev('guide()');
      await tap('[data-go="0"]');
      await look('guide-basic-1');
      await ev(
        `[...document.querySelectorAll('[data-name=sname]')].find(b=>b.dataset.n=='Nozzle 2').click()`
      );
      await ev(`for(const c of '⌫⌫⌫⌫⌫⌫⌫⌫bed')document.querySelector('[data-c="'+c+'"]').click()`);
      await tap('[data-ok]');
      ok('guide: no two with one name', (await ev(`$('#toast').textContent`)).includes('already'));
      await tap('[data-go="1"]');
      await tap('[data-q="0"]');
      await ev(
        `for(const c of '245')document.querySelector('#pad [data-n="'+c+'"]').click();document.querySelector('#pad [data-n=OK]').click()`
      );
      await look('guide-basic-2');
      const q3 = async (i, n) => {
        await tap(`[data-q="${i}"]`);
        await ev(
          `for(const c of '${n}')document.querySelector('#pad [data-n="'+c+'"]').click();document.querySelector('#pad [data-n=OK]').click()`
        );
      };
      await q3(2, '265');
      await look('guide-three');
      await tap('[data-q="0"]');
      await look('guide-pad');
      await tap('[data-none]');
      ok(
        'guide: a slot can be emptied',
        (await ev(`[0,1,2].map(i=>$('[data-q="'+i+'"]').innerText).join()`)) == '250°,265°,Not set'
      );
      await q3(0, '245');
      await q3(1, '250');
      await q3(2, '265');
      await tap('[data-go="2"]');
      await look('guide-basic-3');
      await ev(
        `for(const [i,n] of [[0,'Psu']])[...document.querySelectorAll('[data-l=sw]')].find(b=>b.dataset.n==n).click()`
      );
      await tap('[data-go="3"]');
      await look('guide-basic-4');
      await tap('[data-k=level][data-v=""]');
      await tap('[data-go="4"]');
      await look('guide-basic-5');
      await tap('[data-l=ok][data-n=Clean_Nozzle]');
      await tap('[data-go="5"]');
      await tap('[data-go="6"]');
      await tap('[data-go="7"]');
      await look('guide-basic-summary');
      await tap('[data-save]');
      await sleep(500);
      {
        const c = await ev('printer.conf');
        ok(
          'guide: a new file with the answers and everything that was found',
          c &&
            /\[sensor Nozzle\]\nsource: extruder\nquick: 245, 250, 265/.test(c) &&
            /\[switch Psu\]\non: /.test(c) &&
            /\nlevel: none/.test(c) &&
            /allow_while_printing: Clean_Nozzle/.test(c) &&
            c.includes('[layout Printing]') &&
            c.includes('lock_while_printing: *'),
          c
        );
        ok(
          'guide: the new file reads clean',
          (await ev('problems().length')) == 0,
          await ev('problems().join()')
        );
      }
    }
    // the console: the printer's lines, a keyboard that suggests, the same locks as the buttons
    {
      const kept = await ev(
        `JSON.stringify({open,arranged,auto,layName,changed,applied,full,text})`
      );
      await ev(
        `if(popOn)shut();printer.scene('idle');full=null;expanded.clear();arranged=Date.now()+1e6;open=['print','console'];touched();paint()`
      );
      await sleep(600);
      ok(
        'console: the lines from the printer',
        (await ev(`card('console').textContent`)).includes('Unknown command') &&
          (await ev(`!!card('console').querySelector('.clog .e')`))
      );
      ok(
        'console: recent commands under it',
        (await ev(
          `[...card('console').querySelectorAll('.crec button')].map(b=>b.textContent).join()`
        )) == 'M601,AFC_STATS,QUERY_PROBE,SET_FAN_SPEED FAN=Nevermore_V6 SPEED=1',
        await ev(
          `[...card('console').querySelectorAll('.crec button')].map(b=>b.textContent).join()`
        )
      );
      await tap('.card[data-k=console] .cin');
      await look('console-keyboard');
      const stop = await box('#estop'),
        pp = await ev(`$('#pop').getBoundingClientRect().left`);
      ok('console: STOP stays in sight', pp > stop.x + stop.w / 2, pp);
      for (const k of 'SET_F') await tap(`#pop [data-k="${k}"]`);
      ok(
        'console: typing finds the commands',
        (await ev(`$('#pop .kit b').textContent`)) == 'SET_FAN_SPEED' &&
          (await ev(`$('#pop .kit small').textContent`)).includes('fan')
      );
      await tap('#pop .kin');
      ok(
        'console: tapping the line takes the first',
        (await ev('consoleInput.cmd')) == 'SET_FAN_SPEED ',
        await ev('consoleInput.cmd')
      );
      ok(
        'console: then its options',
        (await ev(`[...document.querySelectorAll('#pop .kit b')].map(b=>b.textContent).join()`)) ==
          'FAN=,SPEED='
      );
      await tap('#pop .kit');
      const fans = await ev(`[...document.querySelectorAll('#pop .kit b')].map(b=>b.textContent)`),
        want = await ev(`namesOf('fan_generic')`);
      ok(
        'console: then the fans the printer has',
        want.length && want.every(f => fans.includes(f)),
        fans.join() + ' / ' + want.join()
      );
      await tap('#pop .kit');
      for (const k of ['S', 'P', 'E', 'E', 'D', '=', '1']) await tap(`#pop [data-k="${k}"]`);
      ok(
        'console: typed out',
        (await ev('consoleInput.cmd')) == `SET_FAN_SPEED FAN=${fans[0]} SPEED=1`,
        await ev('consoleInput.cmd')
      );
      await ev('printer.log.length=0');
      await tap('#pop [data-send]');
      await sleep(200);
      ok(
        'console: sent, and it stays open for the next',
        (await log()) == `printer.gcode.script: SET_FAN_SPEED FAN=${fans[0]} SPEED=1` &&
          (await ev(`popOn=='console'&&consoleInput.cmd==''`)),
        await log()
      );
      await tap('#pop [data-caps]');
      await tap('#pop [data-k="m"]');
      ok('console: small letters', (await ev('consoleInput.cmd')) == 'm');
      await tap('#pop [data-caps]');
      await tap('#pop [data-bk]');
      for (const k of 'M601') await tap(`#pop [data-k="${k}"]`);
      await tap('#pop [data-send]');
      await sleep(300);
      ok(
        'console: errors in red',
        (await ev(`conLog.slice(-1)[0].k`)) == 'e' && (await ev(`!!$('#pop .clog .e')`))
      );
      for (const k of ['G', '1', ' ']) await tap(`#pop [data-k="${k}"]`);
      ok(
        'console: G-code letters without =',
        (await ev(`[...document.querySelectorAll('#pop .kit b')].map(b=>b.textContent).join()`)) ==
          'X,Y,Z,E,F'
      );
      await ev(`consoleInput.cmd='';conDraw()`);
      const side = async () =>
        ev(
          `$('#pop .kpan').getBoundingClientRect().left<$('#pop .kside').getBoundingClientRect().left?'left':'right'`
        );
      ok('console: keyboard on the right', (await side()) == 'right');
      const g = await box('#kgrip');
      await drag(g.x, g.y, g.x - 400);
      await sleep(500);
      ok(
        'console: dragged to the left, and kept',
        (await side()) == 'left' && /keyboard: left/.test(await ev('text')),
        await side()
      );
      await tap('#kgrip');
      await sleep(500);
      ok(
        'console: a tap on the grip swaps back',
        (await side()) == 'right' && /keyboard: right/.test(await ev('text'))
      );
      await tap('#pop [data-size]');
      await sleep(400);
      ok(
        'console: wide, like a phone',
        await ev(`!!$('#pop .kfull')&&/keyboard_size: full/.test(text)`)
      );
      await look('console-wide');
      await tap('#pop [data-size]');
      await sleep(400);
      ok('console: and split again', await ev(`!!$('#pop .kwrap')`));
      await tap('#pop [data-x]');
      await ev(`printer.scene('printing')`);
      await sleep(1300);
      await ev(`arranged=Date.now()+1e6;open=['print','console'];touched();paint()`);
      await sleep(300);
      const sendNow = async g => {
        await ev(`printer.log.length=0;conOpen(${JSON.stringify(g)})`);
        await tap('#pop [data-send]');
        await sleep(300);
        return log();
      };
      ok('console: no homing during a print', (await sendNow('G28')) == '', await log());
      ok('console: no moves either', (await sendNow('G1 X10')) == '');
      ok(
        'console: fans are fine',
        (await sendNow('SET_FAN_SPEED FAN=Nevermore_V6 SPEED=0.5')).includes('SET_FAN_SPEED')
      );
      const mac = await ev(`Object.keys(macroDef).find(m=>macroLocked(m))`);
      ok('console: your macro locks count', !mac || (await sendNow(mac.toUpperCase())) == '', mac);
      await ev(`shut();printer.scene('idle')`);
      await sleep(1200);
      ok(
        'console: the left bar still fits',
        await ev(
          `(()=>{const p=$('#rail .pgs').getBoundingClientRect(),b=$('#rail [data-tog=console]').getBoundingClientRect();return b.bottom<=p.bottom+1})()`
        )
      );
      await ev(
        `Object.assign(window,{open:[],arranged:0});{const k=${kept};open=k.open;arranged=k.arranged;auto=k.auto;layName=k.layName;changed=k.changed;applied=k.applied;full=k.full;printer.write(FILE,k.text)};printer.scene('idle');paint()`
      );
      await sleep(1300);
    }
    // expanded cards: the expand button, what each card shows with room, and layouts that open cards expanded
    {
      await cmd('Page.navigate', { url: 'about:blank' });
      await cmd('Page.navigate', {
        url: pathToFileURL(path.resolve('demo/ultrawide-dash-demo.html')).href,
      });
      await sleep(1800);
      await ev('offered=true');
      const kept = await ev(
          `JSON.stringify({open,arranged,auto,layName,changed,applied,full,text})`
        ),
        L = async (o, e = []) => {
          await ev(
            `if(popOn)shut();wake=Date.now()+1e7;auto=false;arranged=Date.now()+1e6;full=null;open=${JSON.stringify(o)};expanded=new Set(${JSON.stringify(e)});cardWidths={};paint()`
          );
          await sleep(400);
        };
      await ev(`printer.scene('printing')`);
      await sleep(1300);
      await L(['print', 'temps', 'afc', 'cam']);
      await tap('[data-full=afc]');
      await sleep(300);
      ok(
        'expand: in place, the others stay',
        await ev(
          `expanded.has('afc')&&!full&&open.length==4&&!card('print').hidden&&!!card('afc').querySelector('.flow')`
        ),
        await ev(
          `JSON.stringify({exp:[...expanded],full,open,flow:!!card('afc').querySelector('.flow'),w:card('afc').offsetWidth})`
        )
      );
      ok(
        'expand: never narrower than its expanded size',
        (await ev(`card('afc').offsetWidth`)) >= 1040,
        await ev(`card('afc').offsetWidth`)
      );
      await tap('[data-full=afc]');
      await sleep(200);
      ok('expand: again, the whole screen', (await ev(`full`)) == 'afc');
      await tap('[data-full=afc]');
      await sleep(200);
      ok('expand: and back to normal', await ev(`!full&&!expanded.has('afc')`));
      await tap('[data-full=afc]');
      await ev(`saveLayout()`);
      await tap('#pop [data-new]');
      await sleep(500);
      ok(
        'expand: saving keeps it',
        /afc \d+ expanded/.test(await ev('text')),
        (await ev('text')).match(/My layout.*\n.*/)
      );
      await ev(`apply('Printing')`);
      await sleep(200);
      ok(
        'expand: a layout with it opens it expanded',
        await ev(
          `(apply(layName=Object.keys(prefs.layouts).find(n=>/^My layout/.test(n))),expanded.has('afc'))`
        )
      );
      await L(['print', 'cam'], ['print']);
      ok(
        'print: objects with Skip',
        (
          await ev(`[...card('print').querySelectorAll('.obj')].map(o=>o.textContent).join('|')`)
        ).startsWith('Desk traySkip|Pen cup #1 ● nowSkip'),
        await ev(`[...card('print').querySelectorAll('.obj')].map(o=>o.textContent).join('|')`)
      );
      await ev('printer.log.length=0');
      await tap('.card[data-k=print] [data-skip="CARD_STAND.STL_ID_2_COPY_0"]');
      ok(
        'print: skipping asks first',
        (await log()) == '' && (await ev(`$('#pop').textContent.includes('Skip Card stand?')`))
      );
      await tap('#pop [data-y]');
      await sleep(300);
      ok(
        'print: then skips it',
        (await log()) == 'printer.gcode.script: EXCLUDE_OBJECT NAME=CARD_STAND.STL_ID_2_COPY_0' &&
          (await ev(`card('print').querySelector('.obj.gone').textContent`)).includes('skipped'),
        await log()
      );
      ok(
        'print: the facts',
        (await ev(`card('print').querySelector('.facts').textContent`)).includes('layer') &&
          (await ev(`card('print').querySelector('.facts').textContent`)).includes('Done at')
      );
      await look('expanded-print');
      await L(['print', 'tune'], ['tune']);
      await ev('printer.log.length=0');
      await tap('.card[data-k=tune] .tbig .col:last-child .tune button:last-of-type');
      await sleep(300);
      ok(
        'tune: pressure advance live',
        (await log()) == 'printer.gcode.script: SET_PRESSURE_ADVANCE ADVANCE=0.022' &&
          (await ev(`card('tune').textContent.includes('0.022')`)),
        await log()
      );
      await ev('printer.log.length=0');
      await tap('.card[data-k=tune] .tfoot button');
      await sleep(200);
      ok(
        'tune: back to printer.cfg',
        (await log()).includes(
          'SET_PRESSURE_ADVANCE ADVANCE=0.02\nSET_VELOCITY_LIMIT VELOCITY=350 ACCEL=6000'
        ),
        await log()
      );
      await look('expanded-tune');
      await ev(
        `printer.push({extruder1:{pressure_advance:0.05},toolhead:{extruder:'extruder1'}});paint()`
      );
      await sleep(200);
      ok(
        'tune: follows the nozzle in use',
        await ev(`card('tune').textContent.includes('0.050')`),
        await ev(`card('tune').textContent`)
      );
      await ev(`printer.push({toolhead:{extruder:'extruder'}});paint()`);
      await L(['macros'], ['macros']);
      ok(
        'macros: every group at once',
        (await ev(`card('macros').querySelectorAll('.mgrid>.col').length`)) ==
          (await ev(`macroGroups().filter(x=>x.showInPrinting).length`))
      );
      ok(
        'move: nothing moves during a print',
        await ev(
          `(open=['move'],expanded=new Set(['move']),paint(),card('move').querySelector('[data-bed]').disabled||[...card('move').querySelectorAll('button')].find(b=>b.textContent=='Go there').disabled)`
        )
      );
      await ev(`printer.scene('idle')`);
      await sleep(1300);
      await ev(`printer.push({toolhead:{homed_axes:'xyz'}})`);
      await L(['move', 'temps'], ['move']);
      const bd = await box('.card[data-k=move] [data-bed]');
      for (const type of ['mousePressed', 'mouseReleased'])
        await cmd('Input.dispatchMouseEvent', {
          type,
          x: bd.x - bd.w / 4,
          y: bd.y + bd.h / 4,
          button: 'left',
          clickCount: 1,
        });
      await sleep(200);
      const sp = await ev('spot');
      ok(
        'move: a tap on the bed picks the spot',
        sp && Math.abs(sp[0] - 88) <= 2 && Math.abs(sp[1] - 88) <= 2,
        sp
      );
      await ev('printer.log.length=0');
      await tap('.card[data-k=move] .mspot .go');
      await sleep(200);
      ok('move: Go there', (await log()).includes(`G1 X${sp[0]} Y${sp[1]} F6000`), await log());
      await ev(
        `printer.push({toolhead:{axis_minimum:[-120,-120,0,0],axis_maximum:[120,120,300,0]}})`
      );
      ok(
        "move: the bed size comes from Klipper's axis limits",
        (await ev('JSON.stringify(bedBox())')) == '[-120,120,-120,120]',
        await ev('JSON.stringify(bedBox())')
      );
      await ev(`printer.push({toolhead:{axis_minimum:[0,0,-5,0],axis_maximum:[350,350,310,0]}})`);
      await look('expanded-move');
      await ev(`apply('Printing')`);
      await tap('[data-setup]');
      await tap('[data-tab="Layouts"]');
      await look('setup-layouts');
      await tap('#pop [data-lx="Printing"][data-lk="cam"]');
      await sleep(400);
      ok(
        'setup: a card set to expanded in a layout',
        /\[layout Printing\]\ncards: [^\n]*cam 370 expanded/.test(await ev('text')) &&
          (await ev(`expanded.has('cam')`)),
        (await ev('text')).match(/\[layout Printing\]\n.*/)
      );
      await tap('#pop [data-lx="Printing"][data-lk="cam"]');
      await sleep(400);
      ok('setup: and back', !/cam 370 expanded/.test(await ev('text')));
      await tap('#pop [data-x]');
      await ev(
        `{const k=${kept};printer.write(FILE,k.text);open=k.open;arranged=k.arranged;auto=k.auto;layName=k.layName;changed=k.changed;applied=k.applied;full=k.full;expanded=new Set()};printer.scene('idle');paint()`
      );
      await sleep(1300);
    }
    // the Spools card, with the pretend NFC reader of the demo
    {
      await ev(
        `printer.scene('idle');open=['spools','afc'];auto=false;expanded=new Set();full=null;SP.view='home';paint()`
      );
      await sleep(600);
      const log = () => ev('printer.log.join("\\n")');
      ok(
        'spools: reader shown',
        /Hold a spool to the reader/.test(await ev(`card('spools').textContent`))
      );
      await ev(`printer.tap('04D2D2E1F0A9C1')`);
      // a busy computer can take longer than 0.4 s to draw the first one
      for (let i = 0; i < 30 && !/Inland/.test(await ev(`card('spools').textContent`)); i++)
        await sleep(100);
      ok(
        'spools: a tap opens the spool',
        /Inland ABS Natural/.test(await ev(`card('spools').textContent`))
      );
      // the command goes out just after the spool is drawn
      for (let i = 0; i < 30 && !/SET_NEXT_SPOOL_ID/.test(await log()); i++) await sleep(100);
      ok('spools: and makes it the next load', /SET_NEXT_SPOOL_ID SPOOL_ID=2$/m.test(await log()));
      await ev(`printer.fill('lane3')`);
      await sleep(400);
      ok(
        'spools: the lane gets it',
        (await ev(`klipperStatus['AFC_stepper lane3'].spool_id`)) == 2
      );
      ok(
        'spools: and the card says so',
        /Lane 3 is set to #2/.test(await ev(`card('spools').textContent`))
      );
      // a queue set somewhere else (a phone scan) is followed, and a tap that replaces it says so
      await ev(`printer.gcode('SET_NEXT_SPOOL_ID SPOOL_ID=3')`);
      await sleep(300);
      ok('spools: follows a queue set elsewhere', (await ev('SP.queued')) == 3);
      await ev(`SP.sel=4;SP.view='spool';paint()`);
      await sleep(300);
      await tap(`#scr [data-sp="queue"][data-v="4"]`);
      await sleep(400);
      ok(
        'spools: names the spool it replaced',
        /instead of #3/.test(await ev(`card('spools').textContent`))
      );
      await tap(`#scr [data-sp="undoq"]`);
      await sleep(400);
      ok(
        'spools: undo puts the old one back',
        /SET_NEXT_SPOOL_ID SPOOL_ID=3$/m.test(await log()) && (await ev('SP.queued')) == 3
      );
      // a tap never replaces a queued spool without asking
      await ev(
        `printer.rpc('server.spoolman.proxy',{request_method:'POST',path:'/v1/spool/4/tag',body:{uid:'04AAAA00000004',format:'ntag'}})`
      );
      await ev(`printer.tap('04AAAA00000004')`);
      await sleep(400);
      ok(
        'spools: a tap asks before replacing the queue',
        /#3 is already queued/.test(await ev(`$('#pop').textContent`))
      );
      await tap('#pop [data-i="0"]');
      await sleep(300);
      ok('spools: Keep keeps it', (await ev('SP.queued')) == 3);
      await ev(`printer.tap('04AAAA00000004')`);
      await sleep(400);
      await tap('#pop [data-i="1"]');
      await sleep(400);
      ok('spools: and yes replaces it', (await ev('SP.queued')) == 4);
      await ev(`printer.gcode('SET_NEXT_SPOOL_ID')`);
      await sleep(300);
      ok('spools: and a clear is followed too', (await ev('SP.queued')) === null);
      // a restart of the screen: the queue comes back from Moonraker's console history
      await ev(`printer.gcode('SET_NEXT_SPOOL_ID SPOOL_ID=4')`);
      await sleep(200);
      await ev(`SP.queued=null;SP.heard=false;spKlipperReady(true)`);
      await sleep(300);
      ok('spools: after a restart it reads the queue back', (await ev('SP.queued')) == 4);
      await ev(`printer.gcode('SET_NEXT_SPOOL_ID SPOOL_ID=2')`);
      await sleep(200);
      await ev(`SP.queued=null;SP.heard=false;spKlipperReady(true)`);
      await sleep(300);
      ok('spools: unless a lane took it already', (await ev('SP.queued')) === null);
      await ev(`printer.gcode('SET_NEXT_SPOOL_ID SPOOL_ID=4')`);
      await sleep(200);
      await ev(`spKlipperReady(false)`);
      ok('spools: a Klipper restart forgets it', (await ev('SP.queued')) === null);
      await ev(`printer.gcode('SET_NEXT_SPOOL_ID')`);
      await ev(`printer.tap('04A1B2C3D4E5F6')`);
      await sleep(400);
      ok('spools: a spool in a lane is only shown', !/SPOOL_ID=10/.test(await log()));
      await ev(`printer.tap('04BEEF00C0FFEE')`);
      await sleep(400);
      ok(
        'spools: a new tag offers a new spool',
        /New tag/.test(await ev(`card('spools').textContent`))
      );
      // a tag that moved too soon isn't called blank, and fills in when the reader gets the rest
      const tagText = async (o, sp) => {
        await ev(
          `spTag({uid:'04BEEF00C0FFEE',tech:'nfc-a',type:'ntag215',records:[],content:null,spoolman:{matched_spool_id:null},...${JSON.stringify(o)}});draw()`
        );
        await sleep(200);
        return ev(`card('spools').textContent`);
      };
      const unread = await tagText({ ndef_status: 'read_failed' });
      await shot('spools-unread-tag');
      ok(
        'spools: a tag that could not be read is not called blank',
        /Moved too soon to read/.test(unread) && !/Blank|New tag/.test(unread),
        unread.slice(0, 200)
      );
      ok(
        'spools: its contents show once the reader has them',
        /Holds an old link to spool #6/.test(
          await tagText({
            ndef_status: 'ok',
            records: [{ kind: 'uri' }],
            content: { format: 'spool_id_link', spool_id: 6 },
          })
        )
      );
      ok(
        'spools: a tag with something else on it is not called blank',
        /not for spools/.test(
          await tagText({
            ndef_status: 'ok',
            records: [{ kind: 'uri', value: 'https://example.com' }],
          })
        )
      );
      ok(
        'spools: an empty tag is',
        /Blank, and not in Spoolman/.test(await tagText({ ndef_status: 'no_ndef' }))
      );
      await tap(`#scr [data-sp="define"]`);
      await tap(`#scr [data-sp="fil"][data-v="5"]`);
      await tap(`#scr [data-sp="amt"][data-v="500"]`);
      await tap(`#scr [data-sp="to3"]`);
      ok(
        'spools: asks if it loads next',
        /Load this spool next\?/.test(await ev(`card('spools').textContent`))
      );
      await tap(`#scr [data-sp="savenext"]`);
      await sleep(400);
      const l = await log();
      ok(
        'spools: saved with its tag',
        /POST \/v1\/spool \{"filament_id":5,"initial_weight":1000,"remaining_weight":500/.test(l) &&
          /POST \/v1\/spool\/\d+\/tag \{"uid":"04BEEF00C0FFEE"/.test(l),
        l.slice(-300)
      );
      ok('spools: and loads next', /SET_NEXT_SPOOL_ID SPOOL_ID=\d+$/m.test(l));
      await ev(`printer.tap('04D00DFEED1234',{format:'spool_id_link',spool_id:6})`);
      await sleep(400);
      await tap(`#scr [data-sp="pick"]`);
      await tap(`#scr [data-sp="open"][data-v="9"]`);
      ok(
        'spools: a spool with a tag asks first',
        /already has a tag/.test(await ev(`$('#pop').textContent`))
      );
      await tap('#pop [data-i="0"]');
      // the lanes on the first page: one with filament but no spool stands out, and asks which spool it is
      const bare = `printer.push({'AFC_stepper lane2':{load:true,prep:true,spool_id:null,material:'',weight:950}});SP.view='home';paint()`,
        inTwo = () => ev(`klipperStatus['AFC_stepper lane2'].spool_id`);
      await ev(`open=['spools'];expanded.add('spools');${bare}`);
      await sleep(400);
      ok(
        'spools: a lane shows its spool number and color, without the maker',
        /^Lane 1 #\d+/.test(
          await ev(`card('spools').querySelector('.sp-in button').textContent`)
        ) && !/Polymaker/.test(await ev(`card('spools').querySelector('.sp-in').textContent`))
      );
      ok(
        'spools: a long name with every mark fits its tile',
        await ev(`(() => {
          const s = SP.spools.find(x => spLaneOf(x.id)), was = [s.filament.name, s.tags];
          s.filament.name = 'PolyLite Galaxy Dark Turquoise Sparkle ABS Pro';
          s.tags = [{ uid: '04AABBCC' }];
          draw();
          const t = card('spools').querySelector('.sp-tile[data-v="' + s.id + '"]'),
            fits = !!t && t.querySelector('.sp-t').offsetHeight <= t.clientHeight - 4 && t.querySelector('b').offsetHeight > 25;
          [s.filament.name, s.tags] = was;
          draw();
          return fits;
        })()`)
      );
      ok(
        'spools: the first page lists every lane',
        (await ev(`card('spools').querySelectorAll('.sp-in button').length`)) == 4
      );
      ok(
        'spools: a lane without a spool says so',
        /Lane 2\s*No spool set/.test(await ev(`card('spools').textContent`))
      );
      await look('spools-lanes');
      await ev(
        `SP.sel=SP.spools.find(x=>spLaneOf(x.id)&&(x.tags||[]).length).id;SP.view='spool';draw()`
      );
      await sleep(400);
      const wrapped = `[...document.querySelectorAll('#scr .sp-acts .r button')].filter(b=>{const r=document.createRange();r.selectNodeContents(b);return r.getClientRects().length!=1||r.getBoundingClientRect().width>b.clientWidth-8}).map(b=>b.textContent).join()`;
      ok(
        "spools: a spool's four buttons fit on one line each",
        (await ev(`document.querySelectorAll('#scr .sp-acts .r button').length`)) == 4 &&
          (await ev(wrapped)) == '',
        await ev(wrapped)
      );
      await look('spools-spool');
      await ev(`SP.view='home';draw()`);
      await sleep(400);
      await tap('#scr [data-sp="fill"][data-v="lane2"]');
      await sleep(300);
      ok(
        'spools: and asks which one it is',
        /Which spool is in lane 2\?/.test(await ev(`card('spools').textContent`))
      );
      await tap('#scr [data-sp="open"][data-v="9"]');
      await sleep(400);
      ok(
        'spools: picking one tells AFC',
        /SET_SPOOL_ID LANE=lane2 SPOOL_ID=9$/m.test(await log()) && (await inTwo()) == 9
      );
      await ev(bare);
      await tap('#scr [data-sp="fill"][data-v="lane2"]');
      await ev(`printer.tap('04AAAA00000004')`);
      await sleep(400);
      ok('spools: or hold it to the reader', (await inTwo()) == 4, String(await inTwo()));
      await ev(bare);
      await tap('#scr [data-sp="fill"][data-v="lane2"]');
      await ev(`printer.tap('04D2D2E1F0A9C1')`);
      await sleep(400);
      ok('spools: not one that is in another lane', (await inTwo()) === null);
      await ev(`printer.scene('printing');${bare}`);
      await sleep(400);
      ok(
        'spools: and not while printing',
        await ev(`card('spools').querySelector('[data-sp=fill][data-v=lane2]').disabled`)
      );
      await ev(`printer.scene('printing');SP.sel=2;SP.view='spool';expanded.add('spools');paint()`);
      await sleep(400);
      ok(
        'spools: lanes locked while printing',
        await ev(`[...card('spools').querySelectorAll('[data-sp=lane]')].every(b=>b.disabled)`)
      );
      await ev(`printer.scene('idle');open=[];expanded=new Set();SP.view='home';paint()`);
    }
    // Spools full screen (the default): alone, and closing it brings back what was there
    {
      await ev(
        `printer.scene('idle');spGiveBack();auto=false;open=['print','temps'];expanded=new Set();full=null;SP.view='home';paint()`
      );
      await sleep(500);
      await tap('#rail [data-tog="spools"]');
      await sleep(400);
      ok('spools: opens alone, full screen', (await ev(`open.join()+'/'+full`)) == 'spools/spools');
      ok('spools: no expand button then', await ev(`$('[data-k="spools"] [data-full]').hidden`));
      await tap('[data-k="spools"] .hd [data-tog="spools"]');
      await sleep(400);
      ok(
        'spools: closing brings the cards back',
        (await ev(`open.join()+'/'+full`)) == 'print,temps/null'
      );
      // a slow finger: the button has to stay put while the card is drawn again
      await tap('#rail [data-tog="spools"]');
      await sleep(400);
      const x = await box('[data-k="spools"] .hd [data-tog="spools"]');
      for (const type of ['mousePressed', 'mouseReleased']) {
        await cmd('Input.dispatchMouseEvent', {
          type,
          x: x.x,
          y: x.y,
          button: 'left',
          clickCount: 1,
        });
        await sleep(type == 'mousePressed' ? 1200 : 300);
      }
      ok('spools: a slow press closes it too', (await ev('open.join()')) == 'print,temps');
      await tap('#rail [data-tog="spools"]');
      await sleep(300);
      await tap('#rail [data-tog="temps"]');
      await sleep(400);
      ok('spools: another card brings them back too', (await ev('open.join()')) == 'print,temps');
      await ev(`auto=true;applied=null;arranged=0;tick()`);
      await sleep(500);
      const was = await ev('open.join()');
      await tap('#rail [data-tog="spools"]');
      await sleep(300);
      ok('spools: Auto waits while it is open', (await ev('auto')) === false);
      await tap('[data-k="spools"] .hd [data-tog="spools"]');
      await sleep(500);
      ok(
        'spools: and comes back after',
        (await ev('auto')) === true && (await ev('open.join()')) == was,
        await ev('open.join()')
      );
      await ev(`auto=false;open=['print','temps'];paint()`);
      await ev(`printer.tap('04D2D2E1F0A9C1')`);
      await sleep(400);
      ok('spools: a tag tap opens it', (await ev(`open.join()+'/'+full`)) == 'spools/spools');
      await ev(`spGiveBack();prefs.spFull=false;open=['print','temps'];paint()`);
      await tap('#rail [data-tog="spools"]');
      await sleep(300);
      ok(
        'spools: full_screen no keeps it a card',
        (await ev('open.join()')) == 'print,temps,spools'
      );
      await ev(`prefs.spFull=true;open=[];paint()`);
    }
    // the Spools card when things go wrong, or out of order
    {
      const LANES = ['lane1', 'lane2', 'lane3', 'lane4'],
        text = () => ev(`card('spools').textContent`),
        toast = () => ev(`$('#toast').textContent`),
        inLane = l => ev(`klipperStatus['AFC_stepper ${l}'].spool_id`),
        sent = async re => ((await ev('printer.log.join("\\n")')).match(re) || []).length,
        reader = (event, data) =>
          ev(
            `printer.emit('notify_agent_event',${JSON.stringify({ agent: 'tophat-nfc', event, data })})`
          ),
        tagSays = (uid, spoolman) =>
          reader('tag', {
            uid,
            tech: 'nfc-a',
            type: 'ntag215',
            records: [],
            content: null,
            spoolman,
          });
      const fresh = async (cards = `['print','temps']`) => {
        await ev(
          `if(popOn)shut();spGiveBack();printer.scene('idle');printer.log.length=0;$('#toast').textContent='';auto=false;open=${cards};` +
            `expanded=new Set();full=null;SP.view='home';SP.lane=SP.wiz=SP.tag=null;SP.linking=false;paint()`
        );
        for (const l of LANES)
          await ev(
            `printer.push({'AFC_stepper ${l}':{load:true,prep:true,spool_id:null,material:'',weight:950}})`
          );
        await ev(`printer.gcode('SET_NEXT_SPOOL_ID')`);
        await ev(`spGet(true)`);
        await sleep(300);
        await ev(`printer.log.length=0`);
      };
      // a queued spool that is put in a lane by hand
      await fresh(`['spools']`);
      await ev(`printer.gcode('SET_NEXT_SPOOL_ID SPOOL_ID=6')`);
      await ev(`SP.sel=6;SP.view='spool';expanded.add('spools');paint()`);
      await sleep(300);
      await tap('#scr [data-sp="lane"][data-v="lane2"]');
      await sleep(500);
      await ev(`printer.fill('lane3')`);
      await sleep(300);
      ok(
        'spools: put in by hand, the next lane does not get it too',
        (await inLane('lane2')) == 6 && (await inLane('lane3')) === null,
        `${await inLane('lane2')} ${await inLane('lane3')}`
      );
      // the tag of a used-up spool, on a new one, with an impatient finger
      await fresh();
      await ev(`printer.tap('04FF00112233AA')`);
      await sleep(400);
      await tap('#pop [data-i="1"]');
      await sleep(300);
      ok('spools: says whose tag it is', /Linked to spool #5/.test(await text()), await text());
      await look('spools-tag-taken');
      const n = await ev('SP.spools.length');
      await tap('#scr [data-sp="define"]');
      await tap('#scr [data-sp="fil"][data-v="5"]');
      await tap('#scr [data-sp="amt"][data-v="500"]');
      await tap('#scr [data-sp="to3"]');
      ok('spools: and that it moves', /from #5/.test(await text()), await text());
      await ev(`spoolsTap({sp:'save'});SP.wiz&&spoolsTap({sp:'save'})`);
      await sleep(500);
      ok(
        'spools: a double tap saves one spool',
        (await ev('SP.spools.length')) == n + 1,
        String((await ev('SP.spools.length')) - n)
      );
      ok(
        'spools: and it has the tag now',
        await ev(`spHolder('04FF00112233AA').id==SP.sel&&!spById(5).tags.length&&SP.view=='spool'`)
      );
      // a tag that Spoolman has on a filament
      await fresh();
      await ev(
        `printer.rpc('server.spoolman.proxy',{request_method:'POST',path:'/v1/filament/3/tag',body:{uid:'04F1F1F1F1F1F1',format:'ntag'}})`
      );
      await ev(`spGet(true)`);
      await ev(`printer.tap('04F1F1F1F1F1F1')`);
      await sleep(300);
      const n2 = await ev('SP.spools.length');
      await tap('#scr [data-sp="define"]');
      await tap('#scr [data-sp="fil"][data-v="3"]');
      await tap('#scr [data-sp="amt"][data-v="1000"]');
      await tap('#scr [data-sp="to3"]');
      if (await ev(`!!card('spools').querySelector('[data-sp=dupok]')`))
        await tap('#scr [data-sp="dupok"]');
      await tap('#scr [data-sp="save"]');
      await sleep(500);
      ok(
        'spools: a tag on a filament asks',
        /belongs to a filament/.test(await ev(`$('#pop').textContent`)),
        await toast()
      );
      await tap('#pop [data-i="1"]');
      await sleep(600);
      ok(
        'spools: and moves, with one spool made',
        (await ev(`(spHolder('04F1F1F1F1F1F1')||{}).id==SP.sel`)) &&
          (await ev('SP.spools.length')) == n2 + 1 &&
          (await sent(/POST \/v1\/spool\/\d+\/tag/g)) == 2
      );
      // a lane, or a tag, being picked when the card is closed
      await fresh();
      await tap('#rail [data-tog="spools"]');
      await sleep(300);
      await tap('#scr [data-sp="fill"][data-v="lane2"]');
      await tap('[data-k="spools"] .hd [data-tog="spools"]');
      await sleep(300);
      await ev(`printer.tap('04D2D2E1F0A9C1')`);
      await sleep(400);
      ok(
        'spools: closed while picking, a later tag is just a tag',
        (await inLane('lane2')) === null && (await ev(`SP.view+SP.sel+' '+SP.queued`)) == 'spool2 2'
      );
      await fresh();
      await ev(`printer.tap('04C0C0C0C0C001')`);
      await sleep(300);
      await tap('#scr [data-sp="pick"]');
      await tap('[data-k="spools"] .hd [data-tog="spools"]');
      await sleep(300);
      await ev(`printer.tap('04C0C0C0C0C002')`);
      await sleep(300);
      ok('spools: and a new one is that one', /04C0C0C0C0C002/.test(await text()), await text());
      await fresh(`['spools']`);
      await ev(`expanded.add('spools');paint()`);
      await tap('#scr [data-sp="fill"][data-v="lane2"]');
      await ev(`paint()`);
      ok('spools: a pick waits', (await ev('SP.lane')) == 'lane2');
      await ev(`wake=Date.now()-61000;paint()`);
      ok('spools: but not for ever', (await ev('SP.lane')) === null);
      // the settings are read again (also after a dropped connection) while Spools has the screen
      await fresh();
      await ev(`auto=true;applied=null;arranged=0;tick()`);
      await sleep(400);
      const was = await ev('open.join()');
      await tap('#rail [data-tog="spools"]');
      await sleep(300);
      await ev(`useConf()`);
      await sleep(400);
      ok(
        'spools: stays through a reconnect',
        (await ev(`open.join()+'/'+full`)) == 'spools/spools'
      );
      await tap('[data-k="spools"] .hd [data-tog="spools"]');
      await sleep(400);
      ok(
        'spools: and the cards and Auto come back',
        (await ev(`open.join()+' '+auto`)) == was + ' true',
        await ev(`open.join()+' '+auto`)
      );
      await tap('#rail [data-tog="spools"]');
      await sleep(300);
      await ev(`auto=false;apply('Printing')`);
      await sleep(300);
      await tap('#rail [data-tog="move"]');
      await sleep(300);
      ok(
        'spools: a layout picked meanwhile stays',
        (await ev(`layName+' '+auto+' '+open.includes('move')`)) == 'Printing false true',
        await ev(`layName+' '+auto+' '+open.join()`)
      );
      // a lane takes the queued spool while the card is closed, and the lane is empty again later
      await fresh();
      await ev(`printer.gcode('SET_NEXT_SPOOL_ID SPOOL_ID=6')`);
      await sleep(200);
      await ev(`printer.fill('lane3')`);
      await sleep(300);
      await ev(`printer.push({'AFC_stepper lane3':{load:false,prep:false,spool_id:null}})`);
      await sleep(200);
      ok('spools: a closed card sees the lane take it', (await ev('SP.queued')) === null);
      await ev(`SP.heard=false;spKlipperReady(true)`);
      await sleep(300);
      ok('spools: also after a restart of the screen', (await ev('SP.queued')) === null);
      // a tag while another question is open
      await fresh();
      await tap('[data-setup]');
      await sleep(300);
      await ev(`printer.tap('04D2D2E1F0A9C1')`);
      await sleep(300);
      ok(
        'spools: a tag waits for the open question',
        !(await sent(/SET_NEXT_SPOOL_ID/g)) &&
          /Close this first/.test(await toast()) &&
          (await ev('popOn'))
      );
      // Spoolman does not answer the reader
      await fresh();
      await tagSays('04D2D2E1F0A9C1', { error: 'timeout' });
      await sleep(300);
      ok('spools: a failed lookup still knows its spool', (await ev('SP.view+SP.sel')) == 'spool2');
      await tagSays('04E0E0E0E0E0E0', { error: 'timeout' });
      await sleep(300);
      ok(
        'spools: or says it failed',
        /could not look it up: timeout/.test(await text()),
        await text()
      );
      // the reader's own state
      await fresh(`['spools']`);
      await reader('several', { count: 1 });
      ok('spools: one tag left is not two', !/Two tags/.test(await toast()));
      await reader('several', { count: 2 });
      ok('spools: two are', /Two tags/.test(await toast()));
      await reader('reader', { connected: true, port: 'x', reader: false });
      await sleep(200);
      ok('spools: says when the NFC board is dead', /NFC board does not answer/.test(await text()));
      await look('spools-dead-reader');
      await reader('disconnected');
      await sleep(200);
      ok('spools: and when the service stops', !/Hold a spool to the reader/.test(await text()));
      await reader('reader', { connected: true, port: 'demo' });
      // a spool Spoolman has no weight for
      await fresh(`['spools']`);
      await ev(
        `printer.rpc('server.spoolman.proxy',{request_method:'PATCH',path:'/v1/spool/3',body:{initial_weight:null,remaining_weight:null}})`
      );
      await ev(`spGet(true)`);
      await ev(`SP.sel=3;SP.view='spool';expanded.add('spools');paint()`);
      await sleep(300);
      ok('spools: an unknown weight is not 0 g', /\? g/.test(await text()));
      await look('spools-no-weight');
      await tap('#scr [data-sp="weigh"]');
      for (const k of ['7', '0', '0', 'Set']) await tap(`#pop [data-n="${k}"]`);
      await sleep(400);
      ok('spools: weighing sets it', (await ev('spById(3).remaining_weight')) > 0, await toast());
      await ev(
        `printer.rpc('server.spoolman.proxy',{request_method:'PATCH',path:'/v1/spool/3',body:{initial_weight:null,remaining_weight:null}})`
      );
      await ev(`spGet(true)`);
      await tap('#scr [data-sp="usedup"]');
      await tap('#pop [data-i="1"]');
      await sleep(400);
      ok('spools: used up without a weight', await ev('spById(3).archived'), await toast());
      // colors: the maker's own, a custom one, and another color for a spool
      const pickColor = async n => {
        await ev(
          `[...document.querySelectorAll('#scr [data-sp=ccat]')].find(b=>b.textContent.trim()==${JSON.stringify(n)}).scrollIntoView({block:'center'})`
        );
        await sleep(150);
        await tap(
          `#scr [data-sp="ccat"][data-v="${await ev(`[...document.querySelectorAll('#scr [data-sp=ccat]')].find(b=>b.textContent.trim()==${JSON.stringify(n)}).dataset.v`)}"]`
        );
      };
      const newFilament = async (brand, material) => {
        await ev(`SP.wiz=null;spGo('home');draw()`);
        await sleep(200);
        await tap('#scr [data-sp="define"]');
        await tap('#scr [data-sp="newfil"]');
        await tap(`#scr [data-sp="nv"][data-v="${brand}"]`);
        await tap(`#scr [data-sp="nm"][data-v="${material}"]`);
        await look(`spools-new-${material.toLowerCase()}`);
        await tap('#scr [data-sp="tocol"]');
        await sleep(400);
      };
      const foot = () => ev(`document.querySelector('#scr .sp-foot').textContent`),
        disabled = act => ev(`document.querySelector('#scr [data-sp=${act}]').disabled`);
      await fresh();
      await tap('#rail [data-tog="spools"]');
      await sleep(300);
      await newFilament(2, 'ABS');
      ok(
        "colors: the maker's own list",
        (await ev(`document.querySelectorAll('#scr [data-sp=ccat]').length`)) == 28 &&
          (await disabled('savefil'))
      );
      await pickColor('Dark Gray');
      ok(
        'colors: says what was picked',
        /^PolyLite Dark Gray ABS#474648/.test(await foot()),
        await foot()
      );
      await look('spools-colors');
      const top = () => ev(`document.querySelector('#scr .sp-cols').scrollTop`);
      await pickColor('Purple');
      const y = await top();
      await sleep(1300);
      ok(
        'colors: the list stays where it was scrolled',
        y > 50 && (await top()) == y,
        `${y} ${await top()}`
      );
      await pickColor('Dark Gray');
      await tap('#scr [data-sp="savefil"]');
      await sleep(400);
      const made = `SP.filaments[SP.filaments.length-1]`;
      ok(
        "colors: saved with the maker's name, color and empty spool",
        /POST \/v1\/filament \{"name":"PolyLite Dark Gray ABS","vendor_id":2,"material":"ABS","color_hex":"474648".*"density":1.12.*"spool_weight":140.*"external_id":"polymakerabspolylitedarkgrey"/.test(
          await ev('printer.log.join("\\n")')
        ) && (await ev('SP.wiz.step')) == 2,
        await ev('printer.log.join("\\n")')
      );
      const n3 = await ev('SP.filaments.length');
      await newFilament(2, 'ABS');
      await pickColor('Dark Gray');
      await tap('#scr [data-sp="savefil"]');
      await sleep(400);
      ok(
        'colors: the same one again is not made twice',
        (await ev('SP.filaments.length')) == n3 &&
          (await ev(`SP.wiz.fil==${made}.id&&SP.wiz.step==2`)) &&
          /Already in Spoolman/.test(await toast()),
        await toast()
      );
      // one from before, named by hand; and one that was given another color since
      await ev(
        `(async()=>{const go=(m,p,b)=>printer.rpc('server.spoolman.proxy',{request_method:m,path:p,body:b});` +
          `await go('POST','/v1/filament',{name:'PolyLite Black ABS (1.75mm)',vendor_id:2,material:'ABS',color_hex:'000000'});` +
          `await go('PATCH','/v1/filament/'+${made}.id,{color_hex:'E42424'});await spGet(true)})()`
      );
      await newFilament(2, 'ABS');
      await pickColor('Black');
      await tap('#scr [data-sp="savefil"]');
      await sleep(400);
      ok(
        'colors: finds the one that was named by hand',
        (await ev(`SP.filaments.find(f=>f.id==SP.wiz.fil).name`)) == 'PolyLite Black ABS (1.75mm)',
        await ev(`SP.filaments.find(f=>f.id==SP.wiz.fil).name`)
      );
      await newFilament(2, 'ABS');
      await pickColor('Dark Gray');
      await tap('#scr [data-sp="savefil"]');
      await sleep(400);
      ok(
        'colors: one that was recolored since is not the same any more',
        (await ev(`SP.filaments.length`)) == n3 + 2 && (await ev(`${made}.color_hex`)) == '474648',
        `${await ev('SP.filaments.length')} ${n3}`
      );
      await newFilament(2, 'PLA');
      const count = () => ev(`document.querySelectorAll('#scr [data-sp=ccat]').length`),
        allPla = await count();
      await tap('#scr [data-sp="cfam"][data-v="Blue"]');
      const blues = await count();
      ok(
        'colors: a long list can be narrowed to one color',
        allPla > 30 && blues > 2 && blues < 15,
        `${allPla} ${blues}`
      );
      await look('spools-colors-blue');
      await tap('#scr [data-sp="cfam"][data-v=""]');
      await pickColor('Panchroma Dual Flamingo (Pink-Red)');
      await tap('#scr [data-sp="savefil"]');
      await sleep(400);
      ok(
        'colors: two colors in one filament',
        /"color_hex":null,"multi_color_hexes":"EAADBD,ED2F2E","multi_color_direction":"coaxial"/.test(
          await ev('printer.log.join("\\n")')
        )
      );
      // a maker without a list: the plain colors and their shades
      await newFilament(3, 'ABS');
      ok(
        'colors: a maker without a list says so',
        /no list of Inland ABS/.test(await text()),
        await text()
      );
      await tap('#scr [data-sp="cbase"][data-v="Red"]');
      await tap('#scr .sp-shades button:nth-child(2)');
      await look('spools-custom');
      ok('colors: a darker red', /^Dark Red ABS#771313/.test(await foot()), await foot());
      await tap('#scr [data-sp="cname"][data-v="Maroon"]');
      await tap('#scr [data-sp="savefil"]');
      await sleep(400);
      ok(
        'colors: a custom color, with the name that was picked',
        /"name":"Maroon ABS","vendor_id":3,"material":"ABS","color_hex":"771313"/.test(
          await ev('printer.log.join("\\n")')
        )
      );
      await newFilament(3, 'ABS');
      await tap('#scr [data-sp="cbase"][data-v="Clear"]');
      ok('colors: clear stays clear', /^Clear ABS#C9D6D6/.test(await foot()), await foot());
      await tap('#scr [data-sp="cbase"][data-v="Black"]');
      await tap('#scr .sp-shades button:nth-child(3)');
      ok(
        'colors: from black to dark gray, and the gray dot is on',
        /^Dark Gray ABS/.test(await foot()) &&
          (await ev(`document.querySelector('#scr .sp-dot.on').dataset.v`)) == 'Gray',
        await foot()
      );
      await tap('#scr [data-sp="chex"]');
      for (const k of '47464') await tap(`#pop [data-n="${k}"]`);
      ok('colors: a hex code needs six', await ev(`$('#pop [data-n="Set"]').disabled`));
      await tap('#pop [data-n="8"]');
      await look('spools-hex');
      await tap('#pop [data-n="Set"]');
      ok(
        'colors: a hex code gets a name',
        /^Dark Gray ABS#474648/.test(await foot()),
        await foot()
      );
      await tap('#scr [data-sp="wback"]');
      await tap('#scr [data-sp="nm"][data-v="PETG"]');
      await tap('#scr [data-sp="tocol"]');
      await sleep(300);
      ok('colors: another material starts over', await disabled('savefil'));
      // another color for a spool in a lane: its other spools get it too, and AFC is told
      await fresh();
      await ev(
        `printer.push({'AFC_stepper lane3':{spool_id:9,color:'#000000'},'AFC_stepper lane4':{spool_id:11,color:'#000000'}});SP.sel=9;open=['spools'];expanded.add('spools');spGo('spool');draw()`
      );
      await sleep(300);
      await look('spools-spool');
      await tap('#scr [data-sp="recolor"]');
      await sleep(400);
      ok(
        'colors: warns about the other spools of that filament',
        /#11 changes too/.test(await text()) && (await disabled('csave')),
        await text()
      );
      await pickColor('Gray');
      await look('spools-recolor');
      // Spoolman is being read just then, with the old color in its answer
      await ev(
        `(()=>{const q=printer.rpc,slow=q.bind(printer);printer.rpc=async(m,p)=>{const r=await slow(m,p);if(p&&p.request_method=='GET')await new Promise(k=>setTimeout(k,250));return r};spGet(true);setTimeout(()=>printer.rpc=q,900)})()`
      );
      await tap('#scr [data-sp="csave"]');
      await sleep(900);
      await sleep(600);
      const l4 = await ev('printer.log.join("\\n")');
      ok(
        'colors: saved, with the new name',
        /PATCH \/v1\/filament\/1 \{"color_hex":"75787B","multi_color_hexes":null,"multi_color_direction":null,"name":"Gray ABS"\}/.test(
          l4
        ) && (await ev(`SP.view+SP.sel+spName(spById(11))`)) == 'spool9Sunlu Gray ABS',
        l4
      );
      ok(
        'colors: and AFC shows it on both lanes',
        (await sent(/SET_COLOR LANE=lane[34] COLOR=75787B/g)) == 2 &&
          (await ev(`klipperStatus['AFC_stepper lane4'].color`)) == '#75787B' &&
          (await sent(/SET_SPOOL_ID/g)) == 0,
        l4
      );
      // during a print: Spoolman now, AFC after it. And the name can stay.
      await ev(`printer.scene('printing');tick();SP.sel=9;spGo('spool');draw()`);
      await ev(`printer.push({'AFC_stepper lane3':{spool_id:9}});printer.log.length=0`);
      await sleep(300);
      await tap('#scr [data-sp="recolor"]');
      await sleep(300);
      ok('colors: during a print says when', /after the print/.test(await text()), await text());
      await tap('#scr [data-sp="ctab"][data-v="own"]');
      await tap('#scr [data-sp="cbase"][data-v="Teal"]');
      await tap('#scr [data-sp="crename"][data-v=""]');
      await look('spools-recolor-custom');
      await tap('#scr [data-sp="csave"]');
      await sleep(600);
      ok(
        'colors: during a print nothing goes to AFC, and the name can stay',
        (await sent(
          /PATCH \/v1\/filament\/1 \{"color_hex":"049DB3","multi_color_hexes":null,"multi_color_direction":null\}/g
        )) == 1 && (await sent(/SET_COLOR/g)) == 0,
        await ev('printer.log.join("\\n")')
      );
      await ev(`printer.scene('idle');tick();draw()`);
      await sleep(600);
      ok(
        'colors: after the print it does',
        (await sent(/SET_COLOR LANE=lane3 COLOR=049DB3/g)) == 1
      );
      // an older Spoolman, or one without its catalog
      await fresh();
      await ev(
        `CAT.clear();self._sm=sm;sm=async(m,p,...a)=>{if(/external/.test(p))throw new Error('Not Found');return _sm(m,p,...a)}`
      );
      await tap('#rail [data-tog="spools"]');
      await sleep(300);
      await newFilament(2, 'ABS');
      ok(
        'colors: without a catalog the plain colors are there',
        !!(await ev(`!!document.querySelector('#scr [data-sp=cbase]')`)) && !(await toast()),
        await toast()
      );
      await ev(`sm=_sm;CAT.clear()`);
      await fresh('[]');
      await ev(`printer.scene('idle')`);
    }
    // other people's printers
    for (const [kind, want] of Object.entries({
      basic: 'print,temps,macros,move,tune,lights,console,spools',
      bare: 'print,temps,move,tune,console',
      big: 'print,temps,afc,cam,macros,move,tune,lights,console,spools',
    })) {
      await cmd('Page.navigate', { url: 'about:blank' });
      await cmd('Page.navigate', {
        url: pathToFileURL(path.resolve('demo/ultrawide-dash-demo.html')).href + '#' + kind,
      });
      await sleep(1800);
      await ev('offered=true');
      const got = await ev(
        `[...document.querySelectorAll('#rail [data-tog]')].map(b=>b.dataset.tog).join()`
      );
      ok(`${kind}: only cards it can use`, got == want, got);
      for (const s of ['idle', 'printing', 'paused', 'finished']) {
        await ev(`arranged=0;printer.scene('${s}');tick()`);
        await sleep(700);
        await look(`${kind}-${s}`);
      }
      ok(
        `${kind}: nothing wrong with its settings`,
        (await ev('problems().length')) == 0,
        await ev('problems().join()')
      );
      if (kind == 'basic') {
        // one spool, no AFC: a tap makes it Moonraker's active spool
        const txt = () => ev(`card('spools').textContent`),
          lg = () => ev('printer.log.join("\\n")');
        await ev(`printer.scene('idle');tick();auto=false;open=[];paint()`);
        await sleep(300);
        await tap('#rail [data-tog="spools"]');
        await sleep(400);
        ok(
          'one spool: shows what the printer uses',
          /The printer is usingno spool set/.test(await txt())
        );
        await ev(`printer.tap('04D2D2E1F0A9C1')`);
        await sleep(400);
        ok(
          'one spool: a tap makes it active',
          /active spool: #2$/m.test(await lg()) && (await ev('SP.active')) == 2
        );
        ok('one spool: and says so', /The printer is using this spool/.test(await txt()));
        await ev(`printer.tap('04A1B2C3D4E5F6')`);
        await sleep(400);
        ok(
          'one spool: asks before replacing it',
          /The printer is using #2/.test(await ev(`$('#pop').textContent`))
        );
        await tap('#pop [data-i="1"]');
        await sleep(400);
        ok('one spool: names the one before', /instead of #2/.test(await txt()));
        await tap('#scr [data-sp="undouse"]');
        await sleep(400);
        ok('one spool: undo goes back', (await ev('SP.active')) == 2);
        await ev(`printer.scene('printing');tick()`);
        await sleep(400);
        await ev(`printer.tap('04A1B2C3D4E5F6')`);
        await sleep(400);
        ok(
          'one spool: asks mid-print',
          /Switch to #10 mid-print/.test(await ev(`$('#pop').textContent`))
        );
        await tap('#pop [data-i="0"]');
        await sleep(300);
        ok('one spool: and No keeps it', (await ev('SP.active')) == 2);
        await ev(`printer.scene('idle');tick()`);
        await sleep(300);
        await ev(`printer.tap('04BEEF00C0FFEE')`);
        await sleep(400);
        await tap(`#scr [data-sp="define"]`);
        await tap(`#scr [data-sp="fil"][data-v="5"]`);
        await tap(`#scr [data-sp="amt"][data-v="500"]`);
        await tap(`#scr [data-sp="to3"]`);
        ok(
          'one spool: a new spool asks if it goes on now',
          /Use this spool now\?/.test(await txt())
        );
        await tap(`#scr [data-sp="savenext"]`);
        await sleep(500);
        ok(
          'one spool: and uses it',
          (await ev('SP.active')) == (await ev('Math.max(...SP.spools.map(x=>x.id))'))
        );
        // another filament changer (Happy Hare): leave the active spool alone
        await ev(`objects.push('mmu');SP.active=null;printer.tap('04D2D2E1F0A9C1')`);
        await sleep(400);
        ok('other changer: a tap changes nothing', (await ev('SP.active')) === null);
        await ev(`objects.splice(objects.indexOf('mmu'),1)`);
        await ev(`spGiveBack();open=[];paint()`);
        await ev(
          `printer.scene('idle');tick();open=['lights','tune','move','macros'];touched();paint()`
        );
        await sleep(400);
        await look('basic-cards');
        ok(
          'power supply pin is not on the screen by itself',
          !(await ev(`document.querySelector('.card[data-k=lights]').innerText`)).includes('Psu')
        );
        await tap('[data-setup]');
        await tap('[data-tab="Switches"]');
        await look('basic-switches');
        await tap('[data-sw="Psu"]');
        await sleep(200);
        ok(
          'but can be added in Setup',
          /\[switch Psu\]\non: SET_PIN PIN=psu VALUE=1\noff: SET_PIN PIN=psu VALUE=0\nstate: output_pin psu.value/.test(
            await ev('printer.conf')
          )
        );
        ok(
          'and the file keeps what was found',
          (await ev('printer.conf')).includes('source: temperature_sensor chamber_ntc')
        );
        await tap('[data-sw="Psu"]');
        await sleep(200);
        ok(
          'and hidden again',
          /state: output_pin psu.value\nshow: no/.test(await ev('printer.conf'))
        );
        await tap('[data-x]');
        ok(
          'part fan with another name',
          await ev(
            `document.querySelector('.card[data-k=tune]').innerHTML.includes('SET_FAN_SPEED FAN=part_cooling SPEED=0.50')`
          )
        );
        ok(
          'Z tilt button',
          await ev(
            `document.querySelector('.card[data-k=move]').innerHTML.includes('Z_TILT_ADJUST')`
          )
        );
        ok(
          'macros listed without Mainsail groups',
          (await ev(`[...document.querySelectorAll('[data-mac]')].map(b=>b.dataset.mac).join()`)) ==
            'Clean_Nozzle,LOAD_FILAMENT,UNLOAD_FILAMENT'
        );
        await ev(`printer.scene('printing');tick();paint()`);
        ok(
          'and locked while printing',
          await ev(`[...document.querySelectorAll('[data-mac]')].every(b=>b.disabled)`)
        );
        await ev(
          `printer.write('dashboard.conf',printer.conf.replace('home: G28','home: MY_HOME').replace('# afc: Filament','move: Jog').replace('source: temperature_sensor chamber_ntc','source: temperature_sensor typo').replace('hide: none','hide: lights'))`
        );
        await sleep(1200);
        ok(
          'own home command and card title',
          await ev(
            `document.querySelector('.card[data-k=move]').innerHTML.includes('MY_HOME')&&document.querySelector('.card[data-k=move] .hd').innerText.includes('Jog')`
          )
        );
        ok('hidden card is gone', !(await box('#rail [data-tog=lights]')));
        ok(
          'a wrong name is pointed out',
          (await ev('problems().join()')).includes('no temperature_sensor typo')
        );
        await ev('tab="About"');
        await tap('[data-setup]');
        await look('basic-about');
        await tap('[data-x]');
      }
      if (kind == 'big') {
        await ev(
          `printer.scene('idle');arranged=Date.now();applied=context;apply('Filament path')`
        );
        await sleep(500);
        await look('big-path');
        ok(
          'big: the sentence fits',
          await ev(
            `(()=>{const a=document.querySelector('.flow .say').getBoundingClientRect(),b=document.querySelector('.flow').getBoundingClientRect();return a.right<=b.right+1})()`
          ),
          await ev(`document.querySelector('.flow .say').textContent`)
        );
        ok(
          'big: follows the hub of the loaded lane',
          (await ev(`document.querySelector('.flow .say').textContent`)).startsWith('B2 (T5)'),
          await ev(`document.querySelector('.flow .say').textContent`)
        );
        ok(
          'big: built-in AFC commands',
          await ev(`document.querySelector('.acts').innerHTML.includes('LANE_UNLOAD LANE=B2')`)
        );
        await tap('.acts [data-lane]');
        await look('big-other-unit');
        ok(
          'big: other unit',
          (await ev(`document.querySelector('.flow .say').textContent`)) ==
            'B2 (T5) is in use on another unit',
          await ev(`document.querySelector('.flow .say').textContent`)
        );
      }
    }
  }
} catch (e) {
  bad++;
  console.log('FAIL', e.stack);
}
ok('no script errors', !errs.length, errs.join('\n'));
console.log(bad ? `${bad} FAILED` : 'all passed');
await cmd('Browser.close').catch(() => {});
ws.close();
await sleep(500);
ch.kill();
try {
  fs.rmSync(prof, { recursive: true, force: true });
} catch {}
process.exit(bad ? 1 : 0);
