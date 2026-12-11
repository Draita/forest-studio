/*
 * floorPlace.js - the pure placement half of gen/floor.js (no three.js, runs in Node): floorRules (scatter densities + spatial hash) and placeFloor (where the fallen logs, stumps,
 * moss, mushrooms, bracket fungi and evergreen ferns go, with matrices and colours as plain numbers). gen/floor.js buildFloor and the ground.floorPlace node both call it,
 * so the meshes and the graph see the same lists. Rules after Infinigen's tree-floor scatter (Princeton, BSD-3, https://github.com/princeton-vl/infinigen).
 *
 * placeFloor(ctx) -> { logs: [{ type, vi, sn, items: [matrix] }], small: [{ k, i, items: [[matrix, [r, g, b]]] }], nLogs, nSmall }
 *   ctx: { R (floorRules), stands [{ W: [[x, z, crown, h]], con, sn, seed }], TR, amt { un, pl }, cam { x, z }, fw { x, z } | null, ht, depth, sd, reach = 60,
 *          scan(type, vi, sn) -> { L, n, P, N } | null   one log / stump variant: length (m) and its scan mesh vertices (n of them; flat position / normal arrays) for the moss and fungi spots }
 *   Without scan (or with n = 0) logs keep a 4 m length and get no moss / fungi.
 * Matrices are 16 numbers, column-major (three.js Matrix4.elements); colours are linear r, g, b.
 */
import { mul, sstep } from '../../lib/util.js';
import { createNoise2D } from './noise.js';
import { cross, normalize, addScaled, quatEulerXYZ, quatAxisAngle, applyQuat, basis, rotY, mulM, scaleM, setPos, compose } from './mat.js';

const Y = [0, 1, 0];
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const trunkR = t => t[3] / (t[4] ? 70 : 60);

/* per type: sl slope (rise/run) fade-out [from, to]; sh crown-cover ramp-in; td distance-to-trunk band [in0, in1, out0, out1]; sn snow-depth fade-out; hl weight of hollows; nz [freq, lo, hi] noise mask */
export const RULES = {
 log: { sl: [0.4, 0.8], nz: [0.04, -0.9, -0.4] },
 stump: { sl: [0.4, 0.8], nz: [0.04, -0.9, -0.4] },
 moss: { sl: [0.5, 1], sh: [0.15, 0.8], sn: [0.4, 1], hl: 0.4, nz: [0.12, -0.6, 0.1] },
 mush: { sl: [0.4, 0.9], sh: [0.3, 1], sn: [0.3, 0.8], hl: 0.6, nz: [0.15, -0.4, 0.2] },
 fern: { sl: [0.35, 0.8], sh: [0.2, 1], td: [0.5, 1.2, 5, 10], sn: [0.12, 0.42], hl: 0.5, nz: [0.1, -0.5, 0.3] },
 plant: { sl: [0.5, 1], nz: [0.2, -0.9, -0.3] }
};

export function floorRules({ TR, ht, depth, wet, sd }) {
 const CS = 12;
 const tm = new Map();
 const nz = {};
 const sp = new Map();
 const SC = 4;
 TR.forEach(t => {
  const k = Math.floor(t[0] / CS) * 7919 + Math.floor(t[1] / CS);
  (tm.get(k) ?? tm.set(k, []).get(k)).push(t);
 });
 const eachT = (x, z, f) => {
  const i = Math.floor(x / CS);
  const j = Math.floor(z / CS);
  for (let a = i - 1; a <= i + 1; a++) for (let b = j - 1; b <= j + 1; b++) tm.get(a * 7919 + b)?.forEach(f);
 };
 const near = (x, z) => {
  let d = 1e9;
  eachT(x, z, t => {
   d = Math.min(d, Math.hypot(x - t[0], z - t[1]) - trunkR(t));
  });
  return d;
 };
 const cover = (x, z) => {
  let s = 0;
  eachT(x, z, t => {
   s += 1 - sstep(0.35, 1.1, Math.hypot(x - t[0], z - t[1]) / Math.max(1, t[2]));
  });
  return Math.min(1, s);
 };
 const slope = (x, z) => Math.hypot(ht(x + 0.75, z) - ht(x - 0.75, z), ht(x, z + 0.75) - ht(x, z - 0.75)) / 1.5;
 const hollow = (x, z) => {
  const h = ht(x, z);
  return sstep(-0.02, 0.12, (ht(x + 2, z) + ht(x - 2, z) + ht(x, z + 2) + ht(x, z - 2)) / 4 - h);
 };
 const N = k => (nz[k] ??= createNoise2D(mul(sd + k.length * 977 + k.charCodeAt(0) * 31 + k.charCodeAt(1) * 7)));
 /* density 0..1 of a scatter type at (x, z); cheap tests first so most rejected points cost one noise and a hash lookup */
 const dens = (type, x, z) => {
  const q = RULES[type];
  if (!q || wet(x, z)) return 0;
  let d = q.nz ? sstep(q.nz[1], q.nz[2], N(type)(x * q.nz[0], z * q.nz[0])) : 1;
  if (d < 0.02) return 0;
  const cv = q.sh || q.sn ? cover(x, z) : 0;
  if (q.sh) d *= sstep(q.sh[0], q.sh[1], cv);
  if (d < 0.02) return 0;
  if (q.td) {
   const e = near(x, z);
   d *= sstep(q.td[0], q.td[1], e) * (1 - sstep(q.td[2], q.td[3], e));
   if (d < 0.02) return 0;
  }
  if (q.sl) {
   d *= 1 - sstep(q.sl[0], q.sl[1], slope(x, z));
   if (d < 0.02) return 0;
  }
  if (q.sn) d *= 1 - sstep(q.sn[0], q.sn[1], depth(x, z) * (1 - 0.45 * cv));
  if (q.hl && d > 0.02) d *= 1 - q.hl + q.hl * hollow(x, z);
  return d;
 };
 /* spatial hash of discs [x, z, r]: free() tests a disc against everything placed so far, take() places it (types keep apart because they share the hash) */
 const key = (x, z) => Math.floor(x / SC) * 7919 + Math.floor(z / SC);
 const free = (x, z, r) => {
  let ok = true;
  const i = Math.floor(x / SC);
  const j = Math.floor(z / SC);
  for (let a = i - 1; a <= i + 1 && ok; a++)
   for (let b = j - 1; b <= j + 1 && ok; b++)
    sp.get(a * 7919 + b)?.forEach(o => {
     if (Math.hypot(x - o[0], z - o[1]) < r + o[2]) ok = false;
    });
  return ok;
 };
 const take = (x, z, r) => {
  (sp.get(key(x, z)) ?? sp.set(key(x, z), []).get(key(x, z))).push([x, z, r]);
 };
 const put = (x, z, r) => free(x, z, r) && (take(x, z, r), true);
 return { dens, near, cover, free, take, put, slope };
}

export const NV = { log: 4, stump: 3 };
export const snowK = sn => Math.round(sn * 4) / 4;

export function placeFloor(ctx) {
 const { R, stands, TR, amt, cam, ht, sd } = ctx;
 const reach = ctx.reach ?? 60;
 const rnd = mul(sd + 4321);
 const logs = new Map();
 const small = new Map();
 const add2 = (type, vi, sn, m) => {
  const k = type + vi + '|' + snowK(sn);
  (logs.get(k) ?? logs.set(k, { type, vi, sn: snowK(sn), items: [] }).get(k)).items.push(m);
 };
 const add = (k, i, m, col) => {
  const key = k + i;
  (small.get(key) ?? small.set(key, { k, i, items: [] }).get(key)).items.push([m, col]);
 };
 const col = (r, a, b) => [a + (b - a) * r(), a + (b - a) * r() * 0.5 + 0.05, a + (b - a) * r() * 0.4];
 const mossCol = r => {
  const v = 0.8 + r() * 0.35;
  return [v, v * (0.94 + r() * 0.1), v * (0.88 + r() * 0.2)];
 };
 const scans = new Map();
 const scanOf = (type, vi, sn) => {
  const k = type + vi + '|' + snowK(sn);
  if (!scans.has(k)) scans.set(k, ctx.scan?.(type, vi, snowK(sn)) ?? { L: 4, n: 0, P: null, N: null });
  return scans.get(k);
 };
 /* surface point of a placed log / stump scan mesh: random vertex, world position + normal (pv / nv are reused, as in the three.js version) */
 let pv = [0, 0, 0];
 let nv = [0, 0, 0];
 const surf = (sc, p0, qq, s, f) => {
  const i = (rnd() * sc.n) | 0;
  const p = applyQuat([sc.P[3 * i] * s, sc.P[3 * i + 1] * s, sc.P[3 * i + 2] * s], qq);
  pv = [p[0] + p0[0], p[1] + p0[1], p[2] + p0[2]];
  nv = applyQuat([sc.N[3 * i], sc.N[3 * i + 1], sc.N[3 * i + 2]], qq);
  if (pv[1] > ht(pv[0], pv[2]) + 0.03) f(pv, nv);
 };
 const decorate = (sc, p0, qq, s, rot, sn) => {
  if (!sc.n) return;
  const uu = amt.un;
  const L = sc.L * s;
  for (let n = 0, t = 0, N = Math.round(L * (rot ? 14 : 10) * uu * (1 - 0.35 * sn)) + 1; n < N && t < N * 12; t++) {
   surf(sc, p0, qq, s, (p, nn) => {
    if (rnd() > sstep(-0.1, 0.6, -nn[2]) * (1 - sstep(0.45, 0.8, nn[1]))) return;
    n++;
    const y = [...nv];
    const x = normalize(cross(y, Math.abs(y[1]) < 0.95 ? Y : [1, 0, 0]));
    const z = cross(x, y);
    const m = mulM(basis(x, y, z), rotY(rot ? rnd() * 6.283 : (rnd() - 0.5) * 0.8));
    const r = (0.035 + rnd() * 0.05) * Math.sqrt(s) * (rot ? 1.3 : 1);
    scaleM(m, r, r, r);
    const q = addScaled(p, y, -0.012);
    setPos(m, q[0], q[1], q[2]);
    add('moss', (rnd() * 3) | 0, m, mossCol(rnd));
   });
  }
  for (let n = 0, t = 0, N = Math.floor(rnd() * (1.2 + L * (rot ? 0.9 : 0.4)) * uu * (rot ? 2 : 1)); n < N && t < N * 20; t++)
   surf(sc, p0, qq, s, (p, nn) => {
    if (nn[1] > 0.55 || nn[1] < -0.3 || Math.hypot(nn[0], nn[2]) < 0.5) return;
    n++;
    const hv = normalize([nn[0], 0, nn[2]]);
    const m = basis([...hv], Y, cross(hv, Y));
    const q = addScaled(p, hv, -0.012);
    setPos(m, q[0], q[1], q[2]);
    const r = Math.sqrt(s) * (0.7 + rnd() * 0.8);
    scaleM(m, r, r, r);
    add('brk', (rnd() * 2) | 0, m, new Array(3).fill(0.8 + rnd() * 0.25));
   });
 };
 /* ---- logs fall away from a stand, stumps stand in it and at its edge */
 for (const st of stands) {
  const W = st.W;
  const n = W.length;
  if (!n) continue;
  const r = mul(sd + st.seed * 131 + n * 17);
  const sn = st.sn ?? 0.5;
  const cx = W.reduce((a, t) => a + t[0], 0) / n;
  const cz = W.reduce((a, t) => a + t[1], 0) / n;
  const mh = W.reduce((a, t) => a + t[3], 0) / n;
  const pick = outer => {
   let b = W[(r() * n) | 0];
   if (outer)
    for (let k = 0; k < 4; k++) {
     const t = W[(r() * n) | 0];
     if (Math.hypot(t[0] - cx, t[1] - cz) > Math.hypot(b[0] - cx, b[1] - cz)) b = t;
    }
   return b;
  };
  for (let i = 0, N = Math.min(8, Math.floor(amt.un * (0.4 + 0.4 * Math.sqrt(n)) + r())); i < N; i++)
   for (let tr = 0; tr < 6; tr++) {
    const t = pick(true);
    const vi = (r() * NV.log) | 0;
    const sc = scanOf('log', vi, sn);
    const s = clamp(mh / 13, 0.5, 2.2) * (0.75 + r() * 0.5);
    const L = sc.L * s;
    const away = Math.atan2(t[1] - cz, t[0] - cx) + (r() - 0.5) * (n < 3 ? 6.283 : 1.3);
    const dx = Math.cos(away);
    const dz = Math.sin(away);
    const D = trunkR(t) + L / 2 + 0.1 + r() * t[3] * 0.2;
    const x = t[0] + dx * D;
    const z = t[1] + dz * D;
    if (R.dens('log', x, z) < r()) continue;
    const pts = [-0.5, -0.25, 0, 0.25, 0.5].map(f => [x + dx * L * f, z + dz * L * f]);
    if (pts.some(p => R.near(...p) < 0.12 || R.slope(...p) > 0.8)) continue;
    const rad = 0.35 + 0.25 * s;
    if (!pts.every(p => R.free(p[0], p[1], rad))) continue;
    pts.forEach(p => R.take(p[0], p[1], rad));
    const h0 = ht(pts[0][0], pts[0][1]);
    const h1 = ht(pts[4][0], pts[4][1]);
    const hm = Math.max(ht(x, z), ht(pts[1][0], pts[1][1]), ht(pts[3][0], pts[3][1]));
    const chord = (h0 + h1) / 2;
    const phi = clamp(Math.atan2(h1 - h0, L), -0.35, 0.35);
    const q = quatEulerXYZ(0, -away, phi);
    const p0 = [x, chord + 0.5 * Math.max(0, hm - chord) - 0.03, z];
    add2('log', vi, sn, compose(p0, q, [s, s, s]));
    decorate(sc, p0, q, s, false, sn);
    break;
   }
  for (let i = 0, N = Math.min(8, Math.floor(amt.un * (0.15 + n / 30) + r())); i < N; i++)
   for (let tr = 0; tr < 6; tr++) {
    const t = pick(r() < 0.5);
    const a = r() * 6.283;
    const s = clamp(mh / 14, 0.55, 1.7) * (0.8 + r() * 0.5);
    const D = trunkR(t) + 0.9 + r() * (1.5 + t[3] * 0.15);
    const x = t[0] + Math.cos(a) * D;
    const z = t[1] + Math.sin(a) * D;
    if (R.dens('stump', x, z) < r() || R.near(x, z) < 0.5 * s || !R.put(x, z, 0.4 + 0.3 * s)) continue;
    const vi = (r() * NV.stump) | 0;
    const sc = scanOf('stump', vi, sn);
    const q = quatAxisAngle(Y, r() * 6.283);
    const p0 = [x, ht(x, z) - 0.02, z];
    add2('stump', vi, sn, compose(p0, q, [s, s, s]));
    decorate(sc, p0, q, s, r() < 0.5, sn);
    break;
   }
 }
 /* ---- trunk bases within reach: moss cushions on the north side (-z, away from the sun in the northern forest), small mushrooms */
 for (const t of TR) {
  const dx = t[0] - cam.x;
  const dz = t[1] - cam.z;
  if (dx * dx + dz * dz > reach * reach || t[3] < 3) continue;
  const r = mul(((t[0] * 7919) | 0) ^ ((t[1] * 104729) | 0) ^ sd);
  const rt = trunkR(t);
  const sz = Math.min(1.6, t[3] / 12);
  for (let i = 0, N = Math.floor(amt.un * (0.6 + r() * 1.4) + r() * 0.5); i < N; i++) {
   const a = -1.5708 + (r() + r() - 1) * 1.1;
   const D = rt * (1.1 + r() * 0.5);
   const x = t[0] + Math.cos(a) * D;
   const z = t[1] + Math.sin(a) * D;
   const rr = (0.04 + r() * 0.06) * (0.5 + sz * 0.6);
   if (r() > R.dens('moss', x, z) * 1.6 || !R.put(x, z, rr * 1.2)) continue;
   const m = mulM(basis([1, 0, 0], Y, [0, 0, 1]), rotY(r() * 6.283));
   scaleM(m, rr, rr, rr);
   setPos(m, x, ht(x, z) - 0.01, z);
   add('moss', (r() * 3) | 0, m, mossCol(r));
  }
  for (let i = 0, N = Math.floor(amt.pl * (0.25 + r() * 0.5) + r() * 0.3); i < N; i++) {
   const a = -1.5708 + (r() + r() - 1) * 1.9;
   const D = rt + 0.12 + r() * 0.9 * sz;
   const x = t[0] + Math.cos(a) * D;
   const z = t[1] + Math.sin(a) * D;
   if (r() > R.dens('mush', x, z) * 1.4 || !R.put(x, z, 0.18)) continue;
   const m = setPos(rotY(r() * 6.283), x, ht(x, z) - 0.005, z);
   const k = 0.7 + r() * 0.7;
   scaleM(m, k, k, k);
   setPos(m, x, ht(x, z) - 0.005, z);
   add('mush', (r() * 3) | 0, m, new Array(3).fill(0.85 + r() * 0.15));
  }
 }
 /* ---- evergreen fern clumps where the snow is thin: 2.4 m cells in front of the camera, clustered by the noise mask */
 const fw = ctx.fw;
 const CS = 2.4;
 let nf = 0;
 if (amt.pl > 0.01)
  for (let iz = Math.floor((cam.z - reach) / CS); iz <= (cam.z + reach) / CS && nf < 260; iz++)
   for (let ix = Math.floor((cam.x - reach) / CS); ix <= (cam.x + reach) / CS && nf < 260; ix++) {
    const dx = ix * CS - cam.x;
    const dz = iz * CS - cam.z;
    if (dx * dx + dz * dz > reach * reach || (fw && dx * fw.x + dz * fw.z < -8)) continue;
    const r = mul(((ix * 73856093) ^ (iz * 19349663) ^ (sd * 83492791) ^ 55) | 0);
    const x = (ix + r()) * CS;
    const z = (iz + r()) * CS;
    const u = r();
    if (u > 0.8 * Math.min(1, amt.pl) || u > R.dens('fern', x, z) * 0.9 || !R.put(x, z, 0.5)) continue;
    nf++;
    const s = 0.7 + r() * 0.6;
    const p = [x, ht(x, z) - Math.min(0.12, ctx.depth(x, z) * 0.3), z];
    const qe = quatEulerXYZ((r() - 0.5) * 0.2, r() * 6.283, (r() - 0.5) * 0.2);
    const m = compose(p, qe, [s, s, s]);
    add('fern', (r() * 3) | 0, m, col(r, 0.75, 1));
   }
 const L = [...logs.values()];
 const S = [...small.values()];
 return { logs: L, small: S, nLogs: L.reduce((a, b) => a + b.items.length, 0), nSmall: S.reduce((a, b) => a + b.items.length, 0) };
}
