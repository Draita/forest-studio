/* What lies and grows on the forest floor, pure arrays (floor.js makes the instanced meshes; tools/graph/macro-floor-check.mjs proves the placement in node).
   Geometry: the fallen twig (8 triangles, vertex colours, a plain material); seedlings, logs and stumps are the studio's own grown pine (floor.js takes them from forest.js's pine parts: the foliage and bark
   meshes of spruce.js; trunkPiece below cuts the trunk out of the bark mesh for logs and stumps).
   Sites: a 4 m lattice round the camera, each cell hashed for what it holds; only where trunks stand close (a forest), never in a trunk's hollow, never where accept() says no (objects, river, rock, steep, treeline). */
import { hash3 } from './floorField.js';
const TWIG = [0.23, 0.17, 0.12], SNOW = [0.9, 0.93, 0.97];
const sstep = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
class B {
 constructor() { this.P = []; this.N = []; this.C = []; this.I = []; }
 v(p, n, base, snowAmt) { const l = Math.hypot(...n) || 1, nn = n.map(c => c / l), c = mix(base, SNOW, sstep(0.3, 0.75, nn[1]) * snowAmt); this.P.push(...p); this.N.push(...nn); this.C.push(...c); return this.P.length / 3 - 1; }
 tri(a, b, c) { this.I.push(a, b, c); }
 done() { return { P: Float32Array.from(this.P), N: Float32Array.from(this.N), C: Float32Array.from(this.C), I: Uint16Array.from(this.I) }; }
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
export const SHAPES = () => ({ twig: cylinder(4, 1, 0, false, TWIG) });

/* The studio's own pine as logs and stumps: the trunk of the grown pine's bark mesh (spruce.js buildSpruce, tree-local metres, ground at y 0, trunk on the y axis, 0.31 m at the foot), cut out of it
   as plain arrays. pos / nor / col are the bark geometry's attributes, idx its index. Triangles whose three vertices all lie within the trunk's radius at their height (0.34 - 0.012 y m: the limbs
   leave the trunk further out) and below yMax are kept, then the ring at the highest kept level is closed with a fan, so a log or a stump has a flat end. Returns { P, N, C, I, h, r } (h: the height of
   the closed end, r: the foot radius), or null. floor.js scales it: a log lies along the scaled y axis, a stump stands. */
export function trunkPiece(pos, nor, col, idx, yMax) {
 const rad = i => Math.hypot(pos[i * 3], pos[i * 3 + 2]), inside = i => pos[i * 3 + 1] <= yMax + 1e-4 && rad(i) <= 0.34 - 0.012 * pos[i * 3 + 1], keep = [];
 for (let t = 0; t < idx.length; t += 3) if (inside(idx[t]) && inside(idx[t + 1]) && inside(idx[t + 2])) keep.push(t);
 if (!keep.length) return null;
 const map = new Map(), P = [], N = [], C = [], I = [], add = i => { let k = map.get(i); if (k === undefined) { k = P.length / 3; map.set(i, k); P.push(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]); N.push(nor[i * 3], nor[i * 3 + 1], nor[i * 3 + 2]); C.push(col[i * 3], col[i * 3 + 1], col[i * 3 + 2]); } return k; };
 let top = 0;
 for (const t of keep) for (let k = 0; k < 3; k++) { I.push(add(idx[t + k])); top = Math.max(top, pos[idx[t + k] * 3 + 1]); }
 const ring = [...map.keys()].filter(i => Math.abs(pos[i * 3 + 1] - top) < 0.01 && rad(i) > 0.02).sort((a, b) => Math.atan2(pos[a * 3 + 2], pos[a * 3]) - Math.atan2(pos[b * 3 + 2], pos[b * 3]));
 if (ring.length >= 3) {
  const c = P.length / 3, mc = [0, 1, 2].map(k => ring.reduce((s, i) => s + col[i * 3 + k], 0) / ring.length);
  P.push(0, top, 0); N.push(0, 1, 0); C.push(...mc);
  const rv = ring.map(i => { const k = P.length / 3; P.push(pos[i * 3], top, pos[i * 3 + 2]); N.push(0, 1, 0); C.push(col[i * 3], col[i * 3 + 1], col[i * 3 + 2]); return k; });
  for (let i = 0; i < rv.length; i++) I.push(c, rv[(i + 1) % rv.length], rv[i]);
 }
 let r = 0; for (const i of map.keys()) if (pos[i * 3 + 1] < 0.05) r = Math.max(r, rad(i));
 return { P: Float32Array.from(P), N: Float32Array.from(N), C: Float32Array.from(C), I: Uint32Array.from(I), h: top, r };
}

/* sites. trunks [[x, z, r, hollowR]]; accept(x, z) -> ground y or NaN when the spot is no good; R the radius round (cx, cz). Returns { seedling: [[x, y, z, yaw, height m]], twig, log, stump } */
export function floorSites(trunks, cx, cz, R, accept, seed = 1) {
 const out = { seedling: [], twig: [], log: [], stump: [] }, CS = 4, bins = new Map(), key = (i, j) => i + ',' + j;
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
  if (h(3) < 0.32 + 0.1 * fo) out.seedling.push([x, y, z, h(4) * 6.283, 0.6 + 0.9 * h(5) ** 1.6]);
  const nt = h(11) < 0.45 ? 1 + Math.floor(h(12) * 3) : 0;
  for (let q = 0; q < nt; q++) { const tx = x + (hash3(i, j, 300 + q) - 0.5) * 3, tz = z + (hash3(i, j, 310 + q) - 0.5) * 3, ty = accept(tx, tz); if (ty === ty && !nearTr(tx, tz, 2)[1]) out.twig.push([tx, ty, tz, hash3(i, j, 320 + q) * 3.14, 0.6 + 1.3 * hash3(i, j, 330 + q)]); }
  if (h(13) < 0.028) out.log.push([x, y, z, h(14) * 3.14, 2 + 4 * h(15), 0.12 + 0.18 * h(16)]);
  if (h(17) < 0.035) out.stump.push([x, y, z, h(18) * 6.283, 0.3 + 0.5 * h(19), 0.14 + 0.2 * h(20)]);
 }
 return out;
}
