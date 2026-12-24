// Macro chunk worker (chunks.js): the macro grid once per world, then { c, gen } -> the chunk's vertex arrays (chunkFill.js). Plain module worker, no DOM, no three.js.
import { sampler } from './sample.js';
import { withAt, N, HALF, CELL } from './height.js';
import { fillMacro } from './chunkFill.js';
import { NV } from './chunkgrid.js';

const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
let E = null, expo = null;
self.onmessage = ({ data: m }) => {
 if (m.grid) {
  const { wx, wz, L0 } = m.world, S = sampler(withAt(m.grid), { wx, wz, L0 });
  expo = m.expo;
  E = { S, grid: m.grid, world: m.world, lyr: { ...m.lyr, L0, scree: S.scree, expo: (x, z) => (expo ? bil(expo, x + wx, z + wz) : 1) } };
  return;
 }
 if (m.expoOnly) return void (expo = m.expo);
 const o = { pos: new Float32Array(NV * 3), nor: new Float32Array(NV * 3), col: new Float32Array(NV * 3), uv: new Float32Array(NV * 2) };
 const t = performance.now(), r = fillMacro(E, m.c, o, m.nowin);
 self.postMessage({ k: m.c.k, gen: m.gen, lo: r[0], hi: r[1], ms: performance.now() - t, ...o }, [o.pos.buffer, o.nor.buffer, o.col.buffer, o.uv.buffer]);
};
/* the wind exposure grid, bilinear (world.js bilG) */
function bil(a, x, z) {
 const u = clamp((x + HALF) / CELL, 0, N - 1.001), v = clamp((z + HALF) / CELL, 0, N - 1.001), i = u | 0, j = v | 0, fx = u - i, fz = v - j, c = j * N + i;
 return (a[c] * (1 - fx) + a[c + 1] * fx) * (1 - fz) + (a[c + N] * (1 - fx) + a[c + N + 1] * fx) * fz;
}
