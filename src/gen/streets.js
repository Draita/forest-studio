/*
 * streets.js - the street sink: planned ribbons (lib/streetPlan.js) + furniture (lib/streetPlace.js) -> plain BufferGeometry per material key, grounded on Ht.
 * Pure of the editor: terrain access comes in as deps { Ht, tCol }, so tools can call it too. Returns { g: {key: geo}, lamps, walks, specs, junctions, walls, buildings: [{G, base}] (houses option: terraced rows, G = buildingMesh output, y relative to base), stats }.
 * Keys are PM keys (propmats.js): cobble setts herringbone fan asphalt pavers granite slush mark (paving, metric uv, one texture tile per PAVE_TILE m), rsnow (world uv + tCol colour), rwet (the carriageway snow cover: rsnow + uv1.x wetness, see wetRamp),
 * plus the prop keys of streetProps.js. Snow is geometry (a cover mesh whose vertices sink under the stones where the mask is low), never alpha, so the path tracer sees it.
 *
 * Credits: ribbon-along-a-polyline with a cross-section profile and a junction patch from the ring of the arms' corners is our own; the ruts / trodden-centre snow mask idea follows SnowTrail-style deformation (concept only). All code here is our own.
 */
import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { createNoise3D } from 'simplex-noise';
import { mul, sstep } from '../lib/util.js';
import KIT from '../lib/streetKit.json' with { type: 'json' };
import { curvesToList, planStreets, findJunctions, junctionPoly, resample, insideOther, nearestOn, demoCurves } from '../lib/streetPlan.js';
import { placeFurniture, busStops } from '../lib/streetPlace.js';
import { streetProp, lanternBulbVar } from './streetProps.js';
import LIFE from '../lib/townLife.json' with { type: 'json' };
import { bank, lineFoot, SNOW } from './snow.js';
import { buildingMesh } from './buildings.js';
import { specFromLot } from '../graph/lib/buildingPipeline.js';
import ERA from '../lib/streetEras.json' with { type: 'json' };
import { poolOf, makePoolLight, makeSpillLight, addLights, bakePool, lampState } from './poolLight.js';
import LAMP_KIT from '../lib/lampKits.json' with { type: 'json' };

/* material keys whose vertices carry the pool light attribute 'pl' (propmats.js poolEmissive reads it) */
const POOLK = new Set(['asphalt', 'mark', 'pavers', 'granite', 'slush', 'cobble', 'setts', 'herringbone', 'fan', 'rsnow', 'rwet']);
const WORLD = (x, z) => [0.5 + x / 900, 0.5 - z / 900];
/* mesh accumulator for one key */
class Acc {
 constructor(wet) {
  this.W = wet ? [] : null;
  this.P = [];
  this.U = [];
  this.C = [];
  this.I = [];
 }
 v(x, y, z, u, w, c = [1, 1, 1], wt = 0) {
  this.W?.push(...(Array.isArray(wt) ? wt : [wt, 0.5]));
  this.P.push(x, y, z);
  this.U.push(u, w);
  this.C.push(...c);
  return this.P.length / 3 - 1;
 }
 /* rows of vertex indices -> triangles, flipped as a whole so the normals point up */
 grid(rows, skip, face) {
  const I = [];
  const R = [];
  for (let k = 1; k < rows.length; k++) {
   if (skip?.[k - 1] || skip?.[k]) continue;
   for (let i = 1; i < rows[k].length; i++) {
    const a = rows[k - 1][i - 1];
    const b = rows[k - 1][i];
    const c = rows[k][i - 1];
    const d = rows[k][i];
    I.push(a, c, b, b, c, d);
    R.push(k, k);
   }
  }
  let s = 0;
  for (let i = 0; i < I.length; i += 3) {
   const [a, b, c] = [I[i] * 3, I[i + 1] * 3, I[i + 2] * 3];
   const P = this.P;
   if (face) {
    /* vertical risers: no "up", so wind toward the wanted horizontal normal face[row] = [x, z] */
    const ux = P[b] - P[a];
    const uy = P[b + 1] - P[a + 1];
    const uz = P[b + 2] - P[a + 2];
    const vx = P[c] - P[a];
    const vy = P[c + 1] - P[a + 1];
    const vz = P[c + 2] - P[a + 2];
    const f = face[R[i / 3]];
    s += (uy * vz - uz * vy) * f[0] + (ux * vy - uy * vx) * f[1];
   } else s += (P[b + 2] - P[a + 2]) * (P[c] - P[a]) - (P[b] - P[a]) * (P[c + 2] - P[a + 2]);
  }
  if (s < 0) for (let i = 0; i < I.length; i += 3) [I[i + 1], I[i + 2]] = [I[i + 2], I[i + 1]];
  this.I.push(...I);
 }
 geo() {
  if (!this.I.length) return null;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(this.P, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(this.U, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(this.C, 3));
  if (this.W) g.setAttribute('uv1', new THREE.Float32BufferAttribute(this.W, 2));
  g.setIndex(this.I);
  g.computeVertexNormals();
  return g;
 }
}
const asIndexed = x => {
 if (!x.index) x.setIndex(new THREE.BufferAttribute(Uint32Array.from({ length: x.attributes.position.count }, (_, i) => i), 1));
 return x;
};
/* wet slush / puddles: uv1.x = wetness 0..1 (street snow cover 'rwet' here, the town ribbons in sinks/city.js) read through this ramp as the roughnessMap (g: 1 dry -> 0.1 wet),
   so a plain map, no node: Live's SSR (roughness < 0.35) and the tracer's roughnessMap both see it, at no extra cost */
let WETR;
export const wetRamp = () => {
 if (WETR) return WETR;
 const d = new Uint8Array(64 * 4);
 for (let i = 0; i < 64; i++) d.set([255, Math.round(255 * (1 - 0.9 * (i / 63))), 255, 255], i * 4);
 WETR = new THREE.DataTexture(d, 64, 1);
 WETR.magFilter = WETR.minFilter = THREE.LinearFilter;
 WETR.channel = 1;
 WETR.needsUpdate = true;
 return WETR;
};
const lerp = (a, b, t) => a + (b - a) * t;
const mixc = (a, b, t) => a.map((x, i) => lerp(x, b[i], t));

/* ---------- cross-section ---------- */
/* numbers per era in lib/streetEras.json; any era but 'old' takes the modern section */
/* surface dy at lateral offset o (m, + = left) before junction flattening */
function dyAt(sp, o) {
 const hw = sp.width / 2;
 const a = Math.abs(o);
 if (sp.era === 'old') {
  const E = ERA.old;
  const cg = E.centerGutter;
  if (sp.gutter === 'center') return cg.base - cg.depth * Math.exp(-((a / cg.width) ** 2)) - cg.dish * (1 - (a / hw) ** 2);
  return E.crown * (1 - (a / hw) ** 2) - (a > hw - E.edgeGutter.band ? E.edgeGutter.drop : 0);
 }
 const E = ERA.modern;
 return E.crown * (1 - (a / hw) ** 2) - (a > hw - E.edgeGutter.band ? E.edgeGutter.drop : 0);
}
/* carriageway profile: [offset, key] breakpoints (each key covers up to the next) */
function breaks(sp) {
 const hw = sp.width / 2;
 if (sp.era === 'old' && sp.gutter === 'edge') {
  const es = ERA.old.edgeStrip;
  return [[-hw, es.key], [-hw + es.w, sp.surface], [hw - es.w, es.key], [hw, null]];
 }
 if (sp.era === 'modern' && sp.surface === 'asphalt') {
  const es = ERA.modern.edgeStrip;
  return [[-hw, es.key], [-hw + es.w, sp.surface], [hw - es.w, es.key], [hw, null]];
 }
 return [[-hw, sp.surface], [hw, null]];
}
const kerbH = sp => (sp.era === 'old' ? ERA.old.kerbH : ERA.modern.kerbH);

export function buildStreets(P, deps) {
 const { Ht, tCol } = deps;
 const rng = mul((P.seed | 0) * 7 + 1);
 const n3 = createNoise3D(mul((P.seed | 0) * 13 + 5));
 const snow = Math.max(0, Math.min(1, P.snow ?? 0.7));
 const list = P.list ?? curvesToList(P.curves) ?? demoCurves(P.layout ?? 'cross', P.seed);
 const specs = planStreets(list.length ? list : demoCurves(P.layout ?? 'cross', P.seed), { era: P.era ?? 'old', coreX: P.coreX ?? 0, coreZ: P.coreZ ?? 0, coreR: P.coreR ?? 60, seed: P.seed | 0 });
 const J = findJunctions(specs);
 const stops = busStops(specs, J);
 const A = {};
 const acc = k => (A[k] ??= new Acc(k === 'rwet' || k === 'asphalt'));
 const Y0 = 0.05;
 /* parked cars stand on the road surface (crown + Y0 over the ground sample), the bare patch just over it (townLife.json modernParking) */
 const PARK_LIFT = { 'car-capped': LIFE.modernParking.lift, 'car-dusted': LIFE.modernParking.lift, 'bare-bay': LIFE.modernParking.bareLift };
 /* main arm direction of every junction (junction field axes) */
 const JA = J.map(j => {
  const b = j.arms.reduce((m, a) => (a.hw > m.hw ? a : m), j.arms[0]);
  return [Math.cos(b.a), Math.sin(b.a)];
 });
 /* wheel paths of turning and straight traffic through each junction: a quadratic curve from the incoming lane centre of one arm (at the zebra distance) to the outgoing lane centre of another, control point where the two lane lines meet (road.junctionPat.turn) */
 const JT = J.map(j => {
  const TP = KIT.road.junctionPat.turn;
  const paths = [];
  const D0 = j.R * 0.62 + 3.2;
  for (const A of j.arms) {
   for (const B of j.arms) {
    if (A === B || A.hw < 2.2 || B.hw < 2.2) continue;
    const ax = Math.cos(A.a);
    const az = Math.sin(A.a);
    const bx = Math.cos(B.a);
    const bz = Math.sin(B.a);
    const p0 = [j.x + ax * D0 - az * A.hw * TP.lane, j.z + az * D0 + ax * A.hw * TP.lane];
    const p2 = [j.x + bx * D0 + bz * B.hw * TP.lane, j.z + bz * D0 - bx * B.hw * TP.lane];
    const den = ax * bz - az * bx;
    let c = [(p0[0] + p2[0]) / 2, (p0[1] + p2[1]) / 2];
    if (Math.abs(den) > 0.2) {
     const t = ((p2[0] - p0[0]) * bz - (p2[1] - p0[1]) * bx) / den;
     c = [p0[0] + ax * t, p0[1] + az * t];
     const dd = Math.hypot(c[0] - j.x, c[1] - j.z);
     if (dd > j.R * 3) c = [(p0[0] + p2[0]) / 2, (p0[1] + p2[1]) / 2];
    }
    const pl = [];
    for (let k = 0; k <= TP.steps; k++) {
     const t = k / TP.steps;
     pl.push([(1 - t) * (1 - t) * p0[0] + 2 * t * (1 - t) * c[0] + t * t * p2[0], (1 - t) * (1 - t) * p0[1] + 2 * t * (1 - t) * c[1] + t * t * p2[1]]);
    }
    paths.push(pl);
   }
  }
  return paths;
 });
 const turnD = (ji, x, z) => {
  let m = 99;
  for (const pl of JT[ji])
   for (let k = 0; k < pl.length - 1; k++) {
    const [x0, z0] = pl[k];
    const dx = pl[k + 1][0] - x0;
    const dz = pl[k + 1][1] - z0;
    const t = Math.max(0, Math.min(1, ((x - x0) * dx + (z - z0) * dz) / (dx * dx + dz * dz || 1)));
    m = Math.min(m, Math.hypot(x - x0 - dx * t, z - z0 - dz * t));
   }
  return m;
 };
 const flat = (x, z) => {
  let m = 0;
  for (const j of J) m = Math.max(m, 1 - sstep(j.R * 0.85, j.R * 1.25, Math.hypot(x - j.x, z - j.z)));
  return m;
 };
 const gy = (x, z, dy) => Ht(x, z) + Y0 + dy * (1 - flat(x, z));
 const frame = S =>
  S.map((p, i) => {
   const a = S[Math.max(0, i - 1)];
   const b = S[Math.min(S.length - 1, i + 1)];
   const l = Math.hypot(b.x - a.x, b.z - a.z) || 1;
   return { ...p, tx: (b.x - a.x) / l, tz: (b.z - a.z) / l };
  });
 const hsh = (x, z, n) => {
  const t = Math.sin(x * 127.1 + z * 311.7 + n * 74.7) * 43758.5453;
  return t - Math.floor(t);
 };
 /* dents in the snow (boot prints, cleared door paths; negative = kicked-up clumps): a 1 m cell hash of gaussians, read by the snow cover and the facade drifts */
 const dentCells = new Map();
 const addDent = (x, z, r, dep) => {
  const k = Math.floor(x) * 100003 + Math.floor(z);
  const c = dentCells.get(k);
  if (c) c.push([x, z, r, dep]);
  else dentCells.set(k, [[x, z, r, dep]]);
 };
 const dentAt = (x, z) => {
  let d = 0;
  const ci = Math.floor(x);
  const cj = Math.floor(z);
  for (let i = ci - 1; i <= ci + 1; i++) {
   for (let j = cj - 1; j <= cj + 1; j++) {
    const c = dentCells.get(i * 100003 + j);
    if (!c) continue;
    for (const [px, pz, r, dep] of c) {
     const q = ((x - px) ** 2 + (z - pz) ** 2) / (r * r);
     if (q < 4) d += dep * Math.exp(-q);
    }
   }
  }
  return d;
 };
 /* alternating left / right boot prints along a polyline of [x, z]; dep m deep, now and then a kicked-up clump beside a print */
 const trail = (pl, step, dep, seedv) => {
  let s = 0;
  let side = 1;
  for (let i = 1; i < pl.length; i++) {
   const dx0 = pl[i][0] - pl[i - 1][0];
   const dz0 = pl[i][1] - pl[i - 1][1];
   const len = Math.hypot(dx0, dz0);
   if (len < 1e-6) continue;
   const dx = dx0 / len;
   const dz = dz0 / len;
   for (; s < len; s += step * (0.85 + 0.3 * hsh(pl[i][0] + s, pl[i][1], seedv))) {
    const x = pl[i - 1][0] + dx * s - dz * side * 0.1;
    const z = pl[i - 1][1] + dz * s + dx * side * 0.1;
    addDent(x + dx * 0.09, z + dz * 0.09, 0.12, dep);
    addDent(x - dx * 0.09, z - dz * 0.09, 0.12, dep * 0.8);
    if (hsh(x, z, seedv + 3) > 0.62) addDent(x + dx * 0.32 - dz * side * 0.14, z + dz * 0.32 + dx * side * 0.14, 0.09, -dep * 0.55);
    side = -side;
   }
   s -= len;
  }
 };
 const snowJobs = [];
 /* light pools baked into the road / sidewalk snow colour (Live has no per-lamp lights for them): filled from the furniture list just before the snow jobs run */
 const pools = [];
 const poolAt = (x, z) => {
  let r = 1;
  let g = 1;
  let b = 1;
  for (const q of pools) {
   const dd = ((x - q.x) ** 2 + (z - q.z) ** 2) / (q.r * q.r);
   if (dd >= 1) continue;
   const f = q.k * (1 - dd) ** 2;
   r *= 1 + f * (q.t[0] - 1);
   g *= 1 + f * (q.t[1] - 1);
   b *= 1 + f * (q.t[2] - 1);
  }
  return [r, g, b];
 };
 const poolLight = makePoolLight(pools);
 const drifts = [];
 const walks = [];
 const stats = { streets: specs.length, junctions: J.length, tris: 0 };

 specs.forEach((sp, si) => {
  const hw = sp.width / 2;
  const S = frame(resample(sp.pts, 1.5));
  const R = mul(sp.seed * 3 + 1);
  const blocked = S.map(p => insideOther(specs, si, p.x - p.tz * (hw + 0.5), p.z + p.tx * (hw + 0.5), 0.05) || insideOther(specs, si, p.x + p.tz * (hw + 0.5), p.z - p.tx * (hw + 0.5), 0.05));
  const L = S[S.length - 1].s;
  /* carriageway: strips along the breakpoints, subdivided to ~1.2 m across */
  const br = breaks(sp);
  for (let b = 0; b + 1 < br.length; b++) {
   const [o0, key] = br[b];
   const o1 = br[b + 1][0];
   const n = Math.max(1, Math.ceil((o1 - o0) / 1.2));
   const rows = S.map(p => {
    const row = [];
    for (let k = 0; k <= n; k++) {
     const o = lerp(o0, o1, k / n);
     const x = p.x - p.tz * o;
     const z = p.z + p.tx * o;
     const rut = sp.era === 'old' ? Math.exp(-(((Math.abs(o) - 0.8) / 0.3) ** 2)) * (0.5 + 0.5 * sstep(-0.2, 0.3, n3(p.s * 0.03, 3, sp.seed))) : Math.exp(-(((Math.abs(o) - 0.9) / 0.4) ** 2)) * 0.5;
     const dirt = 1 - 0.28 * rut * (0.4 + snow * 0.6) - 0.1 * (n3(x * 0.8, z * 0.8, 2) * 0.5 + 0.5) * (sp.era === 'old' ? 1 : 0.5);
     row.push(acc(key).v(x, gy(x, z, dyAt(sp, o)), z, p.s, o, [dirt, dirt, dirt], [hw, 0]));
    }
    return row;
   });
   acc(key).grid(rows);
  }
  /* kerb + sidewalk, each side */
  if (sp.kerb) {
   for (const side of [1, -1]) {
    const kh = kerbH(sp);
    const kw = 0.18;
    const sw = sp.sidewalk || 0;
    const prof = [[hw, 0, 'granite'], [hw, kh, 'granite'], [hw + kw, kh, sw ? 'pavers' : 'granite']];
    if (sw) prof.push([hw + kw + sw, kh, null]);
    for (let b = 0; b + 1 < prof.length; b++) {
     const [o0, d0, key] = prof[b];
     const [o1, d1] = prof[b + 1];
     const rows = S.map(p => {
      return [[o0, d0], [o1, d1]].map(([o, d]) => {
       const x = p.x - p.tz * o * side;
       const z = p.z + p.tx * o * side;
       const base = Ht(x, z) + Y0 + dyAt(sp, hw) * (1 - flat(x, z));
       const wob = 1 + 0.06 * n3(p.s * 0.5, side, 7);
       return acc(key).v(x, base + d * wob, z, p.s, o0 === o1 ? d : o, [0.95, 0.95, 0.95]);
      });
     });
     /* risers (same offset, vertical) face the carriageway: toward -o along this side's lateral axis */
     acc(key).grid(rows, blocked, o0 === o1 ? S.map(p => [p.tz * side, -p.tx * side]) : undefined);
    }
   }
  }
  /* snow cover: finer grid over the carriageway, ruts / trodden centre / fresh edges, ploughed on modern streets */
  if (snow > 0.02) snowJobs.push(() => {
   const SS = frame(resample(sp.pts, sp.era === 'old' ? 0.3 : KIT.road.coverStep));
   const nc = Math.max(4, Math.ceil((hw * 2) / 0.14));
   /* own key (rwet): the snow material plus uv1 wetness, which the props' and drifts' rsnow do not carry (merge needs equal attributes) */
   const sn = acc('rwet');
   const plaza = sp.cls === 'plaza';
   const rows = SS.map(p => {
    const row = [];
    /* ruts wander across the lane and change width along it; two tracks, so a centre line that drifts with s */
    const drift = 0.14 * n3(p.s * 0.045, 21, sp.seed);
    const rc = 0.8 + 0.12 * n3(p.s * 0.03, 23, sp.seed);
    const rw = 0.2 + 0.07 * (n3(p.s * 0.06, 25, sp.seed) * 0.5 + 0.5);
    const traffic = 0.4 + 0.6 * sstep(-0.3, 0.4, n3(p.s * 0.02, 5, sp.seed));
    for (let k = 0; k <= nc; k++) {
     const o = lerp(-hw, hw, k / nc);
     const a = Math.abs(o);
     const x = p.x - p.tz * o;
     const z = p.z + p.tx * o;
     let d = snow * 0.1 * (0.6 + 0.4 * (n3(x * 0.4, z * 0.4, 11) * 0.5 + 0.5));
     const tc = tCol(x, z, Ht(x, z));
     let col = tc;
     let dy = 0;
     let wet = 0;
     let bare = 0;
     let covF = 1;
     if (sp.era === 'old') {
      /* snow heaped against the walls and kerbs, falling off softly toward the middle */
      const heap = sstep(hw - (plaza ? 2.6 : 1.3), hw - 0.05, a);
      const base = d;
      d *= 1 + (plaza ? 2.4 : 1.6) * heap;
      let low = 0;
      if (plaza) {
       /* trodden paths and cobbles showing where people cross: broad noise patches, no wheel tracks */
       const tr = sstep(0.05, 0.45, n3(x * 0.11, z * 0.11, 31)) * (1 - heap);
       low = tr * (0.55 + 0.3 * n3(x * 0.9, z * 0.9, 33));
       d *= 1 - 0.7 * low;
       wet = tr * 0.5;
       col = mixc(tc, [0.58, 0.56, 0.53], wet * 0.55);
       /* thin standing water where the crossing paths are deepest */
       wet = tr * sstep(-0.1, 0.5, n3(x * 0.35, z * 0.35, 35));
      } else {
       const ra = Math.abs(a - rc - drift * Math.sign(o)) / rw;
       const rut = Math.exp(-ra * ra) * traffic * (1 - heap);
       /* raised slush shoulders just outside the groove, kept in the same mask */
       const sh = Math.exp(-(((Math.abs(a - rc - drift * Math.sign(o)) - rw * 1.7) / (rw * 0.7)) ** 2)) * traffic * (1 - heap);
       const trod = Math.exp(-((o / 0.55) ** 2)) * (0.6 + 0.4 * n3(p.s * 0.1, 9, 1));
       d *= 1 - 0.35 * trod;
       dy = -(0.03 + 0.03 * n3(p.s * 0.2, 27, 3) ** 2) * rut * 1.0 + 0.025 * sh - 0.012 * trod;
       d = Math.max(d, 0.02 * (1 - rut));
       const slush = [0.5 + 0.06 * n3(x * 2, z * 2, 41), 0.47, 0.44];
       col = mixc(mixc(tc, slush, rut * 0.75), [0.72, 0.75, 0.8], Math.max(trod * 0.45, sh * 0.5));
       /* thin puddles along the wheel ruts (patchy along s), and melt water at the foot of the wall heap (the gutter line) or down a centre gutter */
       const pud = sstep(-0.25, 0.35, n3(p.s * 0.22, o > 0 ? 37 : 39, sp.seed));
       const gut = sp.gutter === 'center' ? Math.exp(-((o / 0.35) ** 2)) : Math.exp(-(((a - (hw - 1.4)) / 0.3) ** 2));
       wet = Math.max(rut * (0.35 + 0.65 * pud), gut * (1 - heap) * sstep(-0.3, 0.3, n3(p.s * 0.15, 43, sp.seed)));
      }
      void base;
     } else {
      /* ploughed and salted: dark wet asphalt in the wheel tracks of both lanes, a thin grey salt film between them with bare patches, lane lines dried clear, a brown-grey windrow at the gutter (numbers: streetKit.json road) */
      const K = KIT.road;
      const JP = K.junctionPat;
      /* nearest junction (index jni, distance jd in its radii) and how far inside ANOTHER street's carriageway this vertex lies (ins 0..1): the crossing street's ribbon runs over this one, so its lane / kerb / windrow pattern (made for its own edges) would cut stripes across this carriageway; in there both ribbons read one world-space junction field instead */
      let jni = 0;
      let jd = 9;
      J.forEach((j, ji) => {
       const dj = Math.hypot(x - j.x, z - j.z) / j.R;
       if (dj < jd) {
        jd = dj;
        jni = ji;
       }
      });
      let ins = 0;
      if (jd < JP.reach) {
       for (let q = 0; q < specs.length; q++) {
        if (q === si) continue;
        const dq = nearestOn(specs[q].pts, x, z).d;
        ins = Math.max(ins, sstep(specs[q].width / 2 + JP.feather, specs[q].width / 2 - JP.feather, dq));
       }
      }
      const lane = hw / 2;
      let wheel = 0;
      for (const t of [lane - K.wheelOff, lane + K.wheelOff]) wheel = Math.max(wheel, Math.exp(-(((a - t) / K.wheelW) ** 2)));
      wheel *= traffic * (1 - ins);
      const wind = sstep(hw - 1.2, hw - 0.3, a) * (1 - ins);
      /* road-aligned noise (s along the lane, o across): slush streaks stretched ~10x along the road with soft edges, thin and low coverage, so the carriageway reads as dark wet asphalt with continuous tracks */
      const streak = sstep(K.streakLo, K.streakHi, 0.5 + 0.5 * n3(p.s * K.streakAlong, o * K.streakAcross, 47));
      const fine = 0.7 + 0.3 * n3(p.s * 0.35, o * 2.2, 71);
      const cover = streak * fine * K.cover * (1 - wheel) * (1 - wind);
      const lineBand = (Math.exp(-((o / 0.25) ** 2)) * K.centreSalt + (sp.cls === 'main' ? Math.exp(-(((a - (hw - 0.55)) / 0.2) ** 2)) * K.edgeLine : 0)) * (1 - ins);
      bare = Math.min(1, (1 - cover) + lineBand * cover) * (1 - wind);
      /* junction field (world space, shared by every ribbon crossing here): two sets of streaks stretched along and across the main arm (wheel tracks of both streets), grey slush patches with soft edges between them, mostly a thin film, little bare asphalt */
      let jCol = null;
      let jSl = 0;
      let jRdg = 0;
      if (ins > 0.001) {
       const jj = J[jni];
       const dx = x - jj.x;
       const dz = z - jj.z;
       const ax = JA[jni][0];
       const az = JA[jni][1];
       const u = dx * ax + dz * az;
       const v = -dx * az + dz * ax;
       const TP = JP.turn;
       const td = turnD(jni, x, z);
       const brk = 0.5 + 0.5 * n3(u * TP.brokenScale, v * TP.brokenScale, 143);
       const jt = Math.exp(-(((td - TP.off) / TP.w) ** 2)) * (1 - TP.broken + TP.broken * sstep(TP.lo, TP.hi, brk));
       const rdg = Math.exp(-((td / TP.ridgeW) ** 2)) * sstep(TP.lo, TP.hi, 0.5 + 0.5 * n3(u * TP.brokenScale * 1.7, v * TP.brokenScale * 1.7, 149));
       jRdg = rdg;
       const nA = 0;
       const nB = 0;
       void nA;
       void nB;
       jSl = sstep(JP.patchLo, JP.patchHi, 0.6 * (0.5 + 0.5 * n3(x * JP.patchScale, z * JP.patchScale, 145)) + 0.4 * (0.5 + 0.5 * n3(x * JP.patchScale * 3, z * JP.patchScale * 3, 147)));
       jCol = mixc(mixc(mixc(JP.base, JP.slush, jSl * JP.slushMix), JP.ridge, JP.turn.ridgeMix * jRdg), K.track.colour, JP.trackMix * jt * (1 - jSl * JP.trackCut));
       jCol = jCol.map(c => c * (1 + JP.grain * n3(x * JP.grainScale, z * JP.grainScale, 151)));
       bare = bare * (1 - ins) + JP.bare * (1 - jSl) * ins;
      }
      const film = K.film * (0.4 + 0.6 * snow);
      /* lumpy windrow along the kerb, and a low grey slush ridge between the lanes in patches (lumps in streetKit.json road) */
      const LP = K.lumps;
      const lump = wind * LP.lump * snow * (0.5 + 0.5 * n3(x * LP.lumpScale, z * LP.lumpScale, 81));
      const ctrS = Math.exp(-((o / LP.width) ** 2)) * sstep(0.5 - LP.odds, 0.5 - LP.odds + K.roadSnow.ridgeFeather, 0.5 + 0.5 * n3(p.s * 0.09, 83, sp.seed)) * (1 - wind) * traffic * (1 - ins);
      d = film * (1 - bare) + d * 0.7 * wind + lump + ctrS * LP.centre * snow + ins * (JP.slushH * jSl * snow + JP.lift * (1 - bare) + JP.turn.ridgeH * jRdg * snow);
      bare *= 1 - ctrS * LP.bareCut;
      col = mixc(K.slush.map(c => c * 0.8), mixc(K.slush, K.salt, K.saltMix), cover);
      col = mixc(col, K.windrow.map(c => c * (0.85 + 0.3 * n3(x * 1.7, z * 1.7, 63))), wind * (0.55 + 0.35 * (n3(p.s * 0.1, 65, sp.seed) * 0.5 + 0.5)));
      /* wet: a world-space field, not a per-street constant: a damp film everywhere (rough), glossy only in broken wheel tracks, shallow puddles in low spots and gutters (noise with soft edges), blended out toward junction centres so the streets' wet does not stack into one sheet (numbers: streetKit.json road.wetField) */
      const WF = K.wetField;
      const nf = (sc, off) => 0.5 + 0.5 * n3(x * sc, z * sc, off);
      const jf = sstep(WF.junction[0], WF.junction[1], jd);
      const gutter = Math.exp(-(((a - (hw - WF.gutterAt)) / WF.gutterW) ** 2));
      const trk = wheel * sstep(WF.trackLo, WF.trackHi, nf(WF.trackScale, 93)) * jf;
      const pud = sstep(WF.puddleLo - WF.gutterBias * gutter, WF.puddleHi - WF.gutterBias * gutter, 0.6 * nf(WF.puddleScale, 91) + 0.4 * nf(WF.puddleScale * 3, 95));
      const damp = WF.damp * (0.7 + 0.6 * nf(WF.dampScale, 97));
      wet = (1 - wind) * Math.max(damp, WF.track * trk, WF.puddle * pud * (WF.puddleJ + (1 - WF.puddleJ) * jf));
      wet = Math.max(wet, ctrS * LP.wet);
      col = mixc(col, K.slush.map(c => c * LP.dark), ctrS * LP.mix);
      /* dirty brown streaks in the slush, grey elsewhere */
      col = mixc(col, LP.streak, LP.streakMix * Math.max(wind, ctrS) * sstep(0.1, 0.6, 0.5 + 0.5 * n3(p.s * 0.35, o * LP.streakScale * 3, 89)));
      /* winter-road pattern in world space, following the lane (s along, o across; numbers: streetKit.json road.track / slushPat / saltPat): dark wet wheel tracks, lighter grey slush between and beside them, brown-grey slush ridges at the lane edges, salt stains drying in patches away from the tracks, slush in the gutter, dirty snow piled at the corners of crossings */
      const TP = K.track;
      const SL = K.slushPat;
      const SA = K.saltPat;
      const lane2 = (sc, ac, off) => 0.5 + 0.5 * n3(p.s * sc, o * ac, sp.seed + off);
      const trkM = Math.min(1, wheel) * (1 - wind);
      col = mixc(col, TP.colour, TP.mix * trkM * (TP.floor + (1 - TP.floor) * lane2(TP.along, TP.across, 101)));
      const btw = (1 - trkM) * (1 - wind) * (1 - ins) * sstep(SL.lo, SL.hi, lane2(SL.along, SL.across, 103));
      col = mixc(col, SL.light, SL.mix * btw);
      const ridge = Math.max(Math.exp(-((o / SL.ridgeW) ** 2)), Math.exp(-(((a - (hw - SL.ridgeAt)) / SL.ridgeW) ** 2)));
      col = mixc(col, SL.ridge, SL.ridgeMix * ridge * (1 - wind) * (1 - ins) * sstep(0.2, 0.6, lane2(SL.along * 2, SL.across, 105)));
      const salt = sstep(SA.lo, SA.hi, 0.6 * lane2(SA.along, SA.across, 107) + 0.4 * (0.5 + 0.5 * n3(x * SA.fine, z * SA.fine, 109))) * (1 - SA.track * trkM) * (1 - wind) * (1 - ins);
      const RS = K.roadSnow;
      col = mixc(col, SA.colour.map((c, i) => c + (RS.saltCol[i] - c) * RS.saltDirty), SA.mix * salt);
      wet *= 1 - SA.dry * salt;
      col = mixc(col, SL.gutter, SL.gutterMix * gutter * (1 - wind * 0.5) * (1 - ins));
      const pile = sstep(hw - SL.pileW, hw - 0.5, a) * (1 - sstep(SL.pileR0, SL.pileR1, jd)) * (0.5 + 0.5 * n3(x * 1.1, z * 1.1, 111)) * (1 - ins);
      col = mixc(col, SL.pile, SL.pileMix * pile);
      d += SL.pileH * snow * pile;
      /* packed snow strip at the kerb (broken, soft), grit through every snow patch, a thin grey-brown slush transition and a low rim where the cover thins out, isolated thin specks faded to bare asphalt */
      const packN = sstep(0.35, 0.7, 0.5 + 0.5 * n3(p.s * RS.packScale, o * 0.9, sp.seed + 121));
      const pack = sstep(hw - RS.packW - 0.3, hw - RS.packW + 0.1, a) * (1 - sstep(hw - 0.12, hw - 0.02, a)) * packN * snow * (1 - ins);
      col = mixc(col, RS.packCol, RS.packMix * pack);
      d += RS.packH * snow * pack;
      if (jCol) {
       col = mixc(col, jCol, ins);
       wet = wet * (1 - ins) + JP.wet * (1 - jSl) * ins;
      }
      const cov = Math.min(1, Math.max(0, 1 - bare, ctrS, wind, pile, pack));
      covF = cov;
      const grit = sstep(0.1, 0.7, 0.5 + 0.5 * n3(x * RS.gritScale, z * RS.gritScale, 131)) * (0.5 + 0.5 * n3(x * 0.7, z * 0.7, 133));
      const edgeT = sstep(0, RS.edgeW, cov) * (1 - sstep(RS.edgeW, RS.edgeW * 2.2, cov));
      col = mixc(col, RS.gritCol, RS.gritMix * grit * Math.min(1, cov * 1.6));
      col = mixc(col, RS.edgeCol, RS.edgeMix * edgeT * (1 - ins));
      d += RS.edgeLip * edgeT * snow * (1 - ins);
      d *= Math.max(sstep(0, RS.thin, cov), wind, pack);
      if (jd > 2.5 && a < hw - 1.6) {
       /* stats for tools/graph/street-kit-check: road colour in the wheel tracks against between them, mid-block */
       const LN = (stats.lane ??= { t: 0, nt: 0, b: 0, nb: 0 });
       const lum = (col[0] + col[1] + col[2]) / 3;
       if (trkM > 0.8) {
        LN.t += lum;
        LN.nt++;
       } else if (trkM < 0.05) {
        LN.b += lum;
        LN.nb++;
       }
      }
     }
     /* micro relief (2-4 cm lumps), boot prints along the trodden band, and dirty slush against the frontage */
     const edge = sstep(hw - 1.4, hw - 0.1, a);
     const mic = 0.016 * n3(x * 2.6, z * 2.6, 51) + 0.01 * n3(x * 6.5, z * 6.5, 53) + 0.006 * n3(x * 13, z * 13, 55);
     const stride = Math.max(0, Math.sin(p.s * 4.2 + (o > 0 ? 3.14 : 0) + 6 * n3(p.s * 0.1, 55, 1)));
     const print = 0;
     void stride;
     /* real boot prints, cleared paths and kicked clumps, plus wet slush patches that sit lower and darker */
     const dd = dentAt(x, z);
     const sl = sp.era === 'old' ? sstep(0.3, 0.65, n3(x * 0.17, z * 0.17, 71) * 0.7 + 0.3 * n3(x * 0.5, z * 0.5, 73)) * (1 - edge) : 0;
     col = mixc(col, [0.54, 0.53, 0.52], 0.55 * sl);
     d *= 1 - 0.3 * sl;
     col = mixc(col, [0.6, 0.62, 0.66], Math.min(0.5, Math.max(0, dd) * 12));
     const dirty = edge * sstep(0.1, 0.5, n3(p.s * 0.12, 59, sp.seed + o * 0.3));
     col = mixc(col, [0.5, 0.45, 0.4], 0.45 * dirty);
     col = mixc(col, [0.8, 0.84, 0.92], 0.18 * sstep(-0.2, 0.6, n3(x * 0.5, z * 0.5, 61)) * (1 - dirty));
     dy += mic * Math.min(1, d * 14 + 0.3) - print - dd;
     d += 0.01 * dirty;
     /* wet: slush patches count half; deep snow and the wall heaps stay matte. Wet slush is darker (water fills the grain) */
     wet = Math.max(wet, 0.5 * sl) * (1 - edge * 0.8) * sstep(0.1, 0.03, d + Math.min(0, dy));
     if (sp.era !== 'old') {
      /* stats for tools/graph/street-kit-check: carriageway vertices and how many are strongly glossy, hard wet steps along a row, per-junction share */
      const W = (stats.wet ??= { n: 0, sum: 0, strong: 0, pairs: 0, jumps: 0, junc: J.map(() => [0, 0]) });
      const hi = wet >= KIT.road.wetField.strong;
      W.n++;
      W.sum += wet;
      if (hi) W.strong++;
      if (k) {
       W.pairs++;
       if (Math.abs(wet - (W.last ?? 0)) > KIT.road.wetField.jump) W.jumps++;
      }
      W.last = wet;
      J.forEach((j, ji) => {
       if (Math.hypot(x - j.x, z - j.z) < j.R * 0.8) {
        W.junc[ji][0]++;
        if (hi) W.junc[ji][1]++;
       }
      });
     }
     col = col.map(c => c * (1 - 0.45 * wet));
     if (sp.era !== 'old') {
      const lp = poolAt(x, z);
      col = col.map((c, i) => c * lp[i]);
     }
     const sy = gy(x, z, dyAt(sp, o));
     /* the groove may dip below the snow base, never below the stones; bare asphalt sinks the cover well under it (no z-fight) */
     const y = sy - 0.035 + (Math.max(d + dy, 0.0) + 0.035) * sstep(0, 0.03, d + 0.02) - 0.03 * bare;
     const [u, v] = WORLD(x, z);
     row.push(sn.v(x, y, z, u, v, col, [wet, covF]));
    }
    return row;
   });
   sn.grid(rows);
   /* modern sidewalks: shovelled middle (stones show), a slush ridge at the kerb, a snow heap against the frontage */
   if (sp.era !== 'old' && sp.kerb && sp.sidewalk) {
    const K = KIT.road.walk;
    const WS = frame(resample(sp.pts, 0.6));
    const sw = sp.sidewalk;
    const nw = Math.ceil(sw / 0.25);
    const kh = kerbH(sp);
    for (const side of [1, -1]) {
     const wrows = WS.map(p => {
      const row = [];
      const wob = 1 + 0.06 * n3(p.s * 0.5, side, 7);
      for (let k = 0; k <= nw; k++) {
       const u = k / nw;
       const o = hw + 0.18 + u * sw;
       const x = p.x - p.tz * o * side;
       const z = p.z + p.tx * o * side;
       const t = u * sw;
       const kr = Math.exp(-((t / 0.4) ** 2)) * (0.5 + 0.5 * n3(p.s * 0.15, side + 71, sp.seed));
       const wl = Math.exp(-(((sw - t) / K.heapWall) ** 2)) * (0.5 + 0.5 * n3(p.s * 0.1, side + 73, sp.seed));
       /* trampled footpath: a soft grey band that wanders across the pavement and comes and goes along it, clean white against the wall and the kerb, plus a thin boot-print path (numbers: streetKit.json road.walk); the cover never thins below the pavers, so no dark flecks */
       const clean = Math.max(kr, wl);
       const tc0 = sw * (K.band.at + K.band.wander * n3(p.s * K.band.scale, side + 75, sp.seed));
       const gate = K.band.gateLo + (1 - K.band.gateLo) * sstep(-0.3, 0.4, n3(p.s * K.band.gateScale, side + 77, sp.seed));
       const band = Math.exp(-(((t - tc0) / K.band.w) ** 2)) * gate * (1 - clean * K.band.cleanCut);
       const tp = sw * (K.path.at + K.path.wander * n3(p.s * K.path.scale, side + 79, sp.seed));
       const pth = Math.exp(-(((t - tp) / K.path.w) ** 2)) * sstep(K.path.lo, K.path.hi, 0.5 + 0.5 * n3(p.s * K.path.gateScale, side + 81, sp.seed)) * (1 - clean * K.band.cleanCut);
       const mot = 1 + K.mottle * n3(x * K.mottleScale, z * K.mottleScale, 151);
       const d = Math.max(K.min, snow * (K.base + K.heapH * kr * K.heapKerb / 0.35 + K.heapH * 1.5 * wl - K.band.dip * band - K.path.dip * pth));
       let c = mixc(tCol(x, z, Ht(x, z)), K.clean, K.cleanMix);
       c = mixc(c, K.slush, K.kerbSlush * kr);
       c = mixc(c, K.trod, K.band.mix * band);
       c = mixc(c, K.path.col, K.path.mix * pth);
       c = mixc(c, KIT.road.windrow, 0.12 * wl);
       c = c.map(v => v * mot);
       const lp = poolAt(x, z);
       c = c.map((v, i) => v * lp[i]);
       const sy = Ht(x, z) + Y0 + dyAt(sp, hw) * (1 - flat(x, z)) + kh * wob;
       const y = sy - 0.04 + (d + 0.04) * sstep(0, 0.012, d + 0.006);
       row.push(sn.v(x, y, z, ...WORLD(x, z), c, [Math.min(1, K.kerbWet * kr + K.bandWet * band), 1]));
      }
      return row;
     });
     sn.grid(wrows, WS.map(p => blocked[Math.min(S.length - 1, Math.round(p.s / 1.5))]));
    }
   }
  });
  /* banks along the carriageway edges; modern: ploughed grey and higher */
  if (snow > 0.15 && sp.cls !== 'plaza') {
   const E = resample(sp.pts, sp.era === 'old' ? 0.8 : KIT.road.windrowPat.spacing);
   const F = frame(E);
   for (const side of [1, -1]) {
    let run = [];
    const flush = () => {
     if (run.length >= 3) {
      const foot = lineFoot(run.map(p => [p[0], p[1]]), () => (sp.era === 'old' ? 0.32 : 0.4), 3);
      const g = bank(foot, { n3, h: snow * (sp.era === 'old' ? 0.28 : 0.5), w: sp.era === 'old' ? 0.5 : 0.7, wind: P.wind ?? 0.6, lee: 0.35, y0: 0, o: sp.seed % 50, ...(sp.era === 'old' ? {} : { U: KIT.road.windrowPat.U, fq: KIT.road.windrowPat.fq }) });
      const nf = foot.length;
      const Pa = g.attributes.position;
      const U = new Float32Array(Pa.count * 2);
      const C = new Float32Array(Pa.count * 3);
      const KB = KIT.road.bank;
      for (let i = 0; i < Pa.count; i++) {
       const x = Pa.getX(i);
       const z = Pa.getZ(i);
       const hy = Pa.getY(i);
       let yy = hy;
       let bc = SNOW;
       if (sp.era !== 'old') {
        /* ploughed windrow (streetKit.json road.windrowPat): chunks and an irregular top, not a smooth extrusion; dirty grey-brown on the road side, cleaner white toward the sidewalk */
        const WP = KIT.road.windrowPat;
        const crest = sstep(0.04, 0.3, hy);
        const ch = 0.5 + 0.5 * n3(x * WP.chunkScale, z * WP.chunkScale, 121);
        const ch2 = n3(x * WP.topScale, z * WP.topScale, 123);
        yy = hy * (1 - WP.chunk + WP.chunk * 2 * ch + WP.top * ch2) * (0.7 + 0.3 * crest + 0.0) + WP.step * crest * (ch > WP.stepAt ? 1 : 0);
        yy = Math.max(yy, 0);
        let k0 = 0;
        let dm = 1e9;
        for (let q = 0; q < run.length; q++) {
         const dq = (x - run[q][0]) ** 2 + (z - run[q][1]) ** 2;
         if (dq < dm) {
          dm = dq;
          k0 = q;
         }
        }
        const off = (x - run[k0][0]) * run[k0][2] + (z - run[k0][1]) * run[k0][3];
        const roadSide = sstep(WP.sideW, -WP.sideW, off);
        const dirt = Math.min(1, roadSide * (WP.roadMix * (0.6 + 0.8 * (0.5 + 0.5 * n3(x * WP.dirtScale, z * WP.dirtScale, 125)))) + WP.footMix * (1 - crest));
        bc = mixc(KB.dirty.map(q => q * (1 - KB.noise + KB.noise * 2 * (n3(x * 1.3, z * 1.3, 75) * 0.5 + 0.5))), KB.clean, sstep(0.05, KB.rise, hy) * 0.6);
        bc = mixc(mixc(bc, WP.far, (1 - roadSide) * WP.farMix * crest), WP.road, dirt);
        const W = (stats.bank ??= { top: [], lumTop: 0, nTop: 0, lumRoad: 0, nRoad: 0 });
        const lum = (bc[0] + bc[1] + bc[2]) / 3;
        if (i < nf) {
         W.top.push(yy);
         W.lumTop += lum;
         W.nTop++;
        } else if (off < -WP.sideW) {
         W.lumRoad += lum;
         W.nRoad++;
        }
       }
       Pa.setY(i, yy + Ht(x, z) + Y0 + 0.03);
       U.set(WORLD(x, z), i * 2);
       C.set(bc, i * 3);
      }
      if (sp.era !== 'old') g.computeVertexNormals();
      g.setAttribute('uv', new THREE.BufferAttribute(U, 2));
      g.setAttribute('color', new THREE.BufferAttribute(C, 3));
      (A.__banks ??= []).push(g);
     }
     run = [];
    };
    F.forEach((p, i) => {
     const o = hw + (sp.era === 'old' ? 0.35 : 0.25);
     const x = p.x - p.tz * o * side;
     const z = p.z + p.tx * o * side;
     /* the bank is broken at a bus stop (the shelter stands on the left sidewalk, passengers step over the kerb) */
     if (side === 1 && stops.some(b => b.spec === si && Math.hypot(b.x - x, b.z - z) < KIT.busShelter.bankGap)) flush();
     else if (insideOther(specs, si, x, z, 0.0) || insideOther(specs, si, x - p.tz * side * 0.5, z + p.tx * side * 0.5, 0.0) || flat(x, z) > 0.05) flush();
     else run.push([x, z, -p.tz * side, p.tx * side]);
    });
    flush();
   }
  }
  /* modern: markings and slush strips */
  if (sp.markings) {
   const W = acc('mark');
   const at = s => {
    let i = 1;
    while (i < S.length - 1 && S[i].s < s) i++;
    const a = S[i - 1];
    const b = S[i];
    const t = (s - a.s) / (b.s - a.s || 1);
    return { x: lerp(a.x, b.x, t), z: lerp(a.z, b.z, t), tx: lerp(a.tx, b.tx, t), tz: lerp(a.tz, b.tz, t) };
   };
   /* one painted line piece from s0 to s1 at offset o, cut into runs where the carriageway is free (not under another street, not in a junction); step MK.step m so the line stays straight and continuous */
   const piece = (o, w, s0, s1) => {
    const MK = KIT.road.marks;
    const n = Math.max(1, Math.ceil((s1 - s0) / MK.step));
    let rows = [];
    const flush = () => {
     if (rows.length > 1) W.grid(rows);
     rows = [];
    };
    for (let k = 0; k <= n; k++) {
     const p = at(lerp(s0, s1, k / n));
     if (insideOther(specs, si, p.x - p.tz * o, p.z + p.tx * o, 0.0) || flat(p.x - p.tz * o, p.z + p.tx * o) > 0.05) {
      flush();
      continue;
     }
     rows.push([-w / 2, w / 2].map(d => {
      const x = p.x - p.tz * (o + d);
      const z = p.z + p.tx * (o + d);
      const f = MK.fade * (1 - MK.var * (0.5 + 0.5 * n3(x * MK.scale, z * MK.scale, 131)));
      const sn = sstep(MK.snowLo, MK.snowHi, 0.5 + 0.5 * n3(x * MK.snowScale, z * MK.snowScale, 133));
      return W.v(x, gy(x, z, dyAt(sp, o + d) + MK.lift), z, 0.5, 0.5, mixc(mixc([f, f, f * 0.97], MK.dirt, MK.dirtMix * (1 - f)), [0.8, 0.83, 0.88], MK.snowMix * sn));
     }));
    }
    flush();
   };
   /* centre line: dashes MK.dash m long every MK.dash + MK.gap m, starting at a fixed phase, no random gaps (wear is colour, not holes) */
   const MKc = KIT.road.marks;
   for (let s = MKc.phase; s < L; s += MKc.dash + MKc.gap) piece(0, MKc.width, s, Math.min(L, s + MKc.dash));
   /* main streets: a continuous edge line each side, worn through only where a slow noise drops below MK.edgeGap */
   if (sp.cls === 'main') {
    for (const side of [1, -1]) {
     let s = 0;
     while (s < L) {
      const e = Math.min(L, s + MKc.edgeRun);
      if (n3(s * 0.05, side, sp.seed + 3) > MKc.edgeGap) piece(side * (hw - MKc.edgeOff), MKc.width, s, e);
      s = e;
     }
    }
   }
  }
  /* (the old 'slush' strip mesh is gone: it poked through the snow cover as black blotches along the kerb; the slush is now vertex colour in the cover) */
  /* trodden path for footprints: old streets, along the horse path */
  if (sp.era === 'old' && snow > 0.2 && sp.cls !== 'plaza') walks.push(S.map(p => [p.x - p.tz * 0.35, p.z + p.tx * 0.35, 0]));
  /* footprints: a trodden track along the street (in patches, wandering across the middle) and a few tracks crossing it; own hash streams, no rng drawn */
  if (sp.era === 'old' && snow > 0.2 && sp.cls !== 'plaza') {
   const along = S.map(p => [p.x - p.tz * (0.3 + 0.18 * n3(p.s * 0.04, 81, sp.seed)), p.z + p.tx * (0.3 + 0.18 * n3(p.s * 0.04, 81, sp.seed))]);
   let seg = [];
   const flushSeg = () => {
    if (seg.length > 1) trail(seg, 0.72, 0.03 * Math.min(1, snow + 0.3), sp.seed + 5);
    seg = [];
   };
   S.forEach((p, i) => (n3(p.s * 0.035, 83, sp.seed) > -0.25 && !blocked[i] ? seg.push(along[i]) : flushSeg()));
   flushSeg();
   for (let s0 = 6 + 14 * hsh(sp.seed, 1, 90); s0 < L - 3; s0 += 22 + 22 * hsh(s0, sp.seed, 91)) {
    const i = Math.min(S.length - 1, Math.round(s0 / 1.5));
    const p = S[i];
    if (blocked[i]) continue;
    const sk = (hsh(s0, 2, sp.seed) - 0.5) * 0.9;
    const cr = [];
    for (let k = 0; k <= 8; k++) {
     const o = lerp(-hw - 0.5, hw + 0.5, k / 8);
     cr.push([p.x - p.tz * o + p.tx * sk * o, p.z + p.tx * o + p.tz * sk * o]);
    }
    trail(cr, 0.68, 0.03 * Math.min(1, snow + 0.3), sp.seed + 9);
   }
  }
  void R;
 });

 /* junction patches */
 for (const j of J) {
  const ring = junctionPoly(j);
  const big = j.arms.reduce((m, a) => (a.hw > m.hw ? a : m), j.arms[0]);
  const sp = specs[big.spec];
  const ax = Math.cos(big.a);
  const az = Math.sin(big.a);
  const key = sp.surface;
  const a = acc(key);
  const rows = [[0, 0, 0], [0.4, 0.4, 0.4], [0.75, 0.75, 0.75], [1, 1, 1]].map(([f], r) =>
   (r === 0 ? [ring[0]] : ring).map(c => {
    const x = lerp(j.x, c[0], f);
    const z = lerp(j.z, c[1], f);
    const dx = x - j.x;
    const dz = z - j.z;
    return a.v(x, Ht(x, z) + Y0 + 0.012, z, dx * ax + dz * az, -dx * az + dz * ax, [0.95, 0.95, 0.95], [1, 1]);
   })
  );
  const I = [];
  for (let i = 0; i < ring.length; i++) {
   const i2 = (i + 1) % ring.length;
   I.push(rows[0][0], rows[1][i], rows[1][i2]);
   for (let r = 1; r < 3; r++) I.push(rows[r][i], rows[r + 1][i], rows[r][i2], rows[r][i2], rows[r + 1][i], rows[r + 1][i2]);
  }
  /* wind the patch upward */
  let s = 0;
  for (let i = 0; i < I.length; i += 3) {
   const [p, q, w] = [I[i] * 3, I[i + 1] * 3, I[i + 2] * 3];
   s += (a.P[q + 2] - a.P[p + 2]) * (a.P[w] - a.P[p]) - (a.P[q] - a.P[p]) * (a.P[w + 2] - a.P[p + 2]);
  }
  if (s < 0) for (let i = 0; i < I.length; i += 3) [I[i + 1], I[i + 2]] = [I[i + 2], I[i + 1]];
  a.I.push(...I);
  /* zebra crossings at the mouths of modern arms */
  if (sp.markings) {
   const W = acc('mark');
   for (const arm of j.arms) {
    const asp = specs[arm.spec];
    if (!asp.markings || arm.hw < 2.2) continue;
    const dx = Math.cos(arm.a);
    const dz = Math.sin(arm.a);
    const D = j.R * 0.62 + 3.2;
    for (let o = -arm.hw + 0.9; o <= arm.hw - 0.9; o += 1) {
     if (n3(o * 3, arm.a, 1) > 0.7) continue;
     const cx = j.x + dx * D - dz * o;
     const cz = j.z + dz * D + dx * o;
     const ZB = KIT.road.zebra;
     const rows = [];
     for (let li = 0; li <= ZB.nl; li++) {
      const l = -1.5 + (3 * li) / ZB.nl;
      const row = [];
      for (let wi = 0; wi <= ZB.nw; wi++) {
       const w = -0.25 + (0.5 * wi) / ZB.nw;
       const x = cx + dx * l - dz * w;
       const z = cz + dz * l + dx * w;
       const nz = 0.5 + 0.5 * n3(x * ZB.scale, z * ZB.scale, 161);
       const fine = 0.5 + 0.5 * n3(x * ZB.scale * 4, z * ZB.scale * 4, 163);
       const end = sstep(ZB.endFrom, 1.5, Math.abs(l)) * sstep(ZB.endLo, ZB.endHi, nz);
       const worn = sstep(ZB.wearLo, ZB.wearHi, 0.5 + 0.5 * n3(x * ZB.wearScale, z * ZB.wearScale, 165));
       const edge = sstep(0.1, 0.25, Math.abs(w));
       const film = Math.min(1, ZB.film * (0.4 + 0.6 * fine) + end * ZB.endCover + worn * ZB.wear + edge * ZB.edgeWear * nz);
       const c = mixc(ZB.paint, mixc(KIT.road.junctionPat.slush, ZB.slush, nz), Math.min(1, film));
       row.push(W.v(x, Ht(x, z) + Y0 + KIT.road.junctionPat.markY, z, 0.5, 0.5, c));
      }
      rows.push(row);
     }
     W.grid(rows);
    }
    /* stop line across the incoming (driver's right) half of the arm, just behind the zebra */
    {
     const D2 = j.R * 0.62 + 3.2 + KIT.signals.stopBack;
     const hwS = KIT.signals.stopWidth / 2;
     const q = [[-hwS, -arm.hw + 0.15], [hwS, -arm.hw + 0.15], [-hwS, -0.15], [hwS, -0.15]].map(([l, w]) => {
      const x = j.x + dx * (D2 + l) - dz * w;
      const z = j.z + dz * (D2 + l) + dx * w;
      return W.v(x, Ht(x, z) + Y0 + KIT.road.junctionPat.markY, z, 0.5, 0.5, mixc(KIT.road.zebra.paint, KIT.road.zebra.slush, KIT.road.zebra.film * (0.5 + 0.5 * n3(x * KIT.road.zebra.scale, z * KIT.road.zebra.scale, 167))));
     });
     W.grid([[q[0], q[1]], [q[2], q[3]]]);
    }
   }
  }
 }

 /* demo houses: continuous terraced rows right at the sidewalk edge, real buildings (specFromLot + buildingMesh); the facade of each lot feeds the wall anchors.
  * Own rng stream per street, so the furniture rng sequence is untouched. */
 const walls = [];
 const buildings = [];
 const spills = [];
 if (P.houses) {
  const TS = {
   plasterTown: { f: [2, 4], pitch: 48, gs: 0.25, hip: 0.1, over: 0.3 },
   halfTimber: { f: [2, 3], pitch: 52, gs: 0.45, hip: 0.05, over: 0.45 }
  };
  const placed = [];
  const house = (id, q, wl, minF = 0, si = -1) => {
   placed.push({ si, x: q.cx, z: q.cz });
   const style = q.tk < 0.3 ? 'halfTimber' : 'plasterTown';
   const st = TS[style];
   const nf = Math.max(minF + 2, st.f[0] + Math.floor(q.tf * (st.f[1] - st.f[0] + 1 - 1e-6)));
   const tx = q.B.x - q.A.x;
   const tz = q.B.z - q.A.z;
   const l = Math.hypot(tx, tz) || 1;
   const gs = q.tg < st.gs;
   const lot = {
    id,
    seed: q.ts,
    style,
    footprint: q.ring,
    base: Math.min(...q.ring.map(r => Ht(r[0], r[1])), Ht(q.cx, q.cz)),
    floors: Array(nf).fill(0),
    roof: { type: q.th < st.hip ? 'hip' : 'gable', pitch: st.pitch * (0.95 + q.tp * 0.1), overhang: st.over, ridgeDir: gs ? [-tz / l, tx / l] : [tx / l, tz / l] },
    walls: wl
   };
   const spec = specFromLot(lot, { sample: Ht });
   if (!spec) return;
   spec.lit = !!P.light;
   /* rendered snow surface (local y above spec.base) for the wall-foot drift: the street's snow carpet sits Y0 over the terrain */
   spec.snowAt = (x, z) => Ht(x, z) + Y0 - spec.base;
   const G = buildingMesh(spec, snow);
   if (G?.g && Object.keys(G.g).length) buildings.push({ G, base: spec.base });
   if (G?.spills?.length) spills.push(...G.spills);
   walls.push([q.ring[0][0], q.ring[0][1], q.ring[1][0], q.ring[1][1]]);
   if (snow > 0.05 && q.ring.length === 4) drifts.push(q.ring);
   /* a door track from the facade to the street's trodden band; some doors have a cleared stoop path (snow shovelled to the stones) */
   if (snow > 0.2 && !String(id).includes('_end')) {
    const [r0, r1, , r3] = q.ring;
    const dl = Math.hypot(r0[0] - r3[0], r0[1] - r3[1]) || 1;
    const nx = (r0[0] - r3[0]) / dl;
    const nz = (r0[1] - r3[1]) / dl;
    const tt = 0.25 + 0.5 * hsh(q.cx, q.cz, 95);
    const fx = r0[0] + (r1[0] - r0[0]) * tt + nx * 0.1;
    const fz = r0[1] + (r1[1] - r0[1]) * tt + nz * 0.1;
    const o0f = Math.hypot(r0[0] - q.A.x, r0[1] - q.A.z);
    const tl = Math.max(0.5, o0f - 0.4);
    if (hsh(q.cx, q.cz, 96) < 0.7) {
     const pl = [[fx, fz], [fx + nx * tl * 0.5 + 0.15 * Math.sin(q.cx), fz + nz * tl * 0.5], [fx + nx * tl, fz + nz * tl]];
     trail(pl, 0.7, 0.032, 97);
    }
    if (hsh(q.cx, q.cz, 98) < 0.4) for (let u = 0; u < 2.2; u += 0.3) addDent(fx + nx * u, fz + nz * u, 0.42, 0.14 * (1 - u / 3));
   }
  };
  specs.forEach((sp, si) => {
   if (sp.cls === 'plaza' || sp.cls === 'court') return;
   const S = frame(resample(sp.pts, 1));
   const L = S[S.length - 1].s;
   const T = mul(sp.seed * 11 + 3);
   const at = s => {
    let i = 1;
    while (i < S.length - 1 && S[i].s < s) i++;
    const a = S[i - 1];
    const b = S[i];
    const t = Math.min(1, Math.max(0, (s - a.s) / (b.s - a.s || 1)));
    const tx = lerp(a.tx, b.tx, t);
    const tz = lerp(a.tz, b.tz, t);
    const l = Math.hypot(tx, tz) || 1;
    return { x: lerp(a.x, b.x, t), z: lerp(a.z, b.z, t), tx: tx / l, tz: tz / l };
   };
   const o0 = sp.width / 2 + (sp.kerb ? 0.18 + (sp.sidewalk || 0) : 0) + 0.15;
   for (const side of [1, -1]) {
    const lots = [];
    for (let s = 0; s < L - 4; ) {
     const w = 5 + T() * 4;
     const d = 9 + T() * 3;
     const tk = T();
     const tf = T();
     const tg = T();
     const th = T();
     const tv = T();
     const tp = T();
     const ts = Math.floor(T() * 4294967296);
     if (s + w > L) break;
     const A = at(s);
     const B = at(s + w);
     const pt = (q, o) => [q.x - q.tz * o * side, q.z + q.tx * o * side];
     const ring = [pt(A, o0), pt(B, o0), pt(B, o0 + d), pt(A, o0 + d)];
     const cx = ring.reduce((m, q) => m + q[0], 0) / 4;
     const cz = ring.reduce((m, q) => m + q[1], 0) / 4;
     const bad = [...ring, [cx, cz], [(ring[0][0] + ring[1][0]) / 2, (ring[0][1] + ring[1][1]) / 2], [(ring[2][0] + ring[3][0]) / 2, (ring[2][1] + ring[3][1]) / 2]].some(q => insideOther(specs, si, q[0], q[1], -2.5) || flat(q[0], q[1]) > 0.02) || placed.some(q => q.si !== si && Math.hypot(q.x - cx, q.z - cz) < 6.5);
     s += w;
     lots.push({ ring, cx, cz, w, ok: !bad, tk, tf, tg, th, tv, tp, ts, A, B });
    }
    lots.forEach((q, k) => q.ok && house(`st${si}_${side}_${k}`, q, [{ street: true }, { party: !!lots[k + 1]?.ok }, {}, { party: !!lots[k - 1]?.ok }], 0, si));
   }
   /* closed vista: a terminating facade across each free end of the street (no end opens onto fog) */
   for (const [e, dir] of [[0, -1], [S.length - 1, 1]]) {
    const q = S[e];
    const tx = q.tx * dir;
    const tz = q.tz * dir;
    if (insideOther(specs, si, q.x + tx * 2, q.z + tz * 2, 0.05)) continue;
    const hw = o0 + 0.1;
    const ex = tz;
    const ez = -tx;
    const g0 = 0.4;
    const d = 11;
    const ring = [[q.x + tx * g0 - ex * hw, q.z + tz * g0 - ez * hw], [q.x + tx * g0 + ex * hw, q.z + tz * g0 + ez * hw], [q.x + tx * (g0 + d) + ex * hw, q.z + tz * (g0 + d) + ez * hw], [q.x + tx * (g0 + d) - ex * hw, q.z + tz * (g0 + d) - ez * hw]];
    const cx = q.x + tx * (g0 + d / 2);
    const cz = q.z + tz * (g0 + d / 2);
    if (flat(cx, cz) > 0.02) continue;
    const w = hw * 2;
    house(`st${si}_end${e}`, { ring, cx, cz, ok: true, tk: T(), tf: T(), tg: 0.9, th: 0.5, tv: T(), tp: T(), ts: Math.floor(T() * 4294967296), A: { x: ring[0][0], z: ring[0][1] }, B: { x: ring[1][0], z: ring[1][1] }, w }, [{ street: true }, {}, {}, {}], 1, si);
   }
  });
 }

 /* snow cover (deferred so the boot prints and cleared paths of the houses are known), then the drifts piled against the house fronts */
 const pts = P.points ?? placeFurniture(specs, J, { lamps: P.lamps ?? true, furniture: P.furniture ?? true, lampSpacing: P.lampSpacing ?? 30, density: P.density ?? 1, walls: P.walls ?? walls, anchors: P.anchors ?? [], footprints: P.footprints ?? [], people: P.people !== 0 && P.people !== false, peopleScale: typeof P.people === 'number' ? P.people : 1 }, rng);
 if (specs.some(sp => sp.era !== 'old'))
  for (const o of pts) {
   const q = KIT.road.pool[o.type];
   if (!q) continue;
   const pq = poolOf(o);
   if (pq) pools.push(pq);
  }
 for (const j of snowJobs) j();
 {
  const sn = acc('rsnow');
  const ns = n3;
  for (const ring of drifts) {
   const [a0, a1, , a3] = ring;
   const len = Math.hypot(a1[0] - a0[0], a1[1] - a0[1]);
   const ol = Math.hypot(a0[0] - a3[0], a0[1] - a3[1]) || 1;
   const nx = (a0[0] - a3[0]) / ol;
   const nz = (a0[1] - a3[1]) / ol;
   const na = Math.max(3, Math.ceil(len / 0.25));
   const U = [0, 0.08, 0.2, 0.36, 0.55, 0.78, 1];
   const rows = [];
   for (let i = 0; i <= na; i++) {
    const f = i / na;
    const bx = lerp(a0[0], a1[0], f);
    const bz = lerp(a0[1], a1[1], f);
    const lump = sstep(-0.35, 0.55, ns(bx * 0.9, bz * 0.9, 101)) * (0.7 + 0.3 * ns(bx * 3, bz * 3, 103));
    const big = 0.04 + 0.17 * sstep(-0.5, 0.7, ns(bx * 0.12, bz * 0.12, 105));
    const H = (0.25 + 0.75 * lump) * big * (0.4 + snow * 0.6);
    const W = 0.3 + 0.5 * lump;
    rows.push(
     U.map(u => {
      const x = bx + nx * (u * W - 0.03);
      const z = bz + nz * (u * W - 0.03);
      const t = sstep(0, 1, u);
      const dd = dentAt(x, z);
      const h = Math.max(0, H * (1 - t) ** 1.3 - dd * 0.8);
      const y = Ht(x, z) + Y0 - 0.035 * t + 0.014 + h + 0.006 * ns(x * 7, z * 7, 107);
      const c = tCol(x, z, Ht(x, z));
      return sn.v(x, y, z, ...WORLD(x, z), mixc(c, [0.62, 0.64, 0.68], Math.min(0.5, dd * 8)));
     })
    );
   }
   sn.grid(rows);
  }
 }

 /* furniture */
 /* per-lamp variation from a hash of the position: its own stream, nothing is drawn from the sim rng */
 const LAMPY = new Set(['lantern-post', 'led-pole', 'wall-lantern', 'hanging-lamp', 'plaza-lamp']);
 const lampVar = o => {
  const wall = o.type === 'wall-lantern' || o.type === 'hanging-lamp';
  const lean = wall ? 0 : hsh(o.x, o.z, 1) * 0.026;
  const dir = hsh(o.x, o.z, 2) * 6.283;
  const hk = wall ? 1 : 0.93 + 0.14 * hsh(o.x, o.z, 3);
  const m = new THREE.Matrix4().makeRotationAxis(new THREE.Vector3(Math.cos(dir), 0, Math.sin(dir)), lean).multiply(new THREE.Matrix4().makeScale(1, hk, 1));
  /* colour class (mixed lamp temperatures, as in a real street): LED poles stay cool; lanterns mostly warm 2700 K, some deep sodium ~2000 K, a few retrofitted LED ~4500 K (more of those in modern streets).
     lk picks the bulb material (propmats bulb / bulbNa / bulbLed) and the editor point light colour (main.js LAMPC); bright = +-18% per lamp, read by the bulb emission (propMesh) and the point light */
  /* shares per era in lib/lampKits.json (any era but 'old' takes the modern kit) */
  const lk = lampState(o); /* per-lamp state (streetKit.json streetLight.states), see gen/poolLight.js */
  return { m, lk, bright: LAMP_KIT.bright.min + LAMP_KIT.bright.range * hsh(o.x, o.z, 5), cap: 0.4 + 1.1 * hsh(o.x, o.z, 6) };
 };
 const BULB = new Set(LAMP_KIT.bulbTypes);
 const BULBK = LAMP_KIT.bulbMat;
 const variant = (g, k, o, v) => {
  const Pp = g.attributes.position;
  /* emitter brightness rides in the vertex colour (the bulb's base colour has r = 1, propMesh scales the emission by r); the class key goes back to the caller */
  if ((k === 'bulb' || k === 'led') && g.attributes.color) {
   const Cc = g.attributes.color;
   for (let i = 0; i < Cc.count; i++) Cc.setXYZ(i, Cc.getX(i) * v.bright, Cc.getY(i) * v.bright, Cc.getZ(i) * v.bright);
   if (v.lk !== 'mercury') return BULBK[v.lk];
   if (k === 'bulb' && LAMP_KIT.typeBulb[o.type]) {
    lanternBulbVar(g, o.x, o.z);
    return LAMP_KIT.typeBulb[o.type];
   }
   return k;
  }
  if (k === 'rsnow') {
   /* snow cap: thin or thick about the lump centre; only the lump above 1.5 m (the lantern cap), the mounds round the foot keep their size */
   let cy = 0;
   let n = 0;
   for (let i = 0; i < Pp.count; i++) {
    if (Pp.getY(i) < 1.5) continue;
    cy += Pp.getY(i);
    n++;
   }
   cy /= n || 1;
   for (let i = 0; i < Pp.count; i++) if (Pp.getY(i) >= 1.5) Pp.setY(i, cy + (Pp.getY(i) - cy) * v.cap);
  }
  return k;
 };
 const parts = {};
 const crowd = {};
 const crowdP = {}; /* per night tier: the people as records (type, x, y, z, rot, v), for the rigged MakeHuman crowd (main.js mhCrowd) */
 const lamps = [];
 const M = new THREE.Matrix4();
 for (const o of pts) {
  const G = streetProp(o.type, o.v ?? 0, o.scale ?? 1);
  if (!G) continue;
  /* pedestrians go to their night tier (people.night.bands): the editor hides whole tiers as the sun sets, no rebuild */
  const into = o.tier != null && o.type.startsWith('person-') ? ((crowd[o.tier] ??= {})) : parts;
  const y = Ht(o.x, o.z) + (PARK_LIFT[o.type] ?? 0) + (o.lift ?? 0);
  if (into === crowd[o.tier]) (crowdP[o.tier] ??= []).push({ type: o.type, x: o.x, y, z: o.z, rot: o.rot, v: o.v ?? 0 });
  const vary = LAMPY.has(o.type) ? lampVar(o) : null;
  M.makeRotationY(o.rot).setPosition(o.x, y, o.z);
  if (vary) M.multiply(vary.m);
  for (const k in G.g) {
   /* the signpost's rune decal needs its text rows (propGeo's rune list), which a street layer does not carry: no decal rather than a crash in runeTex */
   if (k === 'rune') continue;
   const g = G.g[k].clone();
   const kk = vary ? variant(g, k, o, vary) : k;
   g.applyMatrix4(M);
   if (k === 'rsnow') {
    const Pp = g.attributes.position;
    const U = new Float32Array(Pp.count * 2);
    const C = new Float32Array(Pp.count * 3);
    for (let i = 0; i < Pp.count; i++) {
     const x = Pp.getX(i);
     const z = Pp.getZ(i);
     U.set(WORLD(x, z), i * 2);
     C.set(tCol(x, z, y), i * 3);
    }
    g.setAttribute('uv', new THREE.BufferAttribute(U, 2));
    g.setAttribute('color', new THREE.BufferAttribute(C, 3));
   }
   (into[kk] ??= []).push(g);
  }
  if (G.lt) {
   const c = Math.cos(o.rot);
   const s = Math.sin(o.rot);
   lamps.push({ x: o.x + G.lt[0] * c + G.lt[2] * s, y: y + G.lt[1], z: o.z - G.lt[0] * s + G.lt[2] * c, k: vary?.lk ?? G.lk, b: vary?.bright ?? 1, t: o.type, gy: y });
  }
 }
 const g = {};
 for (const k in A) {
  if (k === '__banks') continue;
  const gg = A[k].geo();
  if (gg) (parts[k] ??= []).unshift(gg);
 }
 for (const b of A.__banks ?? []) (parts.rsnow ??= []).push(b);
 /* every geometry of a pool key gets 'pl' (merge needs equal attributes): the lamp pools' light at each vertex, 0 when the town has no pools */
 const spillLight = makeSpillLight(spills);
 const allLight = addLights(pools.length ? poolLight : null, spillLight);
 if (allLight)
  for (const k in parts)
   if (POOLK.has(k))
    for (const x of parts[k]) bakePool(x, allLight);
 for (const k in parts) {
  /* indexed merge: the snow / road grids share their vertices (toNonIndexed tripled-sextupled them: ~10 M vertices, 1 GB raster + 1 GB tracer buffers for a modern town); a non-indexed prop part gets an identity index */
  const m = mergeGeometries(parts[k].map(asIndexed));
  if (m) g[k] = m;
  stats.tris += m ? m.index.count / 3 : 0;
 }
 stats.props = pts.length;
 stats.pools = pools.length;
 stats.spills = spills.length;
 stats.poolLamps = pts.filter(o => KIT.road.pool[o.type]).length;
 stats.deadLamps = pts.filter(o => KIT.road.pool[o.type] && lampState(o) === 'dead').length;
 stats.lamps = lamps.length;
 const crowdG = {};
 for (const t in crowd) {
  crowdG[t] = {};
  for (const k in crowd[t]) {
   const m = mergeGeometries(crowd[t][k].map(x => (x.index ? x.toNonIndexed() : x)));
   if (m) crowdG[t][k] = m;
   stats.tris += m ? m.attributes.position.count / 3 : 0;
  }
 }
 return { g, pools, crowd: crowdG, crowdP, lamps, walks, specs, junctions: J, walls, buildings, spills, stats };
}
