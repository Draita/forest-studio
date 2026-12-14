// CPU profile of a live-audit run between two console markers: run.py ... --cdp 9333 in one shell, then node tools/live-audit/cdpprof.mjs 9333 [START END].
// Samples the page's JS thread (the app's iframe runs in it) from console.warn(START) to console.warn(END) (spike.js prints SPKSTART / SPKEND), then
// prints self time per function, and the same for samples inside long tasks only (runs of non-idle samples over 200 ms).
const [port = 9333, START = 'SPKSTART', END = 'SPKEND'] = process.argv.slice(2);
const sleep = ms => new Promise(r => setTimeout(r, ms));
let ws;
for (let i = 0; i < 600 && !ws; i++) {
 try {
  const t = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find(t => t.type === 'page' && t.url.includes('page.html'));
  if (t) ws = new WebSocket(t.webSocketDebuggerUrl);
 } catch {}
 if (!ws) await sleep(1000);
}
if (!ws) throw new Error('no page');
await new Promise(r => ws.addEventListener('open', r));
let id = 0;
const wait = new Map();
const send = (method, params = {}) => new Promise(r => (wait.set(++id, r), ws.send(JSON.stringify({ id, method, params }))));
let mark = null;
ws.addEventListener('message', e => {
 const m = JSON.parse(e.data);
 if (m.id && wait.has(m.id)) return wait.get(m.id)(m.result), wait.delete(m.id);
 if (m.method === 'Runtime.consoleAPICalled') {
  const s = m.params.args.map(a => a.value).join(' ');
  if (s.startsWith(START) || s.startsWith(END)) mark?.(s);
 }
});
await send('Runtime.enable');
await send('Profiler.enable');
await send('Profiler.setSamplingInterval', { interval: 500 });
for (let run = 0; ; run++) {
 await new Promise(r => (mark = s => s.startsWith(START) && r()));
 await send('Profiler.start');
 const tag = await new Promise(r => (mark = s => s.startsWith(END) && r(s)));
 const { profile: p } = await send('Profiler.stop');
 const node = new Map(p.nodes.map(n => [n.id, n]));
 const name = n => `${n.callFrame.functionName || '(anon)'} ${n.callFrame.url.replace(/.*\/(src|build|vendor|tools)\//, '$1/')}:${n.callFrame.lineNumber + 1}`;
 /* sample times, then long tasks: runs of non-idle samples that last over 200 ms */
 let t = p.startTime;
 const ts = p.timeDeltas.map(d => (t += d));
 const busy = p.samples.map(s => node.get(s).callFrame.functionName !== '(idle)');
 const inLong = new Array(ts.length).fill(false);
 for (let i = 0; i < ts.length; ) {
  if (!busy[i]) {
   i++;
   continue;
  }
  let j = i;
  while (j + 1 < ts.length && busy[j + 1]) j++;
  if (ts[j] - ts[i] > 200000) for (let k = i; k <= j; k++) inLong[k] = true;
  i = j + 1;
 }
 const top = only => {
  const self = new Map(),
   incl = new Map();
  p.samples.forEach((s, i) => {
   if (only && !inLong[i]) return;
   const dt = (p.timeDeltas[i + 1] ?? 0) / 1000;
   let n = node.get(s);
   self.set(name(n), (self.get(name(n)) ?? 0) + dt);
   const seen = new Set();
   for (let q = n; q; q = q.parent) {
    const k = name(q);
    if (!seen.has(k)) seen.add(k), incl.set(k, (incl.get(k) ?? 0) + dt);
   }
  });
  return { self: [...self].sort((a, b) => b[1] - a[1]).slice(0, 20), incl: [...incl].sort((a, b) => b[1] - a[1]).slice(0, 40) };
 };
 /* parents, for the inclusive view */
 p.nodes.forEach(n => (n.children ?? []).forEach(c => (node.get(c).parent = n)));
 for (const [k, only] of [['all', false], ['long tasks', true]]) {
  const r = top(only);
  console.log(`== ${tag} ${k}: self ms`);
  r.self.forEach(([n, v]) => console.log(`${v.toFixed(0).padStart(7)}  ${n}`));
  console.log(`== ${tag} ${k}: inclusive ms`);
  r.incl.forEach(([n, v]) => console.log(`${v.toFixed(0).padStart(7)}  ${n}`));
 }
}
