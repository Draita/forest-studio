/*
 * lakePaint.js - pure copy of the painted-lake height change of src/water.js (lkDec + lkPrep, the part that makes the per-vertex change D). No three.js, no globals.
 * Every connected water patch of the mask gets an automatic level (lowest ground on the ring just outside it, -15 cm). Inside is carved to a basin (shelf, drop-off,
 * depth from the patch's half width), the bank outside eases down toward the level within ~16 m, so a lake on a slope gets a cut bank instead of a pit or a wall.
 * The renderer's patch meshes, shore points and wet cells stay in water.js (three.js).
 *
 *   lkDec(text, n)                    run-length + base64 mask (S.terrain.water / frozen) -> Uint8Array(n); zero runs are stored as (0, count)
 *   lakeDelta(T, W, noise, H)         D = Float32Array(301 * 301) height change per terrain vertex, or null without a painted lake.
 *                                     T settings (lake, lakeX, lakeZ, lakeR), W water mask, noise terrain noise, H(x, z) the ground without painted lakes
 *   applyDelta(D, x, z, h)            water.js lkH: h + bilinear D (h outside the grid or without D)
 */
import { sstep } from '../../lib/util.js';
import { bil } from './terrainStages.js';

const N1 = 301;
const NN = N1 * N1;

export const lkDec = (t, n) => {
 const u = new Uint8Array(n);
 if (!t) return u;
 const b = atob(t);
 for (let i = 0, j = 0; i < b.length && j < n; i++) {
  const v = b.charCodeAt(i);
  if (v) u[j++] = v;
  else j += b.charCodeAt(++i);
 }
 return u;
};

export const applyDelta = (D, x, z, h) => {
 if (!D) return h;
 const d = bil(D, x, z);
 return d === undefined ? h : h + d;
};

export function lakeDelta(T, W, noise, H) {
 const lab = new Int32Array(NN).fill(-1);
 const olab = new Int32Array(NN).fill(-1);
 const dI = new Float32Array(NN);
 const dO = new Float32Array(NN);
 const h0 = new Float32Array(NN).fill(NaN);
 const circ = new Uint8Array(NN);
 const lakes = [];
 const XZ = a => [-450 + (a % N1) * 3, -450 + ((a / N1) | 0) * 3];
 const g0 = a => (h0[a] === h0[a] ? h0[a] : (h0[a] = H(...XZ(a))));
 for (let s = 0; s < NN; s++)
  if (W[s] >= 128 && lab[s] < 0) {
   /* 8-connected patches */
   const id = lakes.length;
   const q = [s];
   const L = { n: 0, cx: 0, cz: 0, w: 0, ring: Infinity };
   lab[s] = id;
   lakes.push(L);
   while (q.length) {
    const a = q.pop();
    const i = a % N1;
    const k = (a / N1) | 0;
    L.n++;
    L.cx += i;
    L.cz += k;
    for (let dk = -1; dk <= 1; dk++)
     for (let di = -1; di <= 1; di++) {
      const ii = i + di;
      const kk = k + dk;
      const b = kk * N1 + ii;
      if (ii >= 0 && kk >= 0 && ii <= 300 && kk <= 300 && W[b] >= 128 && lab[b] < 0) {
       lab[b] = id;
       q.push(b);
      }
     }
   }
  }
 if (T.lake) {
  const R = T.lakeR * 1.4;
  const i0 = Math.max(0, Math.floor((T.lakeX - R + 450) / 3));
  const i1 = Math.min(300, Math.ceil((T.lakeX + R + 450) / 3));
  const k0 = Math.max(0, Math.floor((T.lakeZ - R + 450) / 3));
  const k1 = Math.min(300, Math.ceil((T.lakeZ + R + 450) / 3));
  for (let k = k0; k <= k1; k++)
   for (let i = i0; i <= i1; i++) {
    const a = k * N1 + i;
    const [x, z] = XZ(a);
    if (Math.hypot(x - T.lakeX, z - T.lakeZ) < R && g0(a) < -0.8) circ[a] = 1;
   }
 }
 if (!lakes.length) return null;
 /* chamfer distances (m): dI inside to the nearest dry vertex, dO outside to the nearest water vertex (+ which lake) */
 const cham = (d, L) => {
  for (const s of [1, -1])
   for (let k = s > 0 ? 0 : 300; k >= 0 && k <= 300; k += s)
    for (let i = s > 0 ? 0 : 300; i >= 0 && i <= 300; i += s) {
     const a = k * N1 + i;
     for (const [di, dk, w] of [
      [-1, 0, 3],
      [-1, -1, 4.243],
      [0, -1, 3],
      [1, -1, 4.243]
     ]) {
      const ii = i + di * s;
      const kk = k + dk * s;
      if (ii < 0 || ii > 300 || kk < 0 || kk > 300) continue;
      const b = kk * N1 + ii;
      const v = d[b] + w;
      if (v < d[a]) {
       d[a] = v;
       if (L) L[a] = L[b];
      }
     }
    }
 };
 for (let a = 0; a < NN; a++) {
  const in_ = W[a] >= 128;
  dI[a] = in_ ? 1e9 : 0;
  dO[a] = in_ ? 0 : 1e9;
  olab[a] = lab[a];
 }
 cham(dI);
 cham(dO, olab);
 for (let a = 0; a < NN; a++)
  if (W[a] >= 128) lakes[lab[a]].w = Math.max(lakes[lab[a]].w, dI[a]);
  else if (dO[a] <= 4.5) {
   const L = lakes[olab[a]];
   /* the round lake's water counts as ground at its level, so a lake dug beside it joins it */
   L.ring = Math.min(L.ring, circ[a] ? Math.max(g0(a), -0.65) : g0(a));
  }
 for (const L of lakes) {
  /* no dry cell in reach (water everywhere): ground level */
  L.y = (isFinite(L.ring) ? L.ring : 0) - 0.15;
  L.dm = Math.min(4, 0.4 + L.w * 0.12 + Math.sqrt((L.n * 9) / Math.PI) * 0.015);
  L.sh = Math.min(1.5 + L.w * 0.08, L.w * 0.35);
  L.dw = Math.max(2.5, L.w * 0.5);
 }
 /* signed shore distance s (m, + = water), box-blurred twice so the waterline follows a smooth curve through the cells instead of the mask's 3 m steps, plus noise */
 const sd = new Float32Array(NN);
 const tp = new Float32Array(NN);
 const D = new Float32Array(NN);
 const wv = new Int32Array(NN).fill(-1);
 const nz = (x, z) => 0.7 * noise(x / 9 + 71, z / 9 - 33) + 0.25 * noise(x / 3.3 - 17, z / 3.3 + 9);
 for (let a = 0; a < NN; a++) sd[a] = W[a] >= 128 ? dI[a] - 1.5 : 1.5 - Math.min(dO[a], 40);
 for (let p = 0; p < 2; p++) {
  tp.set(sd);
  for (let k = 1; k < 300; k++)
   for (let i = 1; i < 300; i++) {
    const a = k * N1 + i;
    if (dO[a] > 30) continue;
    let s = 0;
    for (let o = -N1; o <= N1; o += N1) s += tp[a + o - 1] + tp[a + o] + tp[a + o + 1];
    sd[a] = s / 9;
   }
 }
 for (let a = 0; a < NN; a++) {
  const id = W[a] >= 128 ? lab[a] : dO[a] < 24 ? olab[a] : -1;
  if (id < 0) continue;
  const L = lakes[id];
  const [x, z] = XZ(a);
  const h = g0(a);
  const y = L.y;
  const s = sd[a] + nz(x, z);
  let nh;
  if (s > 0) {
   /* shelf, then drop-off */
   nh = Math.min(h, y - 0.45 * (1 - Math.exp(-s / 0.9)) - (L.dm - 0.45) * sstep(L.sh, L.sh + L.dw, s) + 0.12 * noise(x / 6 + 5, z / 6) * sstep(1, 4, s));
   wv[a] = id;
  } else {
   /* bank eased toward the level (rounded: linear rise, blended back to the ground) */
   const k = 0.3 + 0.14 * noise(x / 23 + 3, z / 23 - 8);
   nh = h + (Math.min(h, y + 0.02 - s * k) - h) * sstep(16, 6, -s);
  }
  D[a] = nh - h;
 }
 /* dry corners of a water cell stay above the water: the plane's edge is always hidden */
 for (let k = 0; k < 300; k++)
  for (let i = 0; i < 300; i++) {
   const a = k * N1 + i;
   const q = [a, a + 1, a + N1, a + N1 + 1];
   const c = q.find(c => wv[c] >= 0);
   if (c === undefined) continue;
   const L = lakes[wv[c]];
   for (const e of q) if (wv[e] < 0) D[e] = Math.max(g0(e) + D[e], L.y + 0.04) - g0(e);
  }
 return D;
}
