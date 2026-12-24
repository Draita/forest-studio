/* camera moves through selectChunks + makeBook: full coverage once built, no mesh used twice, pool never stalls */
import { selectChunks, baseChunks, wantWithBases, makeBook, ROOT } from '../../src/macro/chunkgrid.js';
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
/* streaming with the coarse cover (what chunks.js does): jumps of the camera, a few chunks built per frame, nearest first; once the cover is up, no point of the 10 km is ever without a live chunk, the pool never stalls, and in the end only the selection is live */
{
  const P2 = 384, b2 = makeBook(Array.from({ length: P2 }, () => ({ userData: {} })));
  const over = (a, c) => a.x0 < c.x0 + c.size && c.x0 < a.x0 + a.size && a.z0 < c.z0 + c.size && c.z0 < a.z0 + a.size;
  const hit = (x, z) => [...b2.live.values()].some(m => { const c = m.userData.c; return x >= c.x0 && x <= c.x0 + c.size && z >= c.z0 && z <= c.z0 + c.size; });
  let up = false, maxLive = 0, stalls = 0, holes = 0;
  const frames = [];
  for (let jump = 0; jump < 14; jump++) {
    const px = (rnd() - 0.5) * 9000, pz = (rnd() - 0.5) * 9000, py = rnd() * 500, sel = selectChunks(0, 0, px, py, pz, P2 - 84), bases = baseChunks(0, 0, px, py, pz);
    let f = 0;
    for (; f < 400; f++) {
      b2.retarget(wantWithBases(sel, bases, b2.live));
      const todo = b2.want.filter(c => !b2.live.has(c.k)).sort((a, b) => (a.base ? 0 : 1e5) + a.d - ((b.base ? 0 : 1e5) + b.d));
      if (!todo.length) break;
      for (const c of todo.slice(0, 4)) b2.take(c) || stalls++;
      b2.sweep();
      if (!up && b2.want.every(c => !c.base || b2.live.has(c.k)) && bases.every(c => b2.live.has(c.k))) up = true;
      maxLive = Math.max(maxLive, b2.live.size);
      if (up) for (let i = 0; i < 40; i++) for (let j = 0; j < 40; j++) if (!hit(-5000 + (i + 0.5) * 250, -5000 + (j + 0.5) * 250)) holes++;
    }
    frames.push(f);
    b2.retarget(wantWithBases(sel, bases, b2.live)); b2.sweep();
    ok(b2.want.every(c => !c.base && b2.live.has(c.k)), 'jump ' + jump + ': the selection is live and no cover chunk is wanted');
    ok([...b2.live.values()].every(m => !m.userData.old && !m.userData.c.base), 'jump ' + jump + ': no placeholder or cover chunk left ' + [...b2.live.values()].filter(m => m.userData.old || m.userData.c.base).map(m => m.userData.c.k + (m.userData.old ? 'o' : '')).join());
  }
  ok(stalls === 0, 'the pool (384) never stalls with 300 + 64 wanted');
  ok(holes === 0, 'no point of the 10 km without a live chunk once the cover is up (' + holes + ' holes)');
  console.log('streaming: frames to finish a jump', frames.join(' '), '; most live', maxLive);
}
console.log(bad ? bad + ' failures' : 'macro chunks ok');
process.exit(bad ? 1 : 0);
