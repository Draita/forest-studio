/*
 * streetLights.js - pure placement of Christmas string lights and overhead wires in old-town streets (docs/city-realism-report.md, next steps 2).
 * Output: props in the placeFurniture shape { type, x, z, rot, scale, v }: type 'string-lights' (zig-zag across a lane, facade to facade), 'wire-span' (plain overhead wires
 * on wall brackets) or 'swag' (string on a post, around the market square); (x, z) = span midpoint, rot = yaw so the prop's local +x runs anchor A -> B, scale = span (m),
 * v = height variant (SPAN_H index, read by gen/streetProps.js streetProp). Own hash stream (mul): nothing is drawn from the caller's rng.
 * streets: [{ pts: [[x, z]..], w, cls }], walls: [[x1, z1, x2, z2, eave?]..] facade segments, plaza: [[x, z]..] market square ring or null.
 */
import { mul } from './util.js';
import SL from './stringLights.json' with { type: 'json' };

/* wire heights (m) of the span variants (stringLights.json) */
export const SPAN_H = SL.spanH;
/* caps keep the Live editor cheap: ~260 triangles per string span, ~170 per wire span */
const CAP_S = SL.capStrings;
const CAP_W = SL.capWires;

/* points every `step` m along a polyline, `pad` m clear of both ends: { x, z, tx, tz } */
const samples = (pts, step, pad) => {
 const out = [];
 let a = 0;
 let d = pad;
 for (let i = 1; i < pts.length; i++) {
  const dx = pts[i][0] - pts[i - 1][0];
  const dz = pts[i][1] - pts[i - 1][1];
  const L = Math.hypot(dx, dz);
  if (L < 1e-9) continue;
  for (; d <= a + L; d += step) {
   const t = (d - a) / L;
   out.push({ x: pts[i - 1][0] + dx * t, z: pts[i - 1][1] + dz * t, tx: dx / L, tz: dz / L, d });
  }
  a += L;
 }
 return out.filter(p => p.d <= a - pad);
};

export function placeStrings(streets, walls, plaza = null, seed = 0) {
 const out = [];
 const r = mul(seed * 7919 + 4243);
 let ns = 0;
 let nw = 0;
 /* nearest facade along the ray (x, z) + t (dx, dz), t < max: { t, eave } or null */
 const hit = (x, z, dx, dz, max) => {
  let best = null;
  for (const w of walls) {
   const ex = w[2] - w[0];
   const ez = w[3] - w[1];
   const den = dx * ez - dz * ex;
   if (Math.abs(den) < 1e-9) continue;
   const t = ((w[0] - x) * ez - (w[1] - z) * ex) / den;
   const u = ((w[0] - x) * dz - (w[1] - z) * dx) / den;
   if (t > 0 && t < max && u >= 0 && u <= 1 && (!best || t < best.t)) best = { t, eave: w[4] ?? Infinity };
  }
  return best;
 };
 /* the wall anchor beside sample p on side (+1 = left normal) */
 const anchor = (p, side, max) => {
  const nx = -p.tz * side;
  const nz = p.tx * side;
  const h = hit(p.x, p.z, nx, nz, max);
  return h && { x: p.x + nx * (h.t - 0.05), z: p.z + nz * (h.t - 0.05), eave: h.eave };
 };
 /* the highest variant at or under hi that clears the lower eave by 0.4 m */
 const fit = (hi, eave) => {
  while (hi > 0 && SPAN_H[hi] > eave - 0.4) hi--;
  return hi;
 };
 const span = (type, A, B, hi) => {
  const dx = B.x - A.x;
  const dz = B.z - A.z;
  out.push({ type, x: (A.x + B.x) / 2, z: (A.z + B.z) / 2, rot: Math.atan2(-dz, dx), scale: Math.hypot(dx, dz), v: (hi + 0.5) / SPAN_H.length });
 };
 for (const s of streets) {
  const f = r();
  const top = 2 + Math.floor(r() * 2);
  const max = s.w / 2 + 2.5;
  if (f < SL.stringsBelow && ns < CAP_S) {
   /* zig-zag: anchors alternate sides every 4.5-6.5 m, each span joins one to the next; one height per street so the shared anchors meet */
   let side = r() < 0.5 ? 1 : -1;
   const A = [];
   for (const p of samples(s.pts, 4.5 + r() * 2, 2.5)) {
    A.push(anchor(p, side, max));
    side = -side;
   }
   const hi = fit(top, Math.min(...A.filter(Boolean).map(a => a.eave)));
   for (let k = 1; k < A.length && ns < CAP_S; k++) {
    if (!A[k - 1] || !A[k]) continue;
    const L = Math.hypot(A[k].x - A[k - 1].x, A[k].z - A[k - 1].z);
    if (L < 2 || L > 16) continue;
    span('string-lights', A[k - 1], A[k], hi);
    ns++;
   }
  } else if (f < SL.wiresBelow && nw < CAP_W) {
   /* one or two plain wire spans straight across, on brackets */
   for (const p of samples(s.pts, 9 + r() * 6, 3).slice(0, 2)) {
    const a = anchor(p, 1, max);
    const b = anchor(p, -1, max);
    if (!a || !b || nw >= CAP_W) continue;
    span('wire-span', a, b, fit(top, Math.min(a.eave, b.eave)));
    nw++;
   }
  }
 }
 /* market square: swags on posts round the plaza ring, ~7 m apart */
 if (plaza?.length > 2) {
  const ring = [...plaza, plaza[0]];
  const P = samples(ring, 7, 0.01);
  for (let k = 1; k < P.length; k++) span('swag', P[k - 1], P[k], 1);
 }
 return out;
}

/* the town sink's data (graph/sinks/townRun.js): main streets and lanes, the street facades of the lot specs with their eave heights, the market plaza */
export function townStrings(town) {
 const S = town?.streets;
 if (!S?.edges?.length) return [];
 const streets = S.edges.filter(e => e.cls !== 'track').map(e => ({ pts: [S.verts[e.a], S.verts[e.b]], w: e.w, cls: e.cls }));
 const walls = [];
 for (const s of town.specs ?? []) {
  const eave = (s.plinth ?? 0) + (s.height ?? 6);
  for (const w of s.walls ?? []) if (w.street) walls.push([w.a[0], w.a[1], w.b[0], w.b[1], eave]);
 }
 return placeStrings(streets, walls, S.market?.plaza ?? null, S.verts.length);
}
