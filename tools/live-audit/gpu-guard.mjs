// GPU guard for the quickd test browser: a kill switch and a frame limiter. The graphics card dropped off the bus three times under test load ("GPU is lost", only a reboot helps).
// node tools/live-audit/gpu-guard.mjs watch [--max 60] [--watts 230] [--temp 72] [--secs 2] [--soft 40]   stays running; stops THIS slot's browser when the card is over a limit for that long, or does not answer
// node tools/live-audit/gpu-guard.mjs kill       stop this slot's browser now (by hand)
// node tools/live-audit/gpu-guard.mjs limit [--duty 35]   change how much the open page may work (needs a browser started with GPU_DUTY=0.3, see gpu-limit.js)
// node tools/live-audit/gpu-guard.mjs status     the last readings
// watch --pid N       guards one Node process (the no-browser renderer) instead of a browser
// QUICKD_SLOT picks the browser, as in quickd.mjs. Only processes on that slot's own browser profile are ever stopped.
import { spawnSync, spawn } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync, appendFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';

const SLOT = +(process.env.QUICKD_SLOT ?? 0), STATE = join(tmpdir(), SLOT ? `forest-quickd-${SLOT}.json` : 'forest-quickd.json');
const LOG = join(tmpdir(), `forest-gpu-guard-${SLOT}.log`), BEAT = join(tmpdir(), `forest-gpu-guard-${SLOT}.beat`);
const [cmd, ...rest] = process.argv.slice(2), A = {};
for (let i = 0; i < rest.length; i += 2) A[rest[i].slice(2)] = +rest[i + 1];
const st = () => { try { return JSON.parse(readFileSync(STATE, 'utf8')); } catch { return null; } };

export function kill(why) {
 const s = st();
 appendFileSync(LOG, `${new Date().toISOString()} KILL ${why}\n`);
 if (A.pid) { try { process.kill(A.pid, 'SIGKILL'); } catch {} return; } /* the no-browser renderer (tools/headless/gpuSafe.mjs): one Node process, its workers are threads */
 if (!s) return;
 /* the browser process first (its children die with it): the page's own work stops at once */
 const ps = `Get-CimInstance Win32_Process -Filter "Name='msedge.exe'" | Where-Object { $_.CommandLine -like '*${basename(s.profile)} *' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }`;
 if (s.edge) for (const p of s.edge) spawnSync('taskkill', ['/PID', String(p), '/T', '/F'], { windowsHide: true });
 spawnSync('powershell', ['-NoProfile', '-Command', ps], { windowsHide: true });
 if (s.vite) spawnSync('taskkill', ['/PID', String(s.vite), '/T', '/F'], { windowsHide: true });
 rmSync(STATE, { force: true });
}

async function evalPage(expression) {
 const s = st();
 if (!s) throw new Error('no browser on this slot');
 const tab = (await (await fetch(`http://127.0.0.1:${s.cdp}/json/list`)).json()).find(t => t.type === 'page' && t.url.includes(`localhost:${s.port}`));
 const ws = new WebSocket(tab.webSocketDebuggerUrl);
 await new Promise((ok, no) => ((ws.onopen = ok), (ws.onerror = no)));
 const r = await new Promise(ok => { ws.onmessage = m => ok(JSON.parse(m.data)); ws.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression, awaitPromise: true, returnByValue: true } })); });
 ws.close();
 return r.result?.result?.value;
}

if (cmd === 'kill') { kill('by hand'); console.log('browser stopped'); }
else if (cmd === 'status') console.log(existsSync(BEAT) ? readFileSync(BEAT, 'utf8') : 'not running', '\n' + (existsSync(LOG) ? readFileSync(LOG, 'utf8').split('\n').slice(-6).join('\n') : ''));
else if (cmd === 'limit') {
 const duty = Math.min(60, A.duty || 35) / 100;
 console.log(await evalPage(`window.__guard?(window.__guard.duty=${duty},'limit '+window.__guard.duty+', waits '+window.__guard.waits+', last frame '+window.__guard.last.toFixed(0)+' ms'):'NO LIMITER in this page: start with GPU_DUTY set'`));
} else if (cmd === 'watch') {
 const MAX = A.max || 60, W = A.watts || 230, T = A.temp || 72, SECS = A.secs || 2;
 const smi = spawn('nvidia-smi', ['--query-gpu=utilization.gpu,power.draw,temperature.gpu', '--format=csv,noheader,nounits', '-lms', '250'], { windowsHide: true });
 const SOFT = A.soft || 40; /* above this over 1 s the page is told to hold for 1.2 s, long before the kill limit */
 let ws = null, wsTry = 0, holds = 0, page = ''; /* page: the limiter's last word on long frames and work past it, kept for the log of a kill */
 const hold = () => {
  if (ws?.readyState === 1) return holds++, ws.send(JSON.stringify({ id: 9, method: 'Runtime.evaluate', params: { expression: 'window.__guard&&(__guard.hold=performance.now()+1200,__guard.holds++)' } }));
  if (Date.now() - wsTry < 1500) return;
  wsTry = Date.now();
  const s = st();
  s && fetch(`http://127.0.0.1:${s.cdp}/json/list`).then(r => r.json()).then(l => { const t = l.find(t => t.type === 'page' && t.url.includes(`localhost:${s.port}`)); if (t) (ws = new WebSocket(t.webSocketDebuggerUrl)), ws.addEventListener('message', e => { const m = JSON.parse(e.data); if (m.id === 8 && m.result?.result?.value) page = m.result.result.value; }); }).catch(() => 0);
 };
 const win = [];
 let last = Date.now(), buf = '', peak = [0, 0, 0], off = false;
 const stop = why => { if (off) return; off = true; console.log('KILLED: ' + why); console.log('load, 250 ms steps: ' + win.map(r => r[1]).join(' ') + '\npage at ' + Date.now() + ': ' + page); kill(why); smi.kill(); process.exit(2); };
 const line = l => {
  const v = l.split(',').map(Number);
  if (v.length < 3 || v.some(Number.isNaN)) return stop('the card does not answer: ' + l.trim().slice(0, 90));
  last = Date.now();
  win.push([last, ...v]);
  while (win[0][0] < last - SECS * 1000) win.shift();
  const mean = i => win.reduce((a, r) => a + r[i], 0) / win.length, m = [mean(1), mean(2), v[2]];
  m.forEach((x, i) => (peak[i] = Math.max(peak[i], x)));
  writeFileSync(BEAT, JSON.stringify({ t: last, util: +m[0].toFixed(0), watts: +m[1].toFixed(0), temp: v[2], peak: peak.map(x => Math.round(x)), holds }));
  const near = win.filter(r => r[0] > last - 1000);
  if (near.reduce((a, r) => a + r[1], 0) / near.length > SOFT || ws?.readyState !== 1) hold();
  if (win.length * 250 < SECS * 900) return; /* a full window first */
  if (m[0] > MAX) stop(`load ${m[0].toFixed(0)} % over ${SECS} s (limit ${MAX})`);
  else if (m[1] > W) stop(`power ${m[1].toFixed(0)} W over ${SECS} s (limit ${W})`);
  else if (v[2] > T) stop(`temperature ${v[2]} C (limit ${T})`);
 };
 smi.stdout.on('data', d => { buf += d; const L = buf.split(/\r?\n/); buf = L.pop(); L.filter(Boolean).forEach(line); });
 smi.on('exit', () => stop('nvidia-smi ended'));
 smi.on('error', e => stop('nvidia-smi: ' + e.message));
 setInterval(() => ws?.readyState === 1 && ws.send(JSON.stringify({ id: 8, method: 'Runtime.evaluate', params: { expression: 'window.__guard&&JSON.stringify({big:__guard.big,leaks:__guard.leaks})' } })), 400);
 if (A.pid) setInterval(() => { try { process.kill(A.pid, 0); } catch { smi.kill(); process.exit(0); } }, 500); /* the render ended */
 setInterval(() => Date.now() - last > 3000 && stop('no reading for 3 s'), 500);
 console.log(`watching slot ${SLOT}: load ${MAX} %, ${W} W, ${T} C over ${SECS} s`);
} else console.log('usage: watch | kill | limit | status (see the header)');
