/* What lies and grows on the forest floor, pure arrays (floor.js makes the instanced meshes; tools/graph/macro-floor-check.mjs proves the placement in node).
   Geometry: five small shapes with vertex colours, snow on every upward face baked in (a plain material, so Live and Render mode both draw it): a fir seedling (4 tiers, 40 triangles), a bush top (an icosphere of
   80 triangles, twig-brown), a fallen twig (8), a log (32), a stump (24). Each is 1 unit tall or long; the instance matrix scales it.
   Sites: a 4 m lattice round the camera, each cell hashed for what it holds; only where trunks stand close (a forest), never in a trunk's hollow, never where accept() says no (objects, river, rock, steep, treeline). */
import { hash3 } from './floorField.js';
const BARK = [0.2, 0.14, 0.1], NEEDLE = [0.06, 0.12, 0.075], TWIG = [0.23, 0.17, 0.12], SNOW = [0.9, 0.93, 0.97];
const sstep = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
class B {
 constructor() { this.P = []; this.N = []; this.C = []; this.I = []; }
 v(p, n, base, snowAmt) { const l = Math.hypot(...n) || 1, nn = n.map(c => c / l), c = mix(base, SNOW, sstep(0.3, 0.75, nn[1]) * snowAmt); this.P.push(...p); this.N.push(...nn); this.C.push(...c); return this.P.length / 3 - 1; }
 tri(a, b, c) { this.I.push(a, b, c); }
 done() { return { P: Float32Array.from(this.P), N: Float32Array.from(this.N), C: Float32Array.from(this.C), I: Uint16Array.from(this.I) }; }
}
// ring of `n` vertices of a cone/cylinder section
function seedling() {
 const g = new B(), n = 8;
 // trunk
 const t0 = g.v([0, 0, 0], [0, -1, 0], BARK, 0), tr = [];
 for (let i = 0; i < 4; i++) { const a = (i / 4) * 6.283; tr.push(g.v([Math.cos(a) * 0.025, 0.55, Math.sin(a) * 0.025], [Math.cos(a), 0.2, Math.sin(a)], BARK, 0)); }
 for (let i = 0; i < 4; i++) g.tri(t0, tr[(i + 1) % 4], tr[i]);
 // four tiers, widest at the bottom; each a cone drooping a little, snow on its upper faces
 for (let t = 0; t < 4; t++) {
  const y = 0.12 + t * 0.2, R = 0.36 * (1 - t / 4.6), top = g.v([0, y + 0.2, 0], [0, 1, 0], NEEDLE, 0.85), ring = [];
  for (let i = 0; i < n; i++) { const a = (i / n) * 6.283 + t * 0.4; ring.push(g.v([Math.cos(a) * R, y - 0.02, Math.sin(a) * R], [Math.cos(a) * 0.7, 0.7, Math.sin(a) * 0.7], NEEDLE, 0.85)); }
  for (let i = 0; i < n; i++) g.tri(top, ring[(i + 1) % n], ring[i]);
 }
 return g.done();
}
function bush() {
 // an icosphere of 80 faces, squashed and roughened; the lower half is meant to sit in the snow
 const t = (1 + Math.sqrt(5)) / 2, V = [[-1, t, 0], [1, t, 0], [-1, -t, 0], [1, -t, 0], [0, -1, t], [0, 1, t], [0, -1, -t], [0, 1, -t], [t, 0, -1], [t, 0, 1], [-t, 0, -1], [-t, 0, 1]].map(v => { const l = Math.hypot(...v); return v.map(c => c / l); });
 let F = [[0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11], [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8], [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9], [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1]];
 const mid = new Map(), mp = (a, b) => { const k = a < b ? a + '_' + b : b + '_' + a; if (!mid.has(k)) { const p = V[a].map((c, i) => c + V[b][i]), l = Math.hypot(...p); V.push(p.map(c => c / l)); mid.set(k, V.length - 1); } return mid.get(k); };
 F = F.flatMap(([a, b, c]) => { const ab = mp(a, b), bc = mp(b, c), ca = mp(c, a); return [[a, ab, ca], [b, bc, ab], [c, ca, bc], [ab, bc, ca]]; });
 const g = new B(), P = V.map((v, i) => { const r = 0.5 * (1 + 0.3 * (hash3(i, 7, 3) - 0.5)); return [v[0] * r, Math.max(v[1], -0.2) * r * 0.75 + 0.2, v[2] * r]; });
 const idx = P.map((p, i) => g.v(p, [V[i][0], V[i][1] * 1.3, V[i][2]], mix(TWIG, BARK, hash3(i, 5, 2) * 0.6), 0.8));
 for (const [a, b, c] of F) g.tri(idx[a], idx[c], idx[b]);
 return g.done();
}
function cylinder(n, flareBottom, snowTop, caps, base) {
 // axis along +y, radius 1 at the middle, height 1 from 0 to 1 (a log is turned to lie along x by its instance matrix)
 const g = new B(), lo = [], hi = [];
 for (let i = 0; i < n; i++) { const a = (i / n) * 6.283, c = Math.cos(a), s = Math.sin(a); lo.push(g.v([c * flareBottom, 0, s * flareBottom], [c, 0.1, s], base, 0)); hi.push(g.v([c * 0.92, 1, s * 0.92], [c, 0.1, s], base, 0)); }
 for (let i = 0; i < n; i++) { const j = (i + 1) % n; g.tri(lo[i], lo[j], hi[i]); g.tri(hi[i], lo[j], hi[j]); }
 if (caps) {
  const c1 = g.v([0, 1, 0], [0, 1, 0], mix(base, SNOW, 0.0), snowTop), ring = [];
  for (let i = 0; i < n; i++) { const a = (i / n) * 6.283; ring.push(g.v([Math.cos(a) * 0.92, 1, Math.sin(a) * 0.92], [0, 1, 0], base, snowTop)); }
  for (let i = 0; i < n; i++) g.tri(c1, ring[(i + 1) % n], ring[i]);
 }
 return g.done();
}
export const SHAPES = () => ({
 seedling: seedling(),
 bush: bush(),
 twig: cylinder(4, 1, 0, false, TWIG),
 log: cylinder(8, 1, 0.95, true, BARK), // along +y: the matrix lays it down
 stump: cylinder(8, 1.25, 0.95, true, BARK)
});

/* sites. trunks [[x, z, r, hollowR]]; accept(x, z) -> ground y or NaN when the spot is no good; R the radius round (cx, cz). Returns { seedling: [[x, y, z, yaw, size]], bush, twig, log, stump } */
export function floorSites(trunks, cx, cz, R, accept, seed = 1) {
 const out = { seedling: [], bush: [], twig: [], log: [], stump: [] }, CS = 4, bins = new Map(), key = (i, j) => i + ',' + j;
 for (const t of trunks) { const k = key(Math.floor(t[0] / 14), Math.floor(t[1] / 14)); if (!bins.has(k)) bins.set(k, []); bins.get(k).push(t); }
 const nearTr = (x, z, rad) => { let n = 0, hit = false; const i0 = Math.floor((x - rad) / 14), i1 = Math.floor((x + rad) / 14), j0 = Math.floor((z - rad) / 14), j1 = Math.floor((z + rad) / 14); for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) for (const t of bins.get(key(i, j)) ?? []) { const d = Math.hypot(t[0] - x, t[1] - z); if (d < rad) n++; if (d < t[2] + 0.45) hit = true; } return [n, hit]; };
 for (let i = Math.floor((cx - R) / CS); i <= Math.floor((cx + R) / CS); i++) for (let j = Math.floor((cz - R) / CS); j <= Math.floor((cz + R) / CS); j++) {
  const h = k => hash3(i, j, seed * 131 + k), x = (i + h(1)) * CS, z = (j + h(2)) * CS;
  if ((x - cx) ** 2 + (z - cz) ** 2 > R * R) continue;
  const [n, hit] = nearTr(x, z, 14);
  if (n < 2 || hit) continue;
  const y = accept(x, z);
  if (!(y === y)) continue;
  const fo = Math.min(1, n / 6); // denser forest, more of everything
  if (h(3) < 0.32 + 0.1 * fo) out.seedling.push([x, y, z, h(4) * 6.283, 0.25 + 0.65 * h(5) ** 1.6]);
  if (h(6) < 0.12) { const bx = x + (h(7) - 0.5) * 2, bz = z + (h(8) - 0.5) * 2, by = accept(bx, bz); if (by === by && !nearTr(bx, bz, 2)[1]) out.bush.push([bx, by, bz, h(9) * 6.283, 0.5 + 0.7 * h(10)]); }
  const nt = h(11) < 0.45 ? 1 + Math.floor(h(12) * 3) : 0;
  for (let q = 0; q < nt; q++) { const tx = x + (hash3(i, j, 300 + q) - 0.5) * 3, tz = z + (hash3(i, j, 310 + q) - 0.5) * 3, ty = accept(tx, tz); if (ty === ty && !nearTr(tx, tz, 2)[1]) out.twig.push([tx, ty, tz, hash3(i, j, 320 + q) * 3.14, 0.6 + 1.3 * hash3(i, j, 330 + q)]); }
  if (h(13) < 0.028) out.log.push([x, y, z, h(14) * 3.14, 2 + 4 * h(15), 0.12 + 0.18 * h(16)]);
  if (h(17) < 0.035) out.stump.push([x, y, z, h(18) * 6.283, 0.3 + 0.5 * h(19), 0.14 + 0.2 * h(20)]);
 }
 return out;
}
