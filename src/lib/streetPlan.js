/*
 * streetPlan.js - pure street planning shared by the graph nodes (city.streetSurface, city.streetFurniture) and the mesh sink (gen/streets.js).
 * No three.js, no DOM. Streets are 2D polylines [x, z] with a width; heights are added by the sink (rendered ground Ht + 0.05).
 *
 *   curvesToList(curves)                   Curves value -> [{ pts, width, cls }]  (attrs.width[], attrs.class[]; missing = lane 4 m)
 *   planStreets(list, opts)                -> ribbon specs { id, pts, width, cls, era, surface, pattern, gutter, kerb, sidewalk, markings, seed }
 *   findJunctions(specs)                   -> [{ x, z, R, arms: [{ a, hw, spec, s, end }], kind }]  (X / T / Y crossings and endpoint joins)
 *   junctionPoly(j)                        -> corner ring [[x, z]..] of the N-way junction patch (after godot-road-generator intersection_ngon, MIT)
 *   resample / nearestOn / insideOther     polyline helpers
 *
 * Junction logic after TheDuckCow/godot-road-generator procgen/intersection_ngon.gd (MIT) and MicroGSD/RoadArchitect GSDRoadIntersection.cs (MIT): the arms of a
 * junction are sorted by angle and each pair of neighbouring arms is closed at the crossing of their edge lines. Ported as logic, not code. See CREDITS.md.
 */
export const CLASSES = ['main', 'lane', 'alley', 'plaza', 'court'];
const D = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
export const polyLen = p => {
 let s = 0;
 for (let i = 1; i < p.length; i++) s += D(p[i], p[i - 1]);
 return s;
};
/* a polyline cut into pieces no longer than `step`, original corners kept; returns [{ x, z, s }] with s the arc length */
export function resample(pts, step) {
 const out = [{ x: pts[0][0], z: pts[0][1], s: 0 }];
 let s = 0;
 for (let i = 1; i < pts.length; i++) {
  const a = pts[i - 1];
  const b = pts[i];
  const L = D(a, b);
  const n = Math.max(1, Math.ceil(L / step));
  for (let k = 1; k <= n; k++) out.push({ x: a[0] + ((b[0] - a[0]) * k) / n, z: a[1] + ((b[1] - a[1]) * k) / n, s: s + (L * k) / n });
  s += L;
 }
 return out;
}
/* nearest point on a polyline: { d, i (segment), t, s (arc length), x, z, tx, tz (unit tangent) } */
export function nearestOn(pts, x, z) {
 let best = { d: Infinity, i: 0, t: 0, s: 0, x: 0, z: 0, tx: 1, tz: 0 };
 let s0 = 0;
 for (let i = 1; i < pts.length; i++) {
  const ax = pts[i - 1][0];
  const az = pts[i - 1][1];
  const dx = pts[i][0] - ax;
  const dz = pts[i][1] - az;
  const L2 = dx * dx + dz * dz;
  const L = Math.sqrt(L2);
  const t = L2 > 1e-12 ? Math.min(1, Math.max(0, ((x - ax) * dx + (z - az) * dz) / L2)) : 0;
  const px = ax + dx * t;
  const pz = az + dz * t;
  const d = Math.hypot(x - px, z - pz);
  if (d < best.d) best = { d, i: i - 1, t, s: s0 + L * t, x: px, z: pz, tx: L > 1e-9 ? dx / L : 1, tz: L > 1e-9 ? dz / L : 0 };
  s0 += L;
 }
 return best;
}
/* is (x, z) on the carriageway of another street than `self`? (kerbs, banks and furniture skip such spots) */
export const insideOther = (specs, self, x, z, margin = 0.1) => specs.some((q, k) => k !== self && nearestOn(q.pts, x, z).d < q.width / 2 - margin);

export function curvesToList(c) {
 const list = [];
 if (!c || !c.offsets) return list;
 for (let i = 0; i < c.count; i++) {
  const pts = [];
  for (let j = c.offsets[i]; j < c.offsets[i + 1]; j++) {
   const p = [c.P[3 * j], c.P[3 * j + 2]];
   if (!Number.isFinite(p[0]) || !Number.isFinite(p[1])) continue;
   if (!pts.length || D(p, pts[pts.length - 1]) > 1e-3) pts.push(p);
  }
  if (pts.length < 2) continue;
  const w = c.attrs?.width?.[i];
  const cls = c.attrs?.class?.[i];
  const width = Number.isFinite(w) && w > 0.5 ? w : cls === 'main' ? 6 : cls === 'alley' ? 2.6 : cls === 'plaza' ? 14 : 4;
  list.push({ pts, width, cls: CLASSES.includes(cls) ? cls : width >= 5.5 ? 'main' : width >= 3.2 ? 'lane' : 'alley' });
 }
 return list;
}
/* polyline cut where it crosses the circle (cx, cz, r): [{ pts, inside }] */
function cutByCircle(pts, cx, cz, r) {
 const runs = [];
 let cur = [pts[0]];
 let inside = D(pts[0], [cx, cz]) < r;
 const flip = (m, ins) => {
  cur.push(m);
  runs.push({ pts: cur, inside: ins });
  cur = [m];
 };
 for (let i = 1; i < pts.length; i++) {
  const a = pts[i - 1];
  const b = pts[i];
  const dx = b[0] - a[0];
  const dz = b[1] - a[1];
  const fx = a[0] - cx;
  const fz = a[1] - cz;
  const A = dx * dx + dz * dz;
  const B = 2 * (fx * dx + fz * dz);
  const C = fx * fx + fz * fz - r * r;
  const disc = B * B - 4 * A * C;
  /* every circle crossing inside the segment (a chord has two), in order along it */
  const ts = [];
  if (A > 1e-12 && disc > 0) {
   const sq = Math.sqrt(disc);
   for (const t of [(-B - sq) / (2 * A), (-B + sq) / (2 * A)]) if (t > 1e-6 && t < 1 - 1e-6) ts.push(t);
  }
  for (const t of ts) {
   flip([a[0] + dx * t, a[1] + dz * t], inside);
   inside = !inside;
  }
  cur.push(b);
 }
 runs.push({ pts: cur, inside });
 return runs.filter(r => r.pts.length > 1 && polyLen(r.pts) > 0.05);
}
const surfaceFor = (cls, era) => {
 if (era === 'modern') return cls === 'court' ? { surface: 'pavers', pattern: 'running' } : { surface: 'asphalt', pattern: 'none' };
 if (cls === 'plaza') return { surface: 'fan', pattern: 'fan' };
 if (cls === 'court') return { surface: 'herringbone', pattern: 'herringbone' };
 if (cls === 'main') return { surface: 'setts', pattern: 'running' };
 return { surface: 'cobble', pattern: 'stones' };
};
/* ribbon specs. opts: era old|modern|mixed, coreX/coreZ/coreR (mixed: cobble core, asphalt outside), kerbs, sidewalks, markings, seed */
export function planStreets(list, { era = 'old', coreX = 0, coreZ = 0, coreR = 60, kerbs = true, sidewalks = true, markings = true, seed = 1 } = {}) {
 const out = [];
 list.forEach((st, i) => {
  const zones = era === 'mixed' ? cutByCircle(st.pts, coreX, coreZ, coreR).map(r => ({ pts: r.pts, era: r.inside ? 'old' : 'modern' })) : [{ pts: st.pts, era }];
  zones.forEach((z, k) => {
   const old = z.era === 'old';
   const sf = surfaceFor(st.cls, z.era);
   const modern = !old;
   out.push({
    id: `s${i}.${k}`,
    street: i,
    pts: z.pts,
    width: st.width,
    cls: st.cls,
    era: z.era,
    ...sf,
    gutter: old ? (st.cls === 'main' ? 'edge' : 'center') : 'edge',
    kerb: (old ? st.cls === 'main' || st.cls === 'plaza' : st.cls !== 'alley') && kerbs,
    sidewalk: modern && sidewalks && (st.cls === 'main' || st.cls === 'lane') ? 2.5 : 0,
    markings: modern && markings && (st.cls === 'main' || st.cls === 'lane'),
    seed: (seed * 7919 + i * 131 + k) | 0
   });
  });
 });
 return out;
}
const A2 = (a, b) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));
/* junctions: proper segment crossings, endpoints that land on another street's carriageway, and endpoint-to-endpoint joins (not a street's own era split) */
export function findJunctions(specs) {
 const raw = [];
 const seg = (a, b, c, d) => {
  const r1x = b[0] - a[0];
  const r1z = b[1] - a[1];
  const r2x = d[0] - c[0];
  const r2z = d[1] - c[1];
  const den = r1x * r2z - r1z * r2x;
  if (Math.abs(den) < 1e-9) return null;
  const t = ((c[0] - a[0]) * r2z - (c[1] - a[1]) * r2x) / den;
  const u = ((c[0] - a[0]) * r1z - (c[1] - a[1]) * r1x) / den;
  return t >= -1e-6 && t <= 1 + 1e-6 && u >= -1e-6 && u <= 1 + 1e-6 ? [a[0] + r1x * t, a[1] + r1z * t] : null;
 };
 for (let i = 0; i < specs.length; i++)
  for (let k = i + 1; k < specs.length; k++) {
   const a = specs[i];
   const b = specs[k];
   for (let p = 1; p < a.pts.length; p++) for (let q = 1; q < b.pts.length; q++) {
    const x = seg(a.pts[p - 1], a.pts[p], b.pts[q - 1], b.pts[q]);
    if (x) raw.push(x);
   }
   for (const [s, o] of [[a, b], [b, a]])
    for (const e of [s.pts[0], s.pts[s.pts.length - 1]]) {
     const n = nearestOn(o.pts, e[0], e[1]);
     const same = s.street === o.street;
     if (n.d <= o.width / 2 + 0.6 && !(same && n.d < 0.05 && (n.s < 0.05 || n.s > polyLen(o.pts) - 0.05))) raw.push([n.x, n.z]);
    }
  }
 /* cluster within 3 m */
 const C = [];
 for (const p of raw) {
  const c = C.find(q => D(q, p) < 3);
  if (c) {
   c[0] = (c[0] * c.n + p[0]) / (c.n + 1);
   c[1] = (c[1] * c.n + p[1]) / (c.n + 1);
   c.n++;
  } else Object.assign((C[C.length] = [p[0], p[1]]), { n: 1 });
 }
 const out = [];
 for (const c of C) {
  const arms = [];
  specs.forEach((s, si) => {
   const n = nearestOn(s.pts, c[0], c[1]);
   if (n.d > s.width / 2 + 1.5) return;
   const L = polyLen(s.pts);
   const hw = s.width / 2;
   const dirs = [];
   if (n.s > hw * 0.8 + 0.2) dirs.push([-n.tx, -n.tz, 0]);
   if (n.s < L - hw * 0.8 - 0.2) dirs.push([n.tx, n.tz, 1]);
   for (const [dx, dz] of dirs) {
    const a = Math.atan2(dz, dx);
    const ex = arms.find(r => A2(r.a, a) < 0.3);
    if (ex) {
     if (hw > ex.hw) Object.assign(ex, { hw, spec: si });
    } else arms.push({ a, hw, spec: si, s: n.s });
   }
  });
  if (arms.length >= 3) {
   arms.sort((p, q) => p.a - q.a);
   out.push({ x: c[0], z: c[1], R: Math.max(...arms.map(r => r.hw)) * 1.7, arms, kind: arms.length === 3 ? 'T' : arms.length === 4 ? 'X' : 'N' });
  }
 }
 return out;
}
/* corner ring of the junction patch: neighbouring arms (ccw) closed at the crossing of A's left edge and B's right edge */
export function junctionPoly(j) {
 const { arms, x, z } = j;
 const ring = [];
 for (let k = 0; k < arms.length; k++) {
  const A = arms[k];
  const B = arms[(k + 1) % arms.length];
  const ax = Math.cos(A.a);
  const az = Math.sin(A.a);
  const bx = Math.cos(B.a);
  const bz = Math.sin(B.a);
  const pa = [x - az * A.hw, z + ax * A.hw];
  const pb = [x + bz * B.hw, z - bx * B.hw];
  const den = ax * bz - az * bx;
  let c;
  if (Math.abs(den) > 0.08) {
   const t = ((pb[0] - pa[0]) * bz - (pb[1] - pa[1]) * bx) / den;
   const lim = Math.max(A.hw, B.hw) * 3;
   c = [pa[0] + ax * Math.min(lim, Math.max(-lim, t)), pa[1] + az * Math.min(lim, Math.max(-lim, t))];
  } else c = [(pa[0] + pb[0]) / 2 + ax * A.hw, (pa[1] + pb[1]) / 2 + az * A.hw];
  ring.push(c);
 }
 return ring;
}
/* small demo networks for the standalone `streets` layer and the audit scene (a graph would feed real Curves) */
export function demoCurves(layout = 'cross', seed = 1) {
 const mk = (pts, width, cls) => ({ pts, width, cls });
 if (layout === 'lane') return [mk([[-60, 0], [-20, 2], [20, -2], [60, 0]], 3.6, 'lane')];
 if (layout === 'avenue') return [mk([[-70, 0], [0, 0], [70, 0]], 7.5, 'main'), mk([[-12, 40], [-12, 0], [-12, -40]], 6, 'lane'), mk([[22, 36], [22, 0], [22, -36]], 6, 'lane')];
 /* old town cross: a main street, a crossing lane, a plaza and an alley, with a gentle bend */
 return [
  mk([[-70, 0], [-30, 1.5], [0, 0], [30, -1.5], [70, 0]], 6, 'main'),
  mk([[0, 60], [0.5, 30], [0, 0], [-0.5, -35], [0, -60]], 3.8, 'lane'),
  mk([[-38, 1.5], [-38, -20], [-52, -34]], 2.6, 'alley'),
  mk([[24, -2], [24, -14]], 12, 'plaza')
 ];
}
