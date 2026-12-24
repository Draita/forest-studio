/* node tools/graph/macro-floor-spots.mjs: camera spots (scene coordinates, seed 1, mtnH 1500, erosion 0.6, treeline 1000, snowline 1150, cover 0.6, the window of pickWindow) where a log and a stump of the forest floor
   (floorProps.js sites, the same accept rule as floor.js) both lie in a 35 mm view. Outside the window (more than 20 m past +-450 m) the drawn ground is the macro chunk mesh = S.top (inside the window it is the editor's
   Ht, which node cannot evaluate: gen/terrain.js needs simplex createNoise4D), so the ground heights printed here are exact for these spots. Checked: the camera stands in no trunk's reach, the eye is 1.7 m over S.top,
   the sight line to the log's middle and the stump's top is over the ground (S.top along the line, 0.15 m clearance) and passes no trunk (radius + 0.2 m), both lie within 25 degrees of the look direction. */
import { macroGrid } from '../../src/macro/height.js';
import { sampler, pickWindow } from '../../src/macro/sample.js';
import { buildChunk, CHUNK } from '../../src/macro/forestCore.js';
import { riverEdge } from '../../src/macro/riverNear.js';
import { floorSites } from '../../src/macro/floorProps.js';
import { trunkOf } from '../../src/macro/floorField.js';
const seed = 1, g = macroGrid({ seed, size: 10000, mtnH: 1500, mtnScale: 1, erosion: 0.6 }), pw = pickWindow(g), L0 = sampler(g, pw).alt(0, 0), S = sampler(g, { wx: pw.wx, wz: pw.wz, L0 });
const world = { seed, cover: 0.6, treeline: 1000, snowline: 1150, windDir: 0, wx: pw.wx, wz: pw.wz, fill: false }, E = riverEdge(g.rl, pw.wx, pw.wz), top = S.top ?? S.M, TL = 1000;
const cache = new Map(), chunk = (ix, iz) => { const k = ix + ',' + iz; if (!cache.has(k)) { const c = buildChunk(world, S, ix, iz, E), a = []; for (let i = 0; i < c.n; i++) a.push([c.data[i * 4], c.data[i * 4 + 2], Math.floor(c.data[i * 4 + 3] / 512) / 600]); cache.set(k, a); } return cache.get(k); };
const trunksNear = (cx, cz, R) => { const o = []; for (let ix = Math.floor((cx - R) / CHUNK); ix <= Math.floor((cx + R) / CHUNK); ix++) for (let iz = Math.floor((cz - R) / CHUNK); iz <= Math.floor((cz + R) / CHUNK); iz++) for (const [x, z, k] of chunk(ix, iz)) if (Math.abs(x - cx) < R && Math.abs(z - cz) < R) o.push(trunkOf(x, z, k)); return o; };
const outside = (x, z) => Math.max(Math.abs(x), Math.abs(z)) > 470;
const accept = (x, z) => {
 if (!outside(x, z)) return NaN;
 if (E(x, z) < 4) return NaN;
 if (Math.hypot(S.M(x + 2, z) - S.M(x - 2, z), S.M(x, z + 2) - S.M(x, z - 2)) / 4 > 0.55) return NaN;
 if (S.alt(x, z) > TL - 30) return NaN;
 if (S.rock && S.rock(x, z) > 0.4) return NaN;
 return top(x, z);
};
const found = [];
for (let sx = 500; sx <= 1700 && found.length < 6; sx += 60) for (let sz = -1700; sz <= 1700 && found.length < 6; sz += 60) {
 if (found.some(f => Math.hypot(f.cam[0] - sx, f.cam[2] - sz) < 250)) continue;
 const trunks = trunksNear(sx, sz, 90), sites = floorSites(trunks, sx, sz, 60, accept, 1);
 if (trunks.length < 25) continue;
 for (const lg of sites.log) for (const st of sites.stump) {
  const d = Math.hypot(lg[0] - st[0], lg[2] - st[2]);
  if (d < 5 || d > 14) continue;
  const mx = (lg[0] + st[0]) / 2, mz = (lg[2] + st[2]) / 2, ly = [lg[1] + 0.3, st[1] + 0.5];
  const tgt = [[lg[0], ly[0], lg[2]], [st[0], ly[1], st[2]]];
  for (let a = 0; a < 16; a++) {
   const ang = (a / 16) * 6.283, R = 8 + (a % 3) * 2, cx = mx + Math.cos(ang) * R, cz = mz + Math.sin(ang) * R;
   if (!outside(cx, cz) || !(accept(cx, cz) === accept(cx, cz))) continue;
   const cy = top(cx, cz) + 1.7;
   if (trunks.some(t => Math.hypot(t[0] - cx, t[1] - cz) < t[2] + 0.6)) continue;
   const look = [mx, (ly[0] + ly[1]) / 2, mz], dirx = look[0] - cx, dirz = look[2] - cz, dl = Math.hypot(dirx, dirz);
   let good = true;
   for (const t of tgt) {
    const dx = t[0] - cx, dz = t[2] - cz, L = Math.hypot(dx, dz), cosA = (dx * dirx + dz * dirz) / (L * dl);
    if (Math.acos(Math.min(1, cosA)) > (25 * Math.PI) / 180) good = false;
    for (let s = 1; s < 40 && good; s++) { const u = s / 40, x = cx + dx * u, z = cz + dz * u, y = cy + (t[1] - cy) * u; if (top(x, z) + 0.15 > y) good = false; }
    for (const tr of trunks) { const u = Math.max(0, Math.min(1, ((tr[0] - cx) * dx + (tr[1] - cz) * dz) / (L * L))), px = cx + dx * u, pz = cz + dz * u; if (u < 0.98 && Math.hypot(tr[0] - px, tr[1] - pz) < tr[2] + 0.2) good = false; }
   }
   if (!good) continue;
   found.push({ cam: [cx, cy, cz], look, log: lg, stump: st });
   a = 99;
   break;
  }
  if (found.length && found[found.length - 1].log === lg) break;
 }
}
for (const f of found) console.log(`camera (${f.cam.map(v => v.toFixed(1)).join(', ')}) ground ${(f.cam[1] - 1.7).toFixed(2)} look-at (${f.look.map(v => v.toFixed(1)).join(', ')}); log at (${f.log[0].toFixed(1)}, ${f.log[1].toFixed(2)}, ${f.log[2].toFixed(1)}) length ${f.log[4].toFixed(1)} m radius ${f.log[5].toFixed(2)} yaw ${f.log[3].toFixed(2)}; stump at (${f.stump[0].toFixed(1)}, ${f.stump[1].toFixed(2)}, ${f.stump[2].toFixed(1)}) height ${f.stump[4].toFixed(2)} radius ${f.stump[5].toFixed(2)}`);
console.log(found.length >= 2 ? 'ALL OK' : 'FAILED: fewer than two spots');
