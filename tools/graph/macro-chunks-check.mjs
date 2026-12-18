/* camera moves through selectChunks + makeBook: full coverage once built, no mesh used twice, pool never stalls */
import { selectChunks, makeBook, ROOT } from '../../src/macro/chunkgrid.js';
const POOL = 240, items = Array.from({ length: POOL }, () => ({ userData: {} }));
const b = makeBook(items);
let bad = 0;
const ok = (c, m) => c || (console.log('FAIL', m), bad++);
let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
let px = 0, pz = 0, py = 120;
for (let step = 0; step < 300; step++) {
  if (step % 10 === 0) (px = (rnd() - 0.5) * 8000, pz = (rnd() - 0.5) * 8000, py = rnd() * 600);
  else (px += (rnd() - 0.5) * 300, pz += (rnd() - 0.5) * 300);
  b.retarget(selectChunks(0, 0, px, py, pz, POOL - 20));
  for (const c of b.want.slice(0, 12)) if (!b.live.has(c.k) && !b.take(c)) ok(false, 'pool stalled mid-build');
  b.sweep();
  for (const c of b.want) if (!b.live.has(c.k)) b.take(c) || ok(false, 'stall at ' + step);
  b.sweep();
  const used = [...b.live.values()];
  ok(new Set(used).size === used.length, 'mesh in two keys');
  ok(used.every(m => !b.free.has(m)) && used.length + b.free.size === POOL, 'live/free overlap or leak');
  ok(b.want.every(c => b.live.get(c.k)?.userData.c.k === c.k), 'want not live');
  ok(used.every(m => !m.userData.old), 'placeholder left after full cover');
  ok(Math.abs(b.want.reduce((s, c) => s + c.size * c.size, 0) - ROOT * ROOT) < 1, 'selection does not tile the root');
}
console.log(bad ? bad + ' failures' : 'macro chunks ok');
process.exit(bad ? 1 : 0);
