/* townSnow.js - the old town's trodden-snow street ribbons and market plaza as plain vertex data (no three.js, so the checks can measure the colours headless). sinks/city.js wraps them in BufferGeometry. */
import PAVE from './paving.json' with { type: 'json' };
export const lin3 = c => c.map(x => x ** 2.2);
/* hash 0..1 at a lattice point, and smooth value noise over it (bilinear with smoothstep), so the snow relief is soft lumps, not per-vertex jitter */
export const hz = (i, j, n) => {
 const t = Math.sin(i * 127.1 + j * 311.7 + n * 74.7) * 43758.5453;
 return t - Math.floor(t);
};
export const nz = (x, z, n) => {
 const i = Math.floor(x);
 const j = Math.floor(z);
 const fx = x - i;
 const fz = z - j;
 const u = fx * fx * (3 - 2 * fx);
 const v = fz * fz * (3 - 2 * fz);
 const a = hz(i, j, n) + (hz(i + 1, j, n) - hz(i, j, n)) * u;
 const b = hz(i, j + 1, n) + (hz(i + 1, j + 1, n) - hz(i, j + 1, n)) * u;
 return a + (b - a) * v;
};
/* boot prints: one jittered oval dent per 0.6 m cell on a random subset of cells; returns depth 0..1 */
export const bootPrint = (x, z) => {
 const ci = Math.floor(x / 0.6);
 const cj = Math.floor(z / 0.6);
 let d = 0;
 for (let i = ci - 1; i <= ci + 1; i++) {
  for (let j = cj - 1; j <= cj + 1; j++) {
   if (hz(i, j, 41) < 0.4) continue;
   const px = (i + 0.2 + 0.6 * hz(i, j, 43)) * 0.6;
   const pz = (j + 0.2 + 0.6 * hz(i, j, 47)) * 0.6;
   const a = hz(i, j, 53) * 3.14159;
   const dx = x - px;
   const dz = z - pz;
   const l = dx * Math.cos(a) + dz * Math.sin(a);
   const w = -dx * Math.sin(a) + dz * Math.cos(a);
   d = Math.max(d, Math.exp(-((l / 0.17) ** 2 + (w / 0.08) ** 2)) * (0.6 + 0.4 * hz(i, j, 59)));
  }
 }
 return d;
};
export const smooth = (a, b, x) => {
 const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
 return t * t * (3 - 2 * t);
};
export const mix3 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const K = PAVE.street;
/* a trodden-snow vertex: [colour, height offset, wetness] at lateral position t (-1..1) across a street of width w, or a plaza ring (heap 0..1 toward the walls) */
export function trodden(x, z, heap, ctr, track, calm = 0) {
 /* irregular borders: noise shifts the heap and walk blend only where it is mid-transition (4h(1-h) peaks at .5), so the straight lines of the ribbon/plaza geometry turn into ragged 0.5-1.5 m fades */
 const E = K.edge;
 const ew = (nz(x * E.scale, z * E.scale, 101) - 0.5) * 2 * E.warp + (nz(x * E.fine, z * E.fine, 103) - 0.5) * 2 * E.warp * E.fineMix;
 heap = Math.min(1, Math.max(0, heap + ew * 4 * heap * (1 - heap)));
 ctr = Math.min(1, Math.max(0, ctr + (nz(x * E.scale, z * E.scale, 107) - 0.5) * 2 * E.warp * 4 * ctr * (1 - ctr)));
 const n = nz(x * 0.6, z * 0.6, 3) * 0.5 + nz(x * 0.13, z * 0.13, 5) * 0.5;
 const mid = 1 - heap;
 let c = mix3(K.snow, K.heap, heap);
 c = mix3(c, K.trod, Math.min(1, ctr * (0.6 + 0.6 * n)) * mid * K.trodMix);
 c = mix3(c, K.slush, track * K.rutMix);
 /* bare wet cobbles showing through where the snow is trodden thin: low-frequency patches, most likely on the walking line, still a little into the heap */
 const B = K.bare;
 const bare = smooth(B.lo, B.hi, nz(x * B.scale, z * B.scale, 67)) * (0.25 + 0.75 * Math.min(1, ctr + track)) * (1 - heap * B.reach) * (1 - calm);
 c = mix3(c, K.cobble, bare * B.mix);
 /* dirty slush against the frontages, blue-grey shade patches; 2-3 cm lumps and boot prints on the trodden middle */
 const dirt = smooth(0.35, 0.8, heap) * smooth(0.2, 0.55, nz(x * 0.23, z * 0.23, 19));
 c = mix3(c, [0.6, 0.55, 0.5], 0.4 * dirt);
 c = mix3(c, [0.8, 0.85, 0.93], 0.2 * smooth(-0.2, 0.6, nz(x * 0.4, z * 0.4, 23)) * (1 - dirt));
 const k = 0.97 + 0.06 * nz(x * 2.1, z * 2.1, 9);
 const mic = 0.03 * (nz(x * 2.7, z * 2.7, 13) - 0.5) + 0.016 * (nz(x * 6.8, z * 6.8, 17) - 0.5);
 const bp = bootPrint(x, z) * Math.min(1, ctr * 1.6) * mid;
 const boot = bp * 0.035 + Math.max(0, nz(x * 1.1, z * 1.1, 29) - 0.6) * 0.04 * ctr * mid;
 c = mix3(c, K.slush, K.boots * bp);
 const slush = smooth(0.55, 0.8, nz(x * 0.17, z * 0.17, 71)) * mid * 0.6 * (1 - calm);
 c = mix3(c, K.slush, slush * 0.7);
 /* grey slush along the wall foot (the gutter line), patchy */
 const foot = smooth(0, K.foot.lo, heap) * (1 - smooth(K.foot.hi, K.foot.hi + 0.3, heap));
 c = mix3(c, K.slush, K.foot.mix * foot * smooth(0.3, 0.6, nz(x * 0.3, z * 0.3, 77)));
 /* wet: thin puddles in the wheel tracks, melt water along the foot of the wall heap, wet slush and wet stones; heaped snow stays matte. Water darkens the slush */
 const wet = Math.min(1, Math.max(track * (0.4 + 0.6 * smooth(0.35, 0.65, nz(x * 0.3, z * 0.3, 37))), foot * smooth(0.4, 0.7, nz(x * 0.15, z * 0.15, 39)), slush * 1.2, bare * B.wet, ctr * 0.5 * smooth(0.55, 0.8, nz(x * 0.4, z * 0.4, 41))) * (1 - smooth(0.3, 0.6, heap)));
 return [lin3(c).map(v => v * k * (1 - 0.3 * wet)), 0.12 * heap * (0.8 + 0.4 * n) - 0.03 * ctr * mid - 0.03 * track - 0.015 * slush - 0.02 * bare + mic - boot, Math.min(wet, K.wetCap)];
}
/* seam blend: within S.w metres (noise-varied along the edge) of a mesh border the vertex colour fades to the clean heap snow colour and the height flattens toward the ground, so the ribbon / plaza edge meets the terrain snow beside it with no straight grey-to-white step or raised lip */
const SEAM = lin3(K.heap);
const seamAt = (de, x, z) => {
 const S = K.seam;
 return 1 - smooth(0, S.w * (1 + S.noise * (nz(x * 0.35, z * 0.35, 109) - 0.5) * 2), de);
};
const seamApply = (c, dy, de, x, z) => {
 const s = seamAt(de, x, z);
 return [mix3(c, SEAM, s * K.seam.mix), dy * (1 - s * K.seam.flat)];
};
/* ribbon along polylines draped on the ground: pts [[x,z]], width w, lift above the ground. Cross-section of 11 columns: snow heaped toward the edges (soft
   edge, no hard polygon rim), a trodden middle, two shallow wheel grooves with slush in wide streets; colours per vertex */
export function ribbonData(list, ground, lift, doors = []) {
 const pos = [];
 const col = [];
 const w1 = [];
 const idx = [];
 const T = Array.from({ length: 25 }, (_, i) => -1 + i / 12);
 const NC = T.length;
 for (const [a, b, w] of list) {
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
  if (len < 0.01) continue;
  const n = Math.max(1, Math.ceil(len / 0.4));
  const nx = -(b[1] - a[1]) / len;
  const nzv = (b[0] - a[0]) / len;
  const base = pos.length / 3;
  const mx = (a[0] + b[0]) / 2;
  const mz = (a[1] + b[1]) / 2;
  const rr = len / 2 + w / 2 + Q.doorR + 2;
  const near = doors.filter(d => Math.abs(d[0] - mx) < rr && Math.abs(d[1] - mz) < rr);
  for (let k = 0; k <= n; k++) {
   const cx = a[0] + ((b[0] - a[0]) * k) / n;
   const cz = a[1] + ((b[1] - a[1]) * k) / n;
   const wob = 0.12 * Math.sin(k * 1.7 + a[0] * 0.3);
   for (const t of T) {
    const o = (t * w) / 2;
    const x = cx + nx * o;
    const z = cz + nzv * o;
    const at = Math.abs(t);
    const heap = smooth(0.62, 1.0, at);
    const W = K.walk;
    const sway = W.sway * (nz(cx * W.swayScale, cz * W.swayScale, 83) - 0.5) * 2;
    const ctr = Math.exp(-(((t - sway) / W.w) ** 2)) * (W.lo + (W.hi - W.lo) * nz(cx * 0.05, cz * 0.05, 85));
    const track = w >= 2.6 ? Math.exp(-(((Math.abs(o + wob) - 0.8) / K.rutW) ** 2)) * (1 - heap) * (K.rutMin + (1 - K.rutMin) * smooth(K.rutGate[0], K.rutGate[1], nz(cx * 0.09, cz * 0.09, 87) - 0.5)) : 0;
    const ap = near.length ? apronAt(near, x, z) : 0;
    const [c0, dy0, wt] = trodden(x, z, heap * (1 - Q.cutHeap * Q.ribbonApron * ap), Math.max(ctr, ap * Q.doorMix * Q.ribbonApron), track);
    const [c, dy] = seamApply(c0, dy0, (1 - at) * (w / 2), x, z);
    pos.push(x, ground(x, z) + lift + dy, z);
    col.push(...c);
    w1.push(wt, 0.5);
   }
   if (k) {
    const i = base + (k - 1) * NC;
    /* counter-clockwise seen from above (lateral axis = left of travel): the other order faced down and the street material (front faces only) culled every ribbon, leaving the terrain snow showing */
    for (let q = 0; q < NC - 1; q++) idx.push(i + q, i + q + 1, i + q + NC, i + q + 1, i + q + NC + 1, i + q + NC);
   }
  }
 }
 return { pos, col, w1, idx };
}

/* ---- the market plaza: desire paths, door aprons, fresh-snow variation (tuning: paving.json "plaza") ---- */
const Q = PAVE.plaza;
const segD = (x, z, ax, az, bx, bz) => {
 const dx = bx - ax;
 const dz = bz - az;
 const l2 = dx * dx + dz * dz;
 const t = l2 > 1e-9 ? Math.min(1, Math.max(0, ((x - ax) * dx + (z - az) * dz) / l2)) : 0;
 return Math.hypot(x - ax - dx * t, z - az - dz * t);
};
const edgeD = (poly, x, z) => {
 let d = 1e9;
 for (let i = 0; i < poly.length; i++) {
  const a = poly[i];
  const b = poly[(i + 1) % poly.length];
  d = Math.min(d, segD(x, z, a[0], a[1], b[0], b[1]));
 }
 return d;
};
/* nearest boundary point of the polygon: { p, edge, t, d } */
const nearEdge = (poly, x, z) => {
 let best = null;
 for (let i = 0; i < poly.length; i++) {
  const a = poly[i];
  const b = poly[(i + 1) % poly.length];
  const dx = b[0] - a[0];
  const dz = b[1] - a[1];
  const t = Math.min(1, Math.max(0, ((x - a[0]) * dx + (z - a[1]) * dz) / (dx * dx + dz * dz)));
  const p = [a[0] + dx * t, a[1] + dz * t];
  const d = Math.hypot(x - p[0], z - p[1]);
  if (!best || d < best.d) best = { p, edge: i, t, d };
 }
 return best;
};
/* what the plaza is made of, from the town: entries = where a street (junction vertex of the road graph) meets the plaza edge; hubs = the church door(s), the well and the stalls;
   paths = a minimum spanning tree over all of them plus a second link from the nearest entries to the church door, each bent a little (noise), as polylines [[x, z]..];
   doors = every ground-floor door within reach of the plaza (aprons). feat = { streets, specials, churchDoors, doors } */
export function plazaFeatures(poly, feat = {}) {
 const n = poly.length;
 const cx = poly.reduce((a, q) => a + q[0] / n, 0);
 const cz = poly.reduce((a, q) => a + q[1] / n, 0);
 const S = feat.streets;
 const entries = [];
 if (S?.edges?.length) {
  const deg = new Map();
  for (const e of S.edges) {
   deg.set(e.a, (deg.get(e.a) ?? 0) + 1);
   deg.set(e.b, (deg.get(e.b) ?? 0) + 1);
  }
  S.verts.forEach((v, i) => {
   if ((deg.get(i) ?? 0) < 3) return;
   const q = nearEdge(poly, v[0], v[1]);
   if (q.d > Q.entryR) return;
   if (entries.some(o => Math.hypot(o.p[0] - q.p[0], o.p[1] - q.p[1]) < 2.5)) return;
   entries.push({ ...q, kind: 'entry', stop: 0 });
  });
 }
 const hubs = [];
 for (const d of feat.churchDoors ?? []) if (Math.hypot(d[0] - cx, d[1] - cz) < Q.doorMax) hubs.push({ p: d, kind: 'church', stop: 0 });
 for (const o of feat.specials ?? []) {
  if (o.type !== 'well' && o.type !== 'stall') continue;
  if (!pip(poly, o.p[0], o.p[1])) continue;
  hubs.push({ p: o.p, kind: o.type, stop: o.type === 'well' ? Q.wellStop : Q.stallStop });
 }
 const nodes = [...entries, ...hubs];
 const dist = (a, b) => Math.hypot(a.p[0] - b.p[0], a.p[1] - b.p[1]);
 const links = [];
 if (nodes.length > 1) {
  /* Prim */
  const inT = new Set([0]);
  while (inT.size < nodes.length) {
   let best = null;
   for (const i of inT) {
    for (let j = 0; j < nodes.length; j++) {
     if (inT.has(j)) continue;
     /* entry-to-entry chords along the rim are no desire lines: they cost extra */
     const w = dist(nodes[i], nodes[j]) * (nodes[i].kind === 'entry' && nodes[j].kind === 'entry' ? Q.rimCost : 1);
     if (!best || w < best.w) best = { i, j, w };
    }
   }
   inT.add(best.j);
   links.push([best.i, best.j]);
  }
  const doorsN = nodes.map((o, i) => [o, i]).filter(([o]) => o.kind === 'church');
  for (const [dn, di] of doorsN) {
   const near = nodes.map((o, i) => [o, i]).filter(([o]) => o.kind === 'entry').sort((a, b) => dist(a[0], dn) - dist(b[0], dn)).slice(0, Q.doorLinks);
   for (const [, ei] of near) if (!links.some(([a, b]) => (a === ei && b === di) || (a === di && b === ei))) links.push([ei, di]);
  }
 }
 const paths = links.map(([i, j]) => {
  const A = nodes[i];
  const B = nodes[j];
  const L = dist(A, B) || 1;
  const ux = (B.p[0] - A.p[0]) / L;
  const uz = (B.p[1] - A.p[1]) / L;
  const a = [A.p[0] + ux * A.stop, A.p[1] + uz * A.stop];
  const b = [B.p[0] - ux * B.stop, B.p[1] - uz * B.stop];
  const off = (hz(Math.round(a[0] * 7), Math.round(b[1] * 7), 91) - 0.5) * 2 * Q.bend * L;
  const mx = (a[0] + b[0]) / 2 - uz * off;
  const mz = (a[1] + b[1]) / 2 + ux * off;
  const pts = [];
  for (let k = 0; k <= 10; k++) {
   const t = k / 10;
   pts.push([(1 - t) * (1 - t) * a[0] + 2 * t * (1 - t) * mx + t * t * b[0], (1 - t) * (1 - t) * a[1] + 2 * t * (1 - t) * mz + t * t * b[1]]);
  }
  return pts;
 });
 const reach = Q.doorR + 1;
 const doors = (feat.doors ?? []).filter(d => pip(poly, d[0], d[1]) || edgeD(poly, d[0], d[1]) < reach);
 return { entries, hubs, paths, doors, c: [cx, cz] };
}
const pip = (poly, x, z) => {
 let r = false;
 for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
  const a = poly[i];
  const b = poly[j];
  if (a[1] > z !== b[1] > z && x < ((b[0] - a[0]) * (z - a[1])) / (b[1] - a[1]) + a[0]) r = !r;
 }
 return r;
};
/* trodden weight 0..1 of the desire paths at (x, z): worn centre 1, feathered with noise so it is no clean stripe */
export function trodAt(F, x, z) {
 let d = 1e9;
 for (const pl of F.paths) for (let k = 0; k + 1 < pl.length; k++) d = Math.min(d, segD(x, z, pl[k][0], pl[k][1], pl[k + 1][0], pl[k + 1][1]));
 const h = Q.pathW / 2;
 const e = d + (nz(x * 0.9, z * 0.9, 93) - 0.5) * 2 * Q.feather + (nz(x * 0.23, z * 0.23, 97) - 0.5) * Q.wander;
 return 1 - smooth(Q.core * h, h, e);
}
/* door apron 0..1: a trodden half disc (the half inside the house is hidden) of radius doorR in front of every door in `doors` */
export function apronAt(doors, x, z) {
 let w = 0;
 for (const d of doors) {
  const dx = x - d[0];
  const dz = z - d[1];
  if (dx > Q.doorR + 1 || dx < -Q.doorR - 1 || dz > Q.doorR + 1 || dz < -Q.doorR - 1) continue;
  const e = Math.hypot(dx, dz) + (nz(x * 1.1, z * 1.1, 99) - 0.5) * Q.feather;
  w = Math.max(w, 1 - smooth(0.35 * Q.doorR, Q.doorR, e));
 }
 return w;
}
const WA = (Q.windDeg * Math.PI) / 180;
/* fresh, untouched snow: low-frequency brightness lumps and a wind ripple (crests across the wind); f = how fresh (0..1); returns [display factor, height offset] */
const freshVar = (x, z, f) => {
 const lump = (nz(x * Q.fresh.scale, z * Q.fresh.scale, 101) * 2 - 1) * Q.fresh.amp;
 const s = (x * Math.cos(WA) + z * Math.sin(WA)) / Q.ripple.lambda + Q.ripple.warp * (nz(x * 0.2, z * 0.2, 103) - 0.5);
 const r = Math.sin(6.2832 * s) * (0.5 + 0.5 * nz(x * 0.11, z * 0.11, 105));
 return [(1 + lump + Q.ripple.colour * r * f) ** 2.2, Q.ripple.height * r * f];
};

/* the market plaza as a refined ring mesh (vertex spacing ~Q.spacing m; the street mouths are ring vertices): snow heaped at the rim and round the well, desire paths and door aprons trodden,
   fresh snow with soft brightness lumps and wind ripple elsewhere. feat: see plazaFeatures; without it the plaza has no paths (checks without a town). Returns { pos, col, w1, idx, trod } (trod = per-vertex path weight) */
export function plazaData(poly, ground, lift, feat) {
 const F = plazaFeatures(poly, feat ?? {});
 const [cx, cz] = F.c;
 const n = poly.length;
 /* boundary vertices: every polygon edge cut into ~Q.spacing m pieces, with an extra vertex at each entry */
 const ring = [];
 for (let i = 0; i < n; i++) {
  const a = poly[i];
  const b = poly[(i + 1) % n];
  const cuts = [0, ...F.entries.filter(e => e.edge === i && e.t > 0.02 && e.t < 0.98).map(e => e.t).sort((p, q) => p - q), 1];
  for (let k = 0; k + 1 < cuts.length; k++) {
   const len = Math.hypot(b[0] - a[0], b[1] - a[1]) * (cuts[k + 1] - cuts[k]);
   const m = Math.max(1, Math.round(len / Q.spacing));
   for (let q = 0; q < m; q++) {
    const t = cuts[k] + ((cuts[k + 1] - cuts[k]) * q) / m;
    ring.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
   }
  }
 }
 /* the mesh edge grows Q.grow m outward so it overlaps the ribbons that run along it (a bare terrain strip showed between the two meshes) */
 for (const q of ring) {
  const l = Math.hypot(q[0] - cx, q[1] - cz) || 1;
  /* street mouths stay exactly on their vertex (the mouth trod weight is checked there) and ease out to the full growth 1 m away */
  const g = Q.grow * smooth(0.05, 1, Math.min(1e9, ...F.entries.map(e => Math.hypot(q[0] - e.p[0], q[1] - e.p[1]))));
  q[0] += ((q[0] - cx) / l) * g;
  q[1] += ((q[1] - cz) / l) * g;
 }
 const R = Math.max(...poly.map(q => Math.hypot(q[0] - cx, q[1] - cz)));
 const K = Math.max(3, Math.ceil(R / Q.spacing));
 const pos = [];
 const col = [];
 const w1 = [];
 const idx = [];
 const trod = [];
 const wells = F.hubs.filter(h => h.kind === 'well');
 const vert = (x, z) => {
  const dE = edgeD(poly, x, z);
  let heap = 1 - smooth(Q.heapLo, Q.heapHi, dE);
  for (const w of wells) heap = Math.max(heap, (1 - smooth(Q.wellHeap[0], Q.wellHeap[1], Math.hypot(x - w.p[0], z - w.p[1]))) * Q.wellHeapMix);
  const tw = trodAt(F, x, z);
  const ap = apronAt(F.doors, x, z);
  const worn = Math.max(tw, ap);
  heap *= 1 - Q.cutHeap * worn;
  const ctr = Math.min(1, tw * Q.trodMix + ap * Q.doorMix + smooth(0.3, 0.7, nz(x * 0.17, z * 0.17, 31)) * Q.patch);
  const slush = Q.slush * smooth(0.75, 1, worn) * smooth(0.3, 0.7, nz(x * 0.5, z * 0.5, 95));
  const [c0, dy0, wt] = trodden(x, z, heap, ctr, slush, Q.calm * (1 - worn));
  const [c, dy] = seamApply(c0, dy0, Math.max(0, dE - Q.grow), x, z);
  const fresh = (1 - worn) * (1 - 0.7 * heap);
  const [fac, rdy] = freshVar(x, z, fresh);
  const lumpOnly = 1 - 0.6 * worn;
  pos.push(x, ground(x, z) + lift + dy + rdy, z);
  col.push(c[0] * fac * lumpOnly + c[0] * (1 - lumpOnly), c[1] * fac * lumpOnly + c[1] * (1 - lumpOnly), c[2] * fac * lumpOnly + c[2] * (1 - lumpOnly));
  w1.push(wt, 0.5);
  trod.push(tw);
 };
 for (let k = 0; k < K; k++) {
  const f = 1 - k / K;
  for (const q of ring) vert(cx + (q[0] - cx) * f, cz + (q[1] - cz) * f);
 }
 vert(cx, cz);
 const m = ring.length;
 for (let r = 0; r + 1 < K; r++) {
  for (let i = 0; i < m; i++) {
   const a = r * m + i;
   const b = r * m + ((i + 1) % m);
   idx.push(a, a + m, b, b, a + m, b + m);
  }
 }
 const last = (K - 1) * m;
 const cen = K * m;
 for (let i = 0; i < m; i++) idx.push(last + i, cen, last + ((i + 1) % m));
 return { pos, col, w1, idx, trod };
}
