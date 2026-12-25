// Macro chunk worker (chunks.js): the macro grid once per world, then { c, gen } -> the chunk's vertex arrays (chunkFill.js). Plain module worker, no DOM, no three.js.
import { sampler } from './sample.js';
import { withAt, N, HALF, CELL } from './height.js';
import { fillMacro, askGround, fillGround } from './chunkFill.js';
import { NV } from './chunkgrid.js';
import { buildTile } from './rockTiles.js';
import { setRockPhoto } from './rockPhoto.js';

const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
let E = null, expo = null;
self.onmessage = ({ data: m }) => {
 if (m.grid) {
  const { wx, wz, L0 } = m.world, S = sampler(withAt(m.grid), { wx, wz, L0 });
  expo = m.expo;
  E = { S, grid: m.grid, world: m.world, lyr: { ...m.lyr, L0, scree: S.scree, expo: (x, z) => (expo ? bil(expo, x + wx, z + wz) : 1) } };
  return;
 }
 if (m.photo) return void setRockPhoto(new Uint8Array(m.photo)); /* the cliff scan's height (rockPhoto.js), once, before any tile */
 if (m.expoOnly) return void (expo = m.expo);
 /* a rock tile (rockTiles.js): a pure function of its key; the reply has no gen field of a chunk (chunks.js intake skips it) and carries tg for rockTileMesh.js */
 if (m.tile) {
  const t = performance.now(), r = buildTile(E, m.tile.i, m.tile.j, m.tile.tier);
  return void self.postMessage({ tile: 1, gen: -1, tg: m.tg, t: m.tile, ms: performance.now() - t, r }, r ? [r.pos.buffer, r.nor.buffer, r.col.buffer, r.uv.buffer, r.bse.buffer, r.idx.buffer] : []);
 }
 const o = { pos: new Float32Array(NV * 3), nor: new Float32Array(NV * 3), col: new Float32Array(NV * 3), uv: new Float32Array(NV * 2) };
 if (m.ask) { /* on the window ground: first the points whose heights the main thread must give (chunks.js answer), then the chunk comes back with them */
  const a = askGround(E, m.c, o, m.sink);
  return void self.postMessage({ ask: 1, k: m.c.k, gen: m.gen, ...a }, [a.hp.buffer, a.sp.buffer]);
 }
 const t = performance.now(), r = m.hv ? fillGround(E, m.c, o, m) : fillMacro(E, m.c, o, m.nowin);
 self.postMessage({ k: m.c.k, gen: m.gen, lo: r[0], hi: r[1], ms: performance.now() - t, ...o }, [o.pos.buffer, o.nor.buffer, o.col.buffer, o.uv.buffer]);
};
/* the wind exposure grid, bilinear (world.js bilG) */
function bil(a, x, z) {
 const u = clamp((x + HALF) / CELL, 0, N - 1.001), v = clamp((z + HALF) / CELL, 0, N - 1.001), i = u | 0, j = v | 0, fx = u - i, fz = v - j, c = j * N + i;
 return (a[c] * (1 - fx) + a[c + 1] * fx) * (1 - fz) + (a[c + N] * (1 - fx) + a[c + N + 1] * fx) * fz;
}
