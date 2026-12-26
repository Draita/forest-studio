// Macro forest streaming, pure part (no three.js, no DOM; Node and worker): chunk grid, per-chunk instance build, LRU, slot allocator,
// culling plan and the window freeze. forest.js owns the GPU side. See docs/giant-forest-plan.md 4a-4c.
import { chunkTrees, windowPts, ROW } from './trees.js';
import { SP, SPECIES } from '../gen/forest.js';
import LOD from './presets/lod.json' with { type: 'json' };

// streaming and impostor budget: presets/lod.json
export const CHUNK = LOD.chunk,
 EXT = 5000, // streamed world half-size
 WIN = LOD.window, // the real-tree window: macro impostors are masked inside max(|x|, |z|) < WIN
 MID = LOD.mid, // mid tier reach
 FAR = LOD.far, // beyond this the mid tier keeps farKeep (50 %, by priority)
 BUDGET = LOD.budget, // impostor quads
 NS = 19, // shapes: 0-14 species x 3, 15-16 snags, 17 open grown spruce, 18 young spruce
 TAU = Math.PI * 2;
const THIN = LOD.thin;
export const keyOf = (ix, iz) => ix + ',' + iz;
const inWindow = (ix, iz) => ix * CHUNK >= -WIN && ix * CHUNK + CHUNK <= WIN && iz * CHUNK >= -WIN && iz * CHUNK + CHUNK <= WIN;

const INT_PEN = 0.6, INT_MIN = +LOD.interiorMin || 6; // priority penalty and the trees a 20 m cell needs to count as closed
const FOOT = 0.65; // m, the trunk's radius at the ground of a full-size tree (lod.js slimFoot)
// one chunk -> { ix, iz, n, counts[NS], start[NS], data, bb }. data: n x [x, y, z, w] float32 sorted by shape, then priority (high first), so a prefix is a priority thinning.
// w = yaw (9 bits) | scale k x 600 (10 bits) << 9, as an integer-valued float (exact below 2^24): the vertex shader splits it with mod / floor.
export function buildChunk(world, S, ix, iz, edge) {
 const rows = chunkTrees(world, S, ix * CHUNK, iz * CHUNK, CHUNK),
  idx = [];
 for (let i = 0; i < rows.length / ROW; i++) {
  const r = i * ROW;
  /* world.fill: the editable window has no generated forest of its own, so the streamed one grows there too (forest.js fits it to the window's ground and objects) */
  if ((world.fill || Math.max(Math.abs(rows[r]), Math.abs(rows[r + 2])) >= WIN) && !(edge && edge(rows[r], rows[r + 2]) < 2.5 + 5 * (Math.abs(Math.sin(rows[r] * 12.9898 + rows[r + 2] * 78.233) * 43758.5453) % 1))) idx.push(i); /* none within 2 m of the painted river's edge */
 }
 /* trees deep inside a closed stand are hidden by its edge trees from anywhere low or far: they sort behind the rest of their shape (priority - INT_PEN), so every thinning of a chunk (by distance, by the budget) takes them first.
    Interior = the 20 m cells for 60 m round the tree all hold at least INT_MIN trees of this chunk (cells outside it count as empty). */
 const CELLI = 20, NI = Math.ceil(CHUNK / CELLI), cellN = new Uint16Array(NI * NI), cx0 = ix * CHUNK, cz0 = iz * CHUNK, R3 = 2;
 for (const i of idx) { const a = Math.floor((rows[i * ROW] - cx0) / CELLI), b = Math.floor((rows[i * ROW + 2] - cz0) / CELLI); if (a >= 0 && b >= 0 && a < NI && b < NI) cellN[b * NI + a]++; }
 const dense = (a, b) => { for (let j = b - R3; j <= b + R3; j++) for (let i = a - R3; i <= a + R3; i++) if (i < 0 || j < 0 || i >= NI || j >= NI || cellN[j * NI + i] < INT_MIN) return false; return true; };
 const key = new Float32Array(rows.length / ROW);
 let ni = 0;
 for (const i of idx) { const a = Math.floor((rows[i * ROW] - cx0) / CELLI), b = Math.floor((rows[i * ROW + 2] - cz0) / CELLI), inn = a >= 0 && b >= 0 && a < NI && b < NI && dense(a, b); key[i] = rows.pri[i] - (inn ? INT_PEN : 0); ni += inn ? 1 : 0; }
 idx.sort((a, b) => rows[a * ROW + 5] - rows[b * ROW + 5] || key[b] - key[a]);
 const n = idx.length,
  data = new Float32Array(n * 4),
  counts = new Int32Array(NS),
  start = new Int32Array(NS),
  bb = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
 idx.forEach((i, j) => {
  const r = i * ROW,
   x = rows[r],
   z = rows[r + 2],
   T = S.top ?? S.M,
   sl = Math.hypot(S.M(x + 1.5, z) - S.M(x - 1.5, z), S.M(x, z + 1.5) - S.M(x, z - 1.5)) / 3,
   y = rows[r + 1] + T(x, z) - S.M(x, z) - rows[r + 4] * (0.35 + FOOT * Math.min(1.3, sl)); // the foot goes into the snow, deeper on a slope: its downhill edge must not hang in the air
  data.set([x, y, z, (Math.round((rows[r + 3] / TAU) * 512) & 511) | (Math.min(1023, Math.round(rows[r + 4] * 600)) << 9)], j * 4);
  counts[rows[r + 5]]++;
  bb[0] = Math.min(bb[0], x);
  bb[1] = Math.min(bb[1], y);
  bb[2] = Math.min(bb[2], z);
  bb[3] = Math.max(bb[3], x);
  bb[4] = Math.max(bb[4], y + 45); // tallest crowns
  bb[5] = Math.max(bb[5], z);
 });
 for (let s = 1; s < NS; s++) start[s] = start[s - 1] + counts[s - 1];
 return { ix, iz, n, counts, start, data, interior: ni, bb: n ? bb : [0, 0, 0, 0, 0, 0] };
}

// chunks worth loading around the camera (cx, cz) looking along (fx, fz): not in `have`, nearest first, weighted to the view direction
export function order(cx, cz, fx, fz, have, R = MID + CHUNK) {
 const out = [],
  fl = Math.hypot(fx, fz) || 1;
 for (let iz = Math.floor((cz - R) / CHUNK); iz <= Math.floor((cz + R) / CHUNK); iz++) {
  for (let ix = Math.floor((cx - R) / CHUNK); ix <= Math.floor((cx + R) / CHUNK); ix++) {
   const mx = (ix + 0.5) * CHUNK,
    mz = (iz + 0.5) * CHUNK,
    d = Math.hypot(mx - cx, mz - cz);
   if (d > R || Math.abs(mx) > EXT + CHUNK || Math.abs(mz) > EXT + CHUNK || (!have.fill && inWindow(ix, iz)) || have.has(keyOf(ix, iz))) continue;
   const c = d < CHUNK ? 1 : ((mx - cx) * fx + (mz - cz) * fz) / (d * fl);
   out.push({ ix, iz, s: d * (1.8 - 0.8 * c) });
  }
 }
 return out.sort((a, b) => a.s - b.s);
}

// bounding box vs frustum planes [[nx, ny, nz, d] ...] (inside: n.p + d >= 0), 30 m slack
const boxIn = (bb, planes) => planes.every(([a, b, c, d]) => (a > 0 ? bb[3] : bb[0]) * a + (b > 0 ? bb[4] : bb[1]) * b + (c > 0 ? bb[5] : bb[2]) * c + d >= -30);
// what should be drawn now: Map key -> { rec, frac } of the in-reach, in-view chunks. Beyond FAR a chunk keeps 50 %; when the total is over the budget every chunk thins by one common step.
export function plan(recs, cam, planes, budget = BUDGET) {
 const cand = [];
 let tot = 0;
 for (const rec of recs) {
  if (!rec.n) continue;
  const b = rec.bb,
   d = Math.hypot(Math.max(b[0] - cam.x, 0, cam.x - b[3]), Math.max(b[2] - cam.z, 0, cam.z - b[5]));
  if (d > MID || (planes && !boxIn(b, planes))) continue;
  const t = 1 + (LOD.farKeep - 1) * Math.min(1, Math.max(0, (d - LOD.keepFrom) / (FAR - LOD.keepFrom))) ** LOD.keepPow; // thins from keepFrom to FAR (the painted canopy fades in over the same stretch), then keeps farKeep
  cand.push([rec, t, d]);
  tot += rec.n * t;
 }
 cand.sort((a, b) => a[2] - b[2]); // nearest first: a fresh write (and every compaction) lays the chunks front to back in the slot arrays, so early depth rejection of the alpha tested quads works from the near end
 const g = THIN.find(g => tot * g <= budget) ?? THIN.at(-1),
  out = new Map();
 for (const [rec, t] of cand) out.set(keyOf(rec.ix, rec.iz), { rec, frac: t * g });
 return out;
}

// LRU of chunk records; `pinned(key)` chunks are never evicted
export class LRU {
 constructor(max = 512) {
  this.max = max;
  this.m = new Map();
 }
 get(k) {
  const v = this.m.get(k);
  if (v) this.m.delete(k), this.m.set(k, v);
  return v;
 }
 has(k) {
  return this.m.has(k);
 }
 set(k, v, pinned = () => false) {
  this.m.delete(k);
  this.m.set(k, v);
  for (const q of this.m.keys()) {
   if (this.m.size <= this.max) break;
   if (q !== k && !pinned(q)) this.m.delete(q);
  }
 }
 clear() {
  this.m.clear();
 }
 values() {
  return this.m.values();
 }
 get size() {
  return this.m.size;
 }
}

// first-fit range allocator over [0, cap); freed ranges coalesce
export class Slots {
 constructor(cap) {
  this.cap = cap;
  this.f = [[0, cap]];
 }
 alloc(n) {
  const i = this.f.findIndex(r => r[1] >= n);
  if (i < 0) return -1;
  const r = this.f[i],
   o = r[0];
  r[0] += n;
  r[1] -= n;
  if (!r[1]) this.f.splice(i, 1);
  return o;
 }
 release(o, n) {
  if (!n) return;
  let i = this.f.findIndex(r => r[0] > o);
  if (i < 0) i = this.f.length;
  this.f.splice(i, 0, [o, n]);
  for (let j = Math.max(0, i - 1); j < Math.min(this.f.length - 1, i + 1); j++) {
   if (this.f[j][0] + this.f[j][1] === this.f[j + 1][0]) (this.f[j][1] += this.f[j + 1][1]), this.f.splice(j + 1, 1), j--;
  }
 }
 get end() {
  const l = this.f.at(-1);
  return l && l[0] + l[1] === this.cap ? l[0] : this.cap; // draw count: everything past the last used slot is free
 }
 get used() {
  return this.cap - this.f.reduce((a, r) => a + r[1], 0);
 }
}

// Fixed slot ranges per active chunk and shape, written once when the chunk enters and zeroed when it leaves.
// io.write(shape, off, Float32Array) / io.clear(shape, off, n). Only chunks whose { rec, frac } changed touch memory.
export class Streamer {
 constructor(cap, io) {
  this.io = io;
  this.slots = [...Array(NS)].map(() => new Slots(cap));
  this.act = new Map(); // key -> { rec, frac, off[NS], cnt[NS] }
 }
 drop(k) {
  const a = this.act.get(k);
  for (let s = 0; s < NS; s++) {
   if (!a.cnt[s]) continue;
   this.io.clear(s, a.off[s], a.cnt[s]);
   this.slots[s].release(a.off[s], a.cnt[s]);
  }
  this.act.delete(k);
 }
 put(k, w, strict) {
  const { rec, frac } = w,
   a = { rec, frac, off: new Int32Array(NS), cnt: new Int32Array(NS) };
  for (let s = 0; s < NS; s++) {
   const n = Math.floor(rec.counts[s] * frac),
    o = n ? this.slots[s].alloc(n) : 0;
   if (o < 0) {
    if (strict) return this.act.set(k, a), this.drop(k), false;
    continue; // out of room even after compaction: this chunk's shape stays out
   }
   a.off[s] = o;
   a.cnt[s] = n;
   if (n) this.io.write(s, o, rec.data.subarray((rec.start[s]) * 4, (rec.start[s] + n) * 4));
  }
  this.act.set(k, a);
  return true;
 }
 // -> { written, freed, compacted }
 sync(want) {
  const st = { written: 0, freed: 0, compacted: false };
  for (const [k, a] of [...this.act]) {
   const w = want.get(k);
   if (!w || w.rec !== a.rec || w.frac !== a.frac) (this.drop(k), st.freed++);
  }
  let ok = true;
  for (const [k, w] of want) {
   if (this.act.has(k)) continue;
   if (this.put(k, w, true)) st.written++;
   else {
    ok = false;
    break;
   }
  }
  if (!ok) {
   st.compacted = true;
   for (const k of [...this.act.keys()]) this.drop(k);
   for (const [k, w] of want) this.put(k, w, false), st.written++;
  }
  return st;
 }
 get total() {
  let n = 0;
  for (const a of this.act.values()) for (let s = 0; s < NS; s++) n += a.cnt[s];
  return n;
 }
}

// ---- window freeze (plan 4a): windowPts -> ordinary 'trees' objs [type, p, [x, y, z], rotY], one layer per species and 300 m tile
const TILE = 300,
 NTILE = 3,
 SNOW = { spruce: 0.6 };
export const worldHash = w => [w.seed, w.cover, w.treeline, w.snowline].join('|');
const sig = pts => pts.length + ':' + Math.round(pts.reduce((a, t) => a + t[0] * 7 + t[1] * 13 + t[2] * 3 + t[6], 0) * 100);
export const isGen = o => o[0] === 'trees' && !!o[1].gen;
export const isEdited = o => !o[1].pts || o[1].gen.sig !== sig(o[1].pts); // a painted, moved or deleted tree changes the pts
// objs: the scene's obj list. Returns a new list: everything except the unedited frozen layers, then the new frozen layers. cap: trees in the whole window (by priority per tile).
export function freezeWindowTrees(world, S, objs = [], cap = 6000) {
 const out = objs.filter(o => !(isGen(o) && !isEdited(o))),
  held = new Set(out.filter(isGen).map(o => o[1].gen.tile + '|' + o[1].preset)), // edited layers stay, and their tile + species is not generated again
  hash = worldHash(world),
  seeds = Object.fromEntries(SPECIES.map((k, i) => [k, 1 + ((world.seed * 7 + i * 131) % 9000)]));
 for (let tz = 0; tz < NTILE; tz++) {
  for (let tx = 0; tx < NTILE; tx++) {
   const x0 = -WIN + tx * TILE,
    z0 = -WIN + tz * TILE,
    { cx, cz, groups } = windowPts(world, S, x0, z0, TILE, Math.ceil(cap / (NTILE * NTILE)));
   for (const sp of SPECIES) {
    const pts = groups[sp];
    if (!pts?.length || held.has(x0 + ',' + z0 + '|' + SP[sp].preset)) continue;
    out.push([
     'trees',
     {
      name: SP[sp].name + ' · ' + x0 + ',' + z0,
      preset: SP[sp].preset,
      leaves: sp === 'spruce',
      count: pts.length,
      width: TILE,
      depth: TILE,
      seed: seeds[sp],
      scale: 1,
      vary: 0.25,
      snow: SNOW[sp] ?? 0.5,
      well: 0.6,
      pts,
      gen: { worldHash: hash, tile: x0 + ',' + z0, sig: sig(pts) }
     },
     [cx, 0, cz],
     0
    ]);
   }
  }
 }
 return out;
}

/* the trees [x, z, size] within R of (cx, cz) from the chunks get(ix, iz) hands over (a record { n, data } or falsy = not loaded: left out, `lack` lists them, `miss` counts them), minus those inside a keep circle [a, b, r] (floor.js) */
export function treesFrom(get, cx, cz, R, keep) {
 const out = [], lack = [];
 for (let ix = Math.floor((cx - R) / CHUNK); ix <= Math.floor((cx + R) / CHUNK); ix++)
  for (let iz = Math.floor((cz - R) / CHUNK); iz <= Math.floor((cz + R) / CHUNK); iz++) {
   const c = get(ix, iz);
   if (!c) { lack.push([ix, iz]); continue; }
   for (let i = 0; i < c.n; i++) {
    const x = c.data[i * 4], z = c.data[i * 4 + 2], kk = Math.floor(c.data[i * 4 + 3] / 512) / 600;
    if (Math.abs(x - cx) < R && Math.abs(z - cz) < R && (!keep || !keep.some(([a, b, r]) => (x - a) ** 2 + (z - b) ** 2 < r * r))) out.push([x, z, kk]);
   }
  }
 out.lack = lack;
 out.miss = lack.length;
 return out;
}
