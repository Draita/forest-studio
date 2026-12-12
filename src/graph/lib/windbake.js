/*
 * windbake.js - per-vertex wind data for today's trees, built from the finished geometry (src/gen/trees.js is not touched). Pure, no three.js.
 *
 * Input is what treeGeo already exposes: bark `position` + `index`, `wl` (userData.wl: branch level + a per-tube hash) and `aux` (4 floats per vertex:
 * level, arc length / base radius, flags, knot; aux[1] is 0 on the first ring of a side branch and 99 on trunk and continuation tubes).
 * Tubes are the connected components of the bark mesh. A tube's base pivot is its first ring (or the end nearer the tree base for trunk and
 * continuation tubes); its parent is the nearest vertex of a lower level (or an earlier continuation) around that pivot. Continuation tubes
 * join their parent's group, so a bending limb is one rigid unit, and the chain stays at most 4 levels (limbs 1..4) deep.
 *
 * Per vertex, packed in one interleaved buffer (WIND_STRIDE floats):
 *   0..11  pivots of the chain, one vec3 per limb level 1..4 (zeros where unused)
 *   12..15 flex per level (0 = no sway): 1 / (1 + stiffness), stiffness = (r / rref)^4 with r the tube radius (own level: geometric mean of the tube base radius and the local radius)
 *   16..19 level, tree height H, flutter weight (cards 1, wood 0), flutter phase
 * Twig, needle and snow cards (bakeCards) copy the record of the bark vertex nearest to their centre, so they ride on that tube and flutter on top.
 */
import { SWAY, hashPhase } from './windfn.js';

export const WIND_STRIDE = 20;
/*
 * The GPU gets 2 attributes only (WebGPU allows 8 vertex buffers, instancing and the standard attributes use 6): windA = own pivot + (flex + 2 * level + 10 * flutter), windB = parent pivot + flex.
 * Only the own and the parent tube sway per vertex (the chain deeper up is dropped), which swayDisp() mirrors.
 */
export const PACK_STRIDE = 8;
export const WIND_ATTRS = [['windA', 0, 4], ['windB', 4, 4]];
export function packWind(data) {
 const n = data.length / WIND_STRIDE;
 const out = new Float32Array(n * PACK_STRIDE);
 for (let v = 0; v < n; v++) {
  const o = v * WIND_STRIDE;
  const q = v * PACK_STRIDE;
  const L = Math.round(data[o + 16]);
  if (L > 0) {
   out.set(data.subarray(o + (L - 1) * 3, o + (L - 1) * 3 + 3), q);
   out[q + 3] = data[o + 12 + L - 1] + 2 * L;
  }
  if (L > 1) {
   out.set(data.subarray(o + (L - 2) * 3, o + (L - 2) * 3 + 3), q + 4);
   out[q + 7] = data[o + 12 + L - 2];
  }
  if (data[o + 18] > 0) out[q + 3] += 10;
 }
 return out;
}
const CELL = 0.3;
const flexOf = r => 1 / (1 + (r / SWAY.rref) ** 4);
export const stiffness = r => (r / SWAY.rref) ** 4;

const find = (p, i) => {
 while (p[i] !== i) {
  p[i] = p[p[i]];
  i = p[i];
 }
 return i;
};
/* connected components of a triangle mesh: comp id per vertex (0..k-1) and k */
function components(n, index) {
 const p = new Int32Array(n);
 for (let i = 0; i < n; i++) p[i] = i;
 for (let t = 0; t < index.length; t += 3) {
  const a = find(p, index[t]);
  const b = find(p, index[t + 1]);
  const c = find(p, index[t + 2]);
  if (a !== b) p[b] = a;
  const a2 = find(p, a);
  if (c !== a2) p[c] = a2;
 }
 const id = new Int32Array(n).fill(-1);
 let k = 0;
 const comp = new Int32Array(n);
 for (let i = 0; i < n; i++) {
  const r = find(p, i);
  if (id[r] < 0) id[r] = k++;
  comp[i] = id[r];
 }
 return { comp, k };
}
const key = (x, y, z) => ((Math.floor(x / CELL) + 512) * 1024 + (Math.floor(y / CELL) + 512)) * 1024 + (Math.floor(z / CELL) + 512);
function makeGrid(P, ids) {
 const g = new Map();
 for (const i of ids) {
  const k = key(P[i * 3], P[i * 3 + 1], P[i * 3 + 2]);
  const a = g.get(k);
  if (a) a.push(i);
  else g.set(k, [i]);
 }
 return g;
}
/* nearest vertex (accepted by ok) to (x, y, z): expanding shells of cells, one more shell after the first hit */
function nearest(P, grid, x, y, z, ok, maxShell = 7) {
 const cx = Math.floor(x / CELL);
 const cy = Math.floor(y / CELL);
 const cz = Math.floor(z / CELL);
 let best = -1;
 let bd = Infinity;
 let done = -1;
 for (let s = 0; s <= maxShell; s++) {
  if (done >= 0 && s > done) break;
  for (let dx = -s; dx <= s; dx++) {
   for (let dy = -s; dy <= s; dy++) {
    for (let dz = -s; dz <= s; dz++) {
     if (Math.max(Math.abs(dx), Math.abs(dy), Math.abs(dz)) !== s) continue;
     const a = grid.get(((cx + dx + 512) * 1024 + (cy + dy + 512)) * 1024 + (cz + dz + 512));
     if (!a) continue;
     for (const i of a) {
      if (!ok(i)) continue;
      const d = (P[i * 3] - x) ** 2 + (P[i * 3 + 1] - y) ** 2 + (P[i * 3 + 2] - z) ** 2;
      if (d < bd) {
       bd = d;
       best = i;
      }
     }
    }
   }
  }
  if (best >= 0 && done < 0) done = s + 1;
 }
 return best;
}

/*
 * bakeBark({ position, index, wl?, aux? }) -> { data: Float32Array(n * WIND_STRIDE), n, H, tubes, tube: Int32Array (tube id per vertex), grid, radius }
 */
export function bakeBark({ position: P, index, wl, aux }) {
 const n = P.length / 3;
 const { comp, k: nt } = components(n, index);
 /* local radius from vertex normals: for two points of a cylinder, (v - u) . (nv - nu) = r |nv - nu|^2 (the axial part drops out) */
 const N = new Float32Array(n * 3);
 for (let t = 0; t < index.length; t += 3) {
  const a = index[t] * 3;
  const b = index[t + 1] * 3;
  const c = index[t + 2] * 3;
  const ux = P[b] - P[a];
  const uy = P[b + 1] - P[a + 1];
  const uz = P[b + 2] - P[a + 2];
  const vx = P[c] - P[a];
  const vy = P[c + 1] - P[a + 1];
  const vz = P[c + 2] - P[a + 2];
  const nx = uy * vz - uz * vy;
  const ny = uz * vx - ux * vz;
  const nz = ux * vy - uy * vx;
  for (const o of [a, b, c]) {
   N[o] += nx;
   N[o + 1] += ny;
   N[o + 2] += nz;
  }
 }
 for (let v = 0; v < n; v++) {
  const l = Math.hypot(N[v * 3], N[v * 3 + 1], N[v * 3 + 2]) || 1;
  N[v * 3] /= l;
  N[v * 3 + 1] /= l;
  N[v * 3 + 2] /= l;
 }
 const rs0 = new Float32Array(n);
 const rc0 = new Float32Array(n);
 for (let t = 0; t < index.length; t += 3) {
  for (let e = 0; e < 3; e++) {
   const v = index[t + e];
   const u = index[t + (e + 1) % 3];
   const dx = N[v * 3] - N[u * 3];
   const dy = N[v * 3 + 1] - N[u * 3 + 1];
   const dz = N[v * 3 + 2] - N[u * 3 + 2];
   const dd = dx * dx + dy * dy + dz * dz;
   if (dd < 0.01) continue;
   const r = Math.abs(((P[v * 3] - P[u * 3]) * dx + (P[v * 3 + 1] - P[u * 3 + 1]) * dy + (P[v * 3 + 2] - P[u * 3 + 2]) * dz) / dd);
   rs0[v] += r;
   rc0[v]++;
   rs0[u] += r;
   rc0[u]++;
  }
 }
 const radius = new Float32Array(n);
 for (let v = 0; v < n; v++) radius[v] = rc0[v] ? Math.max(1e-4, rs0[v] / rc0[v]) : 1e-3;
 let H = 0;
 for (let v = 0; v < n; v++) H = Math.max(H, P[v * 3 + 1]);
 /* tubes */
 const tubes = Array.from({ length: nt }, () => ({ v: [], level: 0 }));
 for (let v = 0; v < n; v++) tubes[comp[v]].v.push(v);
 const dist = (a, b) => Math.hypot(P[a * 3] - P[b * 3], P[a * 3 + 1] - P[b * 3 + 1], P[a * 3 + 2] - P[b * 3 + 2]);
 for (const T of tubes) {
  const v0 = T.v[0];
  T.level = Math.min(4, Math.max(0, aux ? Math.round(aux[v0 * 4]) : Math.floor(wl?.[v0] ?? 0)));
  let cx = 0;
  let cy = 0;
  let cz = 0;
  for (const v of T.v) {
   cx += P[v * 3];
   cy += P[v * 3 + 1];
   cz += P[v * 3 + 2];
  }
  const m = T.v.length;
  const far = (x, y, z) => {
   let b = T.v[0];
   let bd = -1;
   for (const v of T.v) {
    const d = (P[v * 3] - x) ** 2 + (P[v * 3 + 1] - y) ** 2 + (P[v * 3 + 2] - z) ** 2;
    if (d > bd) {
     bd = d;
     b = v;
    }
   }
   return b;
  };
  const ea = far(cx / m, cy / m, cz / m);
  const eb = far(P[ea * 3], P[ea * 3 + 1], P[ea * 3 + 2]);
  let base;
  const ring0 = aux && T.level > 0 ? T.v.filter(v => aux[v * 4 + 1] < 1e-3) : [];
  T.cont = !!aux && T.level > 0 && !ring0.length;
  if (ring0.length) {
   let x = 0;
   let y = 0;
   let z = 0;
   for (const v of ring0) {
    x += P[v * 3];
    y += P[v * 3 + 1];
    z += P[v * 3 + 2];
   }
   base = [x / ring0.length, y / ring0.length, z / ring0.length];
  } else {
   /* trunk and continuation tubes: the end nearer the tree base */
   const ya = P[ea * 3 + 1];
   const yb = P[eb * 3 + 1];
   const pick = T.level === 0 ? (ya < yb ? ea : eb) : Math.hypot(P[ea * 3], P[ea * 3 + 1], P[ea * 3 + 2]) < Math.hypot(P[eb * 3], P[eb * 3 + 1], P[eb * 3 + 2]) ? ea : eb;
   base = [P[pick * 3], P[pick * 3 + 1], P[pick * 3 + 2]];
  }
  T.base = base;
  T.baseDist = Math.hypot(...base);
  const rs = T.v.map(v => radius[v]).sort((a, b) => a - b);
  T.rBase = rs[Math.floor(rs.length * 0.9)] || rs[rs.length - 1];
  T.chain = null;
  T.own = -1;
 }
 const all = Array.from({ length: n }, (_, i) => i);
 const grid = makeGrid(P, all);
 const order = tubes.map((_, i) => i).sort((a, b) => tubes[a].level - tubes[b].level || tubes[a].baseDist - tubes[b].baseDist);
 const empty = () => ({ piv: new Float32Array(12), fx: new Float32Array(4) });
 for (const ti of order) {
  const T = tubes[ti];
  if (T.level === 0) {
   T.chain = empty();
   continue;
  }
  const ok = v => {
   const U = tubes[comp[v]];
   if (U === T || !U.chain) return false;
   return T.cont ? U.level <= T.level && U.baseDist < T.baseDist : U.level < T.level;
  };
  let pv = nearest(P, grid, T.base[0], T.base[1], T.base[2], ok);
  if (pv < 0) pv = nearest(P, grid, T.base[0], T.base[1], T.base[2], v => tubes[comp[v]] !== T && tubes[comp[v]].chain && tubes[comp[v]].level < T.level, 12);
  const Pt = pv >= 0 ? tubes[comp[pv]] : null;
  const ch = empty();
  if (Pt) {
   ch.piv.set(Pt.chain.piv);
   ch.fx.set(Pt.chain.fx);
  }
  if (T.cont) T.own = Pt ? Pt.own : -1;
  else {
   T.own = T.level - 1;
   ch.piv.set(T.base, T.own * 3);
   ch.fx[T.own] = flexOf(T.rBase);
  }
  T.chain = ch;
 }
 /* per vertex */
 const data = new Float32Array(n * WIND_STRIDE);
 const tube = comp;
 for (const T of tubes) {
  for (const v of T.v) {
   const o = v * WIND_STRIDE;
   const ch = T.chain || empty();
   data.set(ch.piv, o);
   data.set(ch.fx, o + 12);
   if (T.own >= 0) data[o + 12 + T.own] = flexOf(Math.sqrt(T.rBase * radius[v]));
   data[o + 16] = T.level;
   data[o + 17] = H;
  }
 }
 return { data, n, H, tubes, tube, grid, radius, P };
}

/*
 * bakeAttrs({ position, index, attrs: { pivot, level, stiffness, phase } }) - the same record as bakeBark, from what tree.treeOutput writes per vertex:
 * pivot = root of the vertex's curve, level (0 trunk, 1..4 limbs), stiffness 0 floppy .. 1 rigid (flex = 1 - stiffness), phase.
 * A curve's parent is the nearest vertex of a lower level around its pivot; the chain of pivots / flex values is the parent's plus the curve's own slot (level - 1).
 */
export function bakeAttrs({ position: P, attrs }) {
 const n = P.length / 3;
 const lv = new Uint8Array(n);
 for (let v = 0; v < n; v++) lv[v] = Math.min(4, Math.max(0, Math.round(attrs.level[v] || 0)));
 let H = 0;
 for (let v = 0; v < n; v++) H = Math.max(H, P[v * 3 + 1]);
 /* a curve = vertices sharing level and pivot */
 const ids = new Map();
 const cur = new Int32Array(n);
 const curves = [];
 for (let v = 0; v < n; v++) {
  const k = lv[v] + ':' + attrs.pivot[v * 3] + ',' + attrs.pivot[v * 3 + 1] + ',' + attrs.pivot[v * 3 + 2];
  let c = ids.get(k);
  if (c === undefined) {
   c = curves.length;
   ids.set(k, c);
   curves.push({ level: lv[v], piv: [attrs.pivot[v * 3], attrs.pivot[v * 3 + 1], attrs.pivot[v * 3 + 2]], chain: null });
  }
  cur[v] = c;
  curves[c].fs = (curves[c].fs || 0) + 1 - (attrs.stiffness[v] ?? 1);
  curves[c].n = (curves[c].n || 0) + 1;
 }
 const grid = makeGrid(P, Array.from({ length: n }, (_, i) => i));
 const empty = () => ({ piv: new Float32Array(12), fx: new Float32Array(4) });
 for (const c of curves.map((_, i) => i).sort((a, b) => curves[a].level - curves[b].level)) {
  const C = curves[c];
  C.chain = empty();
  if (C.level === 0) continue;
  const ok = v => curves[cur[v]].chain && curves[cur[v]].level < C.level;
  let pv = nearest(P, grid, ...C.piv, ok);
  if (pv < 0) pv = nearest(P, grid, ...C.piv, ok, 12);
  if (pv >= 0) {
   C.chain.piv.set(curves[cur[pv]].chain.piv);
   C.chain.fx.set(curves[cur[pv]].chain.fx);
  }
  C.chain.piv.set(C.piv, (C.level - 1) * 3);
  C.chain.fx[C.level - 1] = Math.min(1, Math.max(0, C.fs / C.n)); /* what this curve passes on to its children: its mean flex */
 }
 const data = new Float32Array(n * WIND_STRIDE);
 for (let v = 0; v < n; v++) {
  const C = curves[cur[v]];
  const o = v * WIND_STRIDE;
  data.set(C.chain.piv, o);
  data.set(C.chain.fx, o + 12);
  if (C.level > 0) data[o + 12 + C.level - 1] = Math.min(1, Math.max(0, 1 - (attrs.stiffness[v] ?? 1)));
  data[o + 16] = C.level;
  data[o + 17] = H;
 }
 return { data, n, H, grid, P, curve: attrs.curve };
}

/* cards: twigs, needles, snow, cones. Copies the record of the bark vertex nearest to each card's centre; the card flutters on top. */
export function bakeCards({ position: P, index, curve }, bark) {
 const n = P.length / 3;
 const { comp, k } = components(n, index);
 const sum = new Float64Array(k * 3);
 const cnt = new Int32Array(k);
 for (let v = 0; v < n; v++) {
  const c = comp[v];
  sum[c * 3] += P[v * 3];
  sum[c * 3 + 1] += P[v * 3 + 1];
  sum[c * 3 + 2] += P[v * 3 + 2];
  cnt[c]++;
 }
 const first = new Int32Array(k).fill(-1);
 for (let v = n - 1; v >= 0; v--) first[comp[v]] = v;
 const host = new Int32Array(k).fill(-1);
 const noHost = new Set();
 for (let c = 0; c < k; c++) {
  const x = sum[c * 3] / cnt[c];
  const y = sum[c * 3 + 1] / cnt[c];
  const z = sum[c * 3 + 2] / cnt[c];
  /* a card of a curve (needle / leaf cards carry theirs) hangs on that curve's own wood: the nearest vertex overall can be a neighbouring twig that sways differently, and the card floats off its own */
  const cc = curve && bark.curve ? curve[first[c]] : -1;
  host[c] = cc >= 0 ? nearest(bark.P, bark.grid, x, y, z, v => bark.curve[v] === cc, 10) : -1;
  if (host[c] < 0) host[c] = nearest(bark.P, bark.grid, x, y, z, () => true, 10);
  if (host[c] < 0) noHost.add(c);
 }
 const data = new Float32Array(n * WIND_STRIDE);
 for (let v = 0; v < n; v++) {
  const c = comp[v];
  const o = v * WIND_STRIDE;
  const h = host[c];
  if (h >= 0) data.set(bark.data.subarray(h * WIND_STRIDE, h * WIND_STRIDE + WIND_STRIDE), o);
  else data[o + 17] = bark.H;
  data[o + 18] = 1;
  data[o + 19] = hashPhase(sum[c * 3] / cnt[c], sum[c * 3 + 1] / cnt[c], sum[c * 3 + 2] / cnt[c]);
 }
 return { data, n, cards: k, orphans: noHost.size };
}
