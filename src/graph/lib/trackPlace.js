/*
 * trackPlace.js - the pure half of features/tracks.js lifeTracks (no three.js, runs in Node): the animal trails and the footprint quads along them.
 * Each trail's start, heading, length, species and wander come from the seed only (base path, 1 m steps, independent of the terrain); a lateral offset then pulls it toward
 * forest edges and bends it around trunks and objects with short smoothing windows, so an obstacle only reshapes the stretch near it; water ends it with a U-turn.
 *
 * trackQuads({ TR, ob, rho, n, sd, cam, snowOn, snowCount, wet, ht, tcol }) -> { P, U, C, I } (flat arrays: positions, uvs, vertex colours, triangle indices; I is empty when there are no prints)
 *   TR   tree rows [x, z, crown, h, con]; ob(x, z, f) calls f([ox, oz, clearance]) for obstacles near; rho(x, z) tree density; n  tracks amount (nature amount x count); sd  seed
 *   cam  { x, z } camera; snowOn, snowCount  S.snowfall (more snowfall = older, softer prints); wet(x, z); ht(x, z) height; tcol(x, z) -> [r, g, b] ground tint
 * The sink builds the mesh (print atlas material, polygon offset); ground.trackQuads wraps this for the graph.
 */
import { createNoise2D } from './noise.js';
import { mul, sstep } from '../../lib/util.js';
import SPECIES from './trackSpecies.json' with { type: 'json' };

/* animal prints, 3 species (columns of the print atlas): c column, q quad size (m), step between prints (m), shape (trackSpecies.json) */
export const PRINT = Object.fromEntries(Object.entries(SPECIES).filter(([k]) => k !== '_doc'));
export const smooth = (A, w) => {
 const B = A.slice();
 for (let k = 0; k < A.length; k++) {
  let s = 0,
   n = 0;
  for (let j = Math.max(0, k - w); j <= Math.min(A.length - 1, k + w); j++) {
   const f = w + 1 - Math.abs(j - k);
   s += B[j] * f;
   n += f;
  }
  A[k] = s / n;
 }
 return A;
};

/* spatial hash of rows [x, z, ...]: q(x, z, f) calls f(row) for the rows in the 3 x 3 cells of size c around (x, z) (nature.js hashQ) */
export const hashQ = (L, c) => {
 const m = new Map();
 for (const t of L) {
  const k = Math.floor(t[0] / c) * 7919 + Math.floor(t[1] / c);
  (m.get(k) ?? m.set(k, []).get(k)).push(t);
 }
 return (x, z, f) => {
  const i = Math.floor(x / c),
   j = Math.floor(z / c);
  for (let a = i - 1; a <= i + 1; a++) for (let b = j - 1; b <= j + 1; b++) m.get(a * 7919 + b)?.forEach(f);
 };
};

/* the stands context of nature.js buildLife (TR trunk rows, ob obstacle lookup, rho tree density, s mean snow) from stands [{ W: [[x, z, crown, h]], con, sn }] and extra obstacles [[x, z, clearance]] */
export function standCtx(stands, extra = []) {
 const TR = [];
 const O = [];
 const sn = [];
 for (const st of stands) {
  sn.push(st.sn ?? 0.5);
  for (const w of st.W) {
   TR.push([...w, st.con]);
   O.push([w[0], w[1], 0.45 + w[3] * 0.012]);
  }
 }
 for (const o of extra) O.push(o);
 const tq = hashQ(TR, 12);
 const rho = (x, z) => {
  let s = 0;
  tq(x, z, t => {
   const d2 = (x - t[0]) ** 2 + (z - t[1]) ** 2;
   if (d2 < 144) s += Math.exp(-d2 / 25) * Math.min(1.5, 0.4 + t[2] / 3);
  });
  return s;
 };
 return { TR, ob: hashQ(O, 8), rho, s: sn.length ? sn.reduce((a, b) => a + b) / sn.length : 0.5 };
}

export function trackQuads({ TR, ob, rho, n, sd, cam, snowOn, snowCount, wet, ht: Ht, tcol: tCol }) {
 const xs = TR.map(t => t[0]).concat(cam.x),
  zs = TR.map(t => t[1]).concat(cam.z),
  cl = (v, a) => Math.min(a + 200, Math.max(a - 200, v));
 const X0 = Math.floor(cl(Math.min(...xs) - 20, cam.x) / 40) * 40,
  X1 = Math.ceil(cl(Math.max(...xs) + 20, cam.x) / 40) * 40,
  Z0 = Math.floor(cl(Math.min(...zs) - 20, cam.z) / 40) * 40,
  Z1 = Math.ceil(cl(Math.max(...zs) + 20, cam.z) / 40) * 40;
 const NT = Math.round(n * Math.min(3, Math.max(0.6, ((X1 - X0) * (Z1 - Z0)) / 1e4))),
  snF = snowOn ? 0.25 + (0.4 * snowCount) / 15000 : 0,
  P = [],
  U = [],
  C = [],
  I = [];
 for (let i = 0; i < NT; i++) {
  const r = mul(sd + i * 7717),
   wn = createNoise2D(mul(sd + i * 31 + 1)),
   sp = ['fox', 'hare', 'deer'][(r() * 3) | 0],
   K = (50 + r() * 90) | 0,
   B = [],
   Nm = [];
  let x = X0 + r() * (X1 - X0),
   z = Z0 + r() * (Z1 - Z0),
   a = r() * 6.283;
  for (let k = 0; k < K; k++) {
   a += wn(k / 30, 0) * 0.1 + wn(k / 8, 7) * 0.06;
   B.push([x, z]);
   Nm.push([-Math.sin(a), Math.cos(a)]);
   x += Math.cos(a);
   z += Math.sin(a);
  }
  const off = smooth(
   smooth(
    B.map(([bx, bz], k) => {
     const rr = rho(bx, bz),
      gx = (rho(bx + 1.5, bz) - rho(bx - 1.5, bz)) / 3,
      gz = (rho(bx, bz + 1.5) - rho(bx, bz - 1.5)) / 3,
      gn = gx * Nm[k][0] + gz * Nm[k][1];
     return Math.max(-6, Math.min(6, ((0.7 - rr) * gn) / (gn * gn + 0.004))) * sstep(0.02, 0.15, rr + Math.hypot(gx, gz) * 4) * 0.8;
    }),
    10
   ),
   10
  );
  for (let it = 0; it < 6; it++) {
   const ps = B.map(([bx, bz], k) => {
    const [nx, nz] = Nm[k],
     px = bx + nx * off[k],
     pz = bz + nz * off[k];
    let s0 = 0;
    ob(px, pz, ([ox, oz, c]) => {
     const dx = px - ox,
      dz = pz - oz,
      s = dx * nx + dz * nz,
      al = dx * nz - dz * nx,
      nd = Math.sqrt(Math.max(0, c * c - al * al)) - Math.abs(s);
     if (nd > 0) s0 += (s >= 0 ? 1 : -1) * nd;
    });
    return s0;
   });
   if (!ps.some(v => v)) break;
   smooth(ps, 3).forEach((v, k) => (off[k] += v * 1.5));
  }
  let Q = B.map(([bx, bz], k) => [bx + Nm[k][0] * off[k], bz + Nm[k][1] * off[k]]);
  const k0 = Q.findIndex(q => wet(...q));
  if (k0 >= 0) {
   if (k0 < 10) continue;
   const bk = [];
   for (let j = 1; j < Math.min(30, k0 - 2); j++) {
    const q = Q[k0 - 2 - j],
     nn = Nm[k0 - 2 - j],
     o = 2 * sstep(0, 5, j);
    bk.push([q[0] + nn[0] * o, q[1] + nn[1] * o]);
   }
   Q = Q.slice(0, k0 - 1).concat(bk);
  }
  const rp = mul(sd + i * 13 + 5),
   PR = PRINT[sp],
   base = 0.1 + r() * 0.45 + snF,
   cum = [0];
  for (let k = 1; k < Q.length; k++) cum.push(cum[k - 1] + Math.hypot(Q[k][0] - Q[k - 1][0], Q[k][1] - Q[k - 1][1]));
  for (let s = rp() * PR.step, seg = 0, side = 1; s < cum.at(-1); s += PR.step * (0.88 + rp() * 0.24)) {
   while (cum[seg + 1] < s) seg++;
   const A = Q[seg],
    Bq = Q[seg + 1],
    L = cum[seg + 1] - cum[seg] || 1,
    t = (s - cum[seg]) / L,
    hj = (rp() - 0.5) * PR.turn,
    f0x = (Bq[0] - A[0]) / L,
    f0z = (Bq[1] - A[1]) / L,
    fx = f0x * Math.cos(hj) - f0z * Math.sin(hj),
    fz = f0x * Math.sin(hj) + f0z * Math.cos(hj);
   const lat = PR.alternate ? (side = -side) * PR.alternate : (rp() - 0.5) * PR.lateral,
    px = A[0] + (Bq[0] - A[0]) * t - fz * lat,
    pz = A[1] + (Bq[1] - A[1]) * t + fx * lat,
    row = Math.round(Math.min(1, Math.max(0, base + wn(s / 25, 3) * 0.25)) * 2),
    h = PR.q / 2,
    b = P.length / 3,
    tc = tCol(px, pz);
   if (wet(px, pz)) continue;
   for (let j = 0; j < 3; j++)
    for (let k = 0; k < 3; k++) {
     const u = (k - 1) * h,
      v = (j - 1) * h,
      wx = px - fz * u + fx * v,
      wz = pz + fx * u + fz * v;
     P.push(wx, Ht(wx, wz) + 0.01, wz);
     U.push((PR.c + 0.02 + k * 0.48) / 3, 1 - (row + 1) / 3 + (0.02 + j * 0.48) / 3);
     C.push(...tc);
    }
   for (let j = 0; j < 2; j++)
    for (let k = 0; k < 2; k++) {
     const v0 = b + j * 3 + k;
     I.push(v0, v0 + 1, v0 + 3, v0 + 1, v0 + 4, v0 + 3);
    }
  }
 }
 return { P, U, C, I };
}
