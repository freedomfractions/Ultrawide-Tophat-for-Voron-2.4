// node test/docs-shots.mjs   : makes the pictures in docs/images again from the demo page. Run python build.py first.
import { spawn } from 'child_process';
import fs from 'fs';
import path from 'path';
import os from 'os';
import { pathToFileURL, fileURLToPath } from 'url';
const here = path.dirname(fileURLToPath(import.meta.url)),
  out = path.resolve(here, '../../docs/images');
fs.mkdirSync(out, { recursive: true });
const chrome =
  process.env.CHROME ||
  [
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    '/usr/bin/chromium',
    '/usr/bin/google-chrome',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  ].find(p => fs.existsSync(p));
const port = 9300 + Math.floor(Math.random() * 500),
  ch = spawn(
    chrome,
    [
      '--headless=new',
      '--no-first-run',
      '--hide-scrollbars',
      `--user-data-dir=${fs.mkdtempSync(path.join(os.tmpdir(), 'vdocs-'))}`,
      `--remote-debugging-port=${port}`,
      'about:blank',
    ],
    { stdio: 'ignore' }
  );
const sleep = ms => new Promise(r => setTimeout(r, ms));
let t;
for (let i = 0; i < 50 && !t; i++) {
  await sleep(200);
  try {
    t = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find(x => x.type == 'page');
  } catch {}
}
const ws = new WebSocket(t.webSocketDebuggerUrl);
await new Promise(r => (ws.onopen = r));
let id = 0;
const wait = new Map();
ws.onmessage = e => {
  const m = JSON.parse(e.data);
  if (m.id) {
    wait.get(m.id)(m);
    wait.delete(m.id);
  }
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
      x.slice(0, 90) +
        ' -> ' +
        (r.result.exceptionDetails.exception?.description || r.result.exceptionDetails.text)
    );
  return r.result.result.value;
};
const open = async hash => {
  await cmd('Page.navigate', { url: 'about:blank' });
  await cmd('Page.navigate', {
    url: pathToFileURL(path.resolve(here, '../demo/ultrawide-dash-demo.html')).href + hash,
  });
  await sleep(2500);
  await ev(
    `document.head.insertAdjacentHTML('beforeend','<style>#toast{display:none!important}</style>')`
  );
};
const shot = async n => {
  const clip = await ev(
    `(()=>{const r=document.querySelector('#scr').getBoundingClientRect();return {x:r.x+scrollX,y:r.y+scrollY,width:r.width,height:r.height,scale:1}})()`
  );
  const s = await cmd('Page.captureScreenshot', { clip });
  fs.writeFileSync(path.join(out, n + '.png'), Buffer.from(s.result.data, 'base64'));
  console.log(n);
};
const scene = async (n, ms = 2500) => {
  await ev(
    `if(popOn)shut();auto=true;applied=null;arranged=0;changed=false;page=0;full=null;contextTracker.busy=0;printer.scene('${n}')`
  );
  await sleep(ms);
};
const tap = async (s, i = 0) => {
  await ev(
    `[...document.querySelectorAll(${JSON.stringify(s)})].filter(e=>!e.closest('[inert]'))[${i}].click()`
  );
  await sleep(500);
};
try {
  await cmd('Page.enable');
  await cmd('Runtime.enable');
  await cmd('Emulation.setDeviceMetricsOverride', {
    width: 1520,
    height: 900,
    deviceScaleFactor: 1,
    mobile: false,
  });
  await open('');
  for (const s of ['idle', 'heating', 'first_layer', 'printing', 'paused', 'finished', 'problem']) {
    await scene(s, s == 'heating' ? 3500 : 2500);
    await shot(s.replace('_', '-'));
  }
  await scene('filament');
  await ev(`printer.push({AFC:{current_state:'Idle',current_lane:null}})`);
  await sleep(400);
  await ev(
    `printer.push({'AFC_hub Turtle_1':{state:false},AFC:{current_state:'Loading',current_lane:'lane2'}})`
  );
  await sleep(400);
  await ev(`printer.push({'AFC_hub Turtle_1':{state:true}})`);
  await sleep(8000);
  await shot('filament-path');
  await ev(
    `printer.push({AFC:{current_state:'Error',error_state:true,message:{message:'lane2: error during homing (example message)',type:'error'}}})`
  );
  await ev(`full='afc';paint()`);
  await sleep(700);
  await shot('fault-halfway');
  await ev('full=null');
  await scene('asleep');
  await ev('wake=0;paint()');
  await sleep(800);
  await shot('asleep');
  // the same picture with numbers on it
  await scene('printing', 9000);
  await ev(`(()=>{const s=document.querySelector('#scr'),o=s.getBoundingClientRect(),put=(q,n,dx=0,dy=0)=>{const e=typeof q=='string'?[...document.querySelectorAll(q)].find(e=>!e.closest('[inert]')&&e.offsetParent!==null||e.ownerSVGElement):q;const r=e.getBoundingClientRect();s.insertAdjacentHTML('beforeend','<b class="num" style="position:absolute;z-index:99;left:'+(r.x-o.x+r.width/2-15+dx)+'px;top:'+(r.y-o.y+r.height/2-15+dy)+'px;width:30px;height:30px;border-radius:50%;background:#ffd23f;color:#111;font:bold 17px/30px sans-serif;text-align:center;box-shadow:0 0 0 2px #111">'+n+'</b>')};
  put('#rail [data-tog=afc]',1,24,-12);put('#rail [data-page="1"]',2,20,-14);put('#rail [data-setup]',3,18,-14);put('#estop',4,-58,-14);put('.card[data-k=print] .hd span',5,60,0);put('.card[data-k=temps] [data-full]',6,-32,0);put('.card[data-k=temps] [data-tog]',7,0,26);put('.card[data-k=print] .grip',8,-8,0);put('.heat button',9,-6,-30);put('[data-lane]',10,0,-4)})()`);
  await shot('overview');
  await ev(`document.querySelectorAll('.num').forEach(e=>e.remove())`);
  await tap('[data-page="1"]');
  await sleep(500);
  await shot('layouts-page');
  await ev('page=0;rail();paint()');
  await tap('.heat button');
  await shot('keypad');
  await ev('shut()');
  await ev(`apply('Setup');touched()`);
  await sleep(500);
  await ev(`grp='AFC';paint()`);
  await sleep(300);
  if (await ev(`!!document.querySelector('[data-params]')`)) {
    await tap('[data-params]');
    await shot('macro-options');
    await ev('shut()');
  }
  await scene('printing');
  await ev(`auto=false;open=['print','console','cam'];touched();paint()`);
  await sleep(800);
  await shot('console-card');
  await tap('.card[data-k=console] .cin');
  await ev(`for(const k of 'SET_F')conKey({k})`);
  await sleep(300);
  await shot('console-keyboard');
  await ev(`conKey({i:'0'});conKey({i:'0'});prefs.con.size='full';conDraw()`);
  await sleep(300);
  await shot('console-wide');
  await ev(`prefs.con.size='half';shut()`);
  {
    const L = async (o, e) => {
      await ev(
        `auto=false;full=null;open=${JSON.stringify(o)};expanded=new Set(${JSON.stringify(e)});cardWidths={};touched();paint()`
      );
      await sleep(900);
    };
    await scene('printing');
    await L(['print', 'cam'], ['print']);
    await shot('expanded-print');
    await L(['print', 'tune'], ['tune']);
    await shot('expanded-tune');
    await scene('idle');
    await ev(`printer.push({toolhead:{homed_axes:'xyz'}})`);
    await L(['move', 'temps'], ['move']);
    await ev(`spot=[105,122];paint()`);
    await sleep(300);
    await shot('expanded-move');
    await ev(`expanded=new Set();spot=null`);
    await tap('[data-setup]');
    await tap('[data-tab="Layouts"]');
    await sleep(400);
    await shot('setup-layouts');
    await ev('shut()');
  }
  await tap('[data-setup]');
  for (const t of ['Temps', 'Switches', 'Auto layout', 'Background', 'About']) {
    await tap(`[data-tab="${t}"]`);
    await sleep(400);
    await shot('setup-' + t.toLowerCase().replace(' ', '-'));
  }
  await ev('guide()');
  await tap('[data-go="0"]');
  await shot('guide');
  await ev('shut()');
  await open('#basic');
  await ev(`printer.scene('idle')`);
  await sleep(2500);
  await shot('welcome');
  await ev('shut()');
  await sleep(500);
  await shot('basic-printer');
  await open('#big');
  await ev(`printer.scene('printing');apply('Printing')`);
  await sleep(1500);
  await shot('two-afc-units');
} catch (e) {
  console.log('FAIL', e.message);
  process.exitCode = 1;
}
ws.close();
ch.kill();
