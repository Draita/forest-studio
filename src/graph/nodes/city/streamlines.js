/*
 * city.streamlines - trace major then minor eigenvector streamlines of a tensor field into a road graph (phase 2a).
 * Method after Chen et al. 2008 and probabletrain/MapGenerator (LGPL-3, re-implemented from the description, no code copied): RK4 integration along
 * the eigenvector, separation `dsep` for seeding and `dtest = dtestRatio * dsep` for stopping (spatial hash per class), dangling ends are
 * joined to a neighbouring line when closer than `join`. Polylines are simplified (Douglas-Peucker), cut at every crossing into a graph,
 * and stray components are bridged to the largest one (edge flag `bridge`) when closer than `bridgeMax`, otherwise dropped, so the graph is connected.
 * Output `roads` = { verts:[[x,z]], edges:[{ a, b, cls:'main'|'lane', w, bridge? }], gates:[], market:null }
 */
import { defineNode, num } from '../../core/define.js';
import { T } from '../../core/types.js';
import { majorAt, waterAt } from './tensorField.js';
import { segX, dist } from '../../lib/citygeo.js';
import RC from '../../../lib/roadClasses.json' with { type: 'json' };

class Hash {
 constructor(c) {
  this.c = c;
  this.m = new Map();
 }
 key(x, z) {
  return Math.floor(x / this.c) * 73856093 ^ Math.floor(z / this.c) * 19349663;
 }
 add(x, z, id) {
  const k = this.key(x, z);
  let a = this.m.get(k);
  if (!a) this.m.set(k, a = []);
  a.push([x, z, id]);
 }
 near(x, z, r, skip) {
  const c = this.c;
  const n = Math.ceil(r / c);
  for (let u = -n; u <= n; u++) {
   for (let v = -n; v <= n; v++) {
    const a = this.m.get(this.key(x + u * c, z + v * c));
    if (!a) continue;
    for (const q of a) if (q[2] !== skip && Math.hypot(q[0] - x, q[1] - z) < r) return true;
   }
  }
  return false;
 }
}

const rdp = (p, e) => {
 if (p.length < 3) return p;
 let bi = 0;
 let bd = 0;
 const a = p[0];
 const b = p[p.length - 1];
 const dx = b[0] - a[0];
 const dz = b[1] - a[1];
 const l = Math.hypot(dx, dz) || 1e-9;
 for (let k = 1; k < p.length - 1; k++) {
  const d = Math.abs((p[k][0] - a[0]) * dz - (p[k][1] - a[1]) * dx) / l;
  if (d > bd) {
   bd = d;
   bi = k;
  }
 }
 if (bd <= e) return [a, b];
 return rdp(p.slice(0, bi + 1), e).slice(0, -1).concat(rdp(p.slice(bi), e));
};

export default defineNode({
 id: 'city.streamlines',
 title: 'Streamlines',
 domain: 'city',
 version: 1,
 cost: 'slow',
 inputs: {
  tensor: T.Any,
  dsepMajor: num(70, { min: 20, max: 300, unit: 'm' }),
  dsepMinor: num(35, { min: 10, max: 150, unit: 'm' }),
  dtestRatio: num(0.5, { min: 0.2, max: 0.9 }),
  step: num(4, { min: 1, max: 12, unit: 'm' }),
  join: num(15, { min: 0, max: 60, unit: 'm' }),
  bridgeMax: num(90, { min: 0, max: 300, unit: 'm' }),
  widthMain: num(RC.grown.main, { min: 3, max: 20, unit: 'm' }),
  widthMinor: num(RC.grown.lane, { min: 2, max: 12, unit: 'm' })
 },
 outputs: { roads: T.Any },
 run(i, ctx) {
  const t = i.tensor;
  const empty = { roads: { verts: [], edges: [], gates: [], market: null } };
  if (!t || !t.A) return empty;
  const rng = ctx.rng;
  const x1 = t.x0 + t.n * t.cell;
  const z1 = t.z0 + t.n * t.cell;
  const inb = (x, z) => x > t.x0 + 1 && z > t.z0 + 1 && x < x1 - 1 && z < z1 - 1;
  const h = i.step;
  const lines = [];
  const dirAt = (x, z, minor, ref) => {
   const m = majorAt(t, x, z);
   let dx = minor ? -m[1] : m[0];
   let dz = minor ? m[0] : m[1];
   if (ref && dx * ref[0] + dz * ref[1] < 0) {
    dx = -dx;
    dz = -dz;
   }
   return [dx, dz];
  };
  const trace = (sx, sz, sign, minor, hash, dtest, id, maxN) => {
   const pts = [];
   let x = sx;
   let z = sz;
   let ref = dirAt(x, z, minor, null);
   ref = [ref[0] * sign, ref[1] * sign];
   for (let n = 0; n < maxN; n++) {
    const k1 = dirAt(x, z, minor, ref);
    const k2 = dirAt(x + k1[0] * h / 2, z + k1[1] * h / 2, minor, k1);
    const k3 = dirAt(x + k2[0] * h / 2, z + k2[1] * h / 2, minor, k1);
    const k4 = dirAt(x + k3[0] * h, z + k3[1] * h, minor, k1);
    const dx = (k1[0] + 2 * k2[0] + 2 * k3[0] + k4[0]) / 6;
    const dz = (k1[1] + 2 * k2[1] + 2 * k3[1] + k4[1]) / 6;
    const l = Math.hypot(dx, dz) || 1;
    x += dx / l * h;
    z += dz / l * h;
    ref = [dx / l, dz / l];
    if (!inb(x, z) || waterAt(t, x, z) || hash.near(x, z, dtest, -1)) break;
    pts.push([x, z]);
   }
   return pts;
  };
  const run = (minor, dsep) => {
   const hash = new Hash(Math.max(2, dsep * i.dtestRatio));
   const dtest = dsep * i.dtestRatio;
   const maxN = Math.ceil(2 * (t.n * t.cell) / h);
   const seeds = [];
   for (let z = t.z0 + dsep / 2; z < z1; z += dsep) for (let x = t.x0 + dsep / 2; x < x1; x += dsep) seeds.push([x + (rng() - 0.5) * dsep * 0.6, z + (rng() - 0.5) * dsep * 0.6]);
   for (let k = seeds.length - 1; k > 0; k--) {
    const j = Math.floor(rng() * (k + 1));
    [seeds[k], seeds[j]] = [seeds[j], seeds[k]];
   }
   const mine = [];
   for (const [sx, sz] of seeds) {
    if (!inb(sx, sz) || waterAt(t, sx, sz) || hash.near(sx, sz, dsep * 0.9, -1)) continue;
    const f = trace(sx, sz, 1, minor, hash, dtest, mine.length, maxN);
    const b = trace(sx, sz, -1, minor, hash, dtest, mine.length, maxN);
    const pts = b.reverse().concat([[sx, sz]], f);
    let len = 0;
    for (let k = 1; k < pts.length; k++) len += dist(pts[k - 1], pts[k]);
    if (len < dsep * 0.8) continue;
    const id = mine.length;
    for (const q of pts) hash.add(q[0], q[1], id);
    mine.push({ pts, cls: minor ? 'lane' : 'main' });
   }
   return mine;
  };
  lines.push(...run(false, i.dsepMajor));
  lines.push(...run(true, i.dsepMinor));
  for (const l of lines) l.pts = rdp(l.pts, 0.6);
  /* join dangling ends to the nearest other line */
  if (i.join > 0) {
   for (const l of lines) {
    for (const end of [0, 1]) {
     const p = end ? l.pts[l.pts.length - 1] : l.pts[0];
     const q = end ? l.pts[l.pts.length - 2] : l.pts[1];
     if (!q) continue;
     let best = null;
     let bd = i.join;
     for (const o of lines) {
      if (o === l) continue;
      for (let k = 0; k + 1 < o.pts.length; k++) {
       const a = o.pts[k];
       const b = o.pts[k + 1];
       const dx = b[0] - a[0];
       const dz = b[1] - a[1];
       const ll = dx * dx + dz * dz || 1e-9;
       const u = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / ll));
       const c = [a[0] + dx * u, a[1] + dz * u];
       const d = dist(p, c);
       /* only extend forward (the end heads towards the target) */
       const fw = (c[0] - p[0]) * (p[0] - q[0]) + (c[1] - p[1]) * (p[1] - q[1]);
       if (d < bd && fw > 0 && !waterAt(t, c[0], c[1])) {
        bd = d;
        best = c;
       }
      }
     }
     if (best) {
      /* overshoot a little so the end really crosses the other line */
      const L = dist(p, best) || 1;
      const ov = [best[0] + (best[0] - p[0]) / L * 0.6, best[1] + (best[1] - p[1]) / L * 0.6];
      if (end) l.pts.push(ov);
      else l.pts.unshift(ov);
     }
    }
   }
  }
  /* crossings -> graph */
  const segs = [];
  lines.forEach((l, li) => {
   for (let k = 0; k + 1 < l.pts.length; k++) segs.push([li, k]);
  });
  const cut = lines.map(l => l.pts.map(() => []));
  const gh = new Map();
  const gc = 40;
  const keyOf = (u, v) => u * 100003 + v;
  segs.forEach(([li, k], si) => {
   const a = lines[li].pts[k];
   const b = lines[li].pts[k + 1];
   const x0 = Math.floor(Math.min(a[0], b[0]) / gc);
   const x1c = Math.floor(Math.max(a[0], b[0]) / gc);
   const z0 = Math.floor(Math.min(a[1], b[1]) / gc);
   const z1c = Math.floor(Math.max(a[1], b[1]) / gc);
   for (let u = x0; u <= x1c; u++) for (let v = z0; v <= z1c; v++) {
    const kk = keyOf(u, v);
    if (!gh.has(kk)) gh.set(kk, []);
    gh.get(kk).push(si);
   }
  });
  const done = new Set();
  for (const list of gh.values()) {
   for (let p = 0; p < list.length; p++) {
    for (let q = p + 1; q < list.length; q++) {
     const s1 = segs[list[p]];
     const s2 = segs[list[q]];
     if (s1[0] === s2[0]) continue;
     const pk = list[p] * 1000003 + list[q];
     if (done.has(pk)) continue;
     done.add(pk);
     const X = segX(lines[s1[0]].pts[s1[1]], lines[s1[0]].pts[s1[1] + 1], lines[s2[0]].pts[s2[1]], lines[s2[0]].pts[s2[1] + 1]);
     if (!X) continue;
     cut[s1[0]][s1[1]].push({ t: X[2], x: X[0], z: X[1] });
     cut[s2[0]][s2[1]].push({ t: X[3], x: X[0], z: X[1] });
    }
   }
  }
  const verts = [];
  const vmap = new Map();
  const vid = (x, z) => {
   const key = Math.round(x * 2) + ',' + Math.round(z * 2);
   let id = vmap.get(key);
   if (id === undefined) {
    id = verts.length;
    vmap.set(key, id);
    verts.push([x, z]);
   }
   return id;
  };
  const W = { main: i.widthMain, lane: i.widthMinor };
  const edgeMap = new Map();
  lines.forEach((l, li) => {
   let prev = vid(l.pts[0][0], l.pts[0][1]);
   for (let k = 0; k + 1 < l.pts.length; k++) {
    const cs = cut[li][k].sort((p, q) => p.t - q.t);
    for (const c of cs) {
     const v = vid(c.x, c.z);
     if (v !== prev) edgeMap.set(Math.min(v, prev) * 1048576 + Math.max(v, prev), { a: Math.min(v, prev), b: Math.max(v, prev), cls: l.cls, w: W[l.cls] });
     prev = v;
    }
    const v = vid(l.pts[k + 1][0], l.pts[k + 1][1]);
    if (v !== prev) edgeMap.set(Math.min(v, prev) * 1048576 + Math.max(v, prev), { a: Math.min(v, prev), b: Math.max(v, prev), cls: l.cls, w: W[l.cls] });
    prev = v;
   }
  });
  let edges = [...edgeMap.values()];
  return { roads: connect(verts, edges, i.bridgeMax, Math.min(i.dsepMinor, 30)) };
 }
});

/* keep the largest component; bridge nearby components to it, drop the rest. Also drops unused vertices. Exported for roadGrowth. */
export function connect(verts, edges, bridgeMax, minLen) {
 const par = verts.map((_, k) => k);
 const f = x => {
  while (par[x] !== x) {
   par[x] = par[par[x]];
   x = par[x];
  }
  return x;
 };
 for (const e of edges) par[f(e.a)] = f(e.b);
 const used = new Set();
 for (const e of edges) {
  used.add(e.a);
  used.add(e.b);
 }
 const len = new Map();
 for (const e of edges) len.set(f(e.a), (len.get(f(e.a)) || 0) + dist(verts[e.a], verts[e.b]));
 let root = -1;
 let bl = 0;
 for (const [r, l] of len) if (l > bl) {
  bl = l;
  root = r;
 }
 const out = edges.filter(e => f(e.a) === root);
 const main = [...used].filter(v => f(v) === root);
 const comps = [...len.keys()].filter(r => r !== root && len.get(r) >= minLen).sort((a, b) => len.get(b) - len.get(a));
 const net = main.slice();
 for (const r of comps) {
  let bd = bridgeMax;
  let pair = null;
  const mine = [...used].filter(v => f(v) === r);
  for (const a of mine) for (const b of net) {
   const d = dist(verts[a], verts[b]);
   if (d < bd) {
    bd = d;
    pair = [a, b];
   }
  }
  if (!pair) continue;
  out.push({ a: Math.min(pair[0], pair[1]), b: Math.max(pair[0], pair[1]), cls: 'main', w: RC.bridge, bridge: true });
  for (const e of edges) if (f(e.a) === r) out.push(e);
  net.push(...mine);
 }
 /* compact vertices */
 const re = new Map();
 const V = [];
 const E = out.map(e => {
  for (const v of [e.a, e.b]) if (!re.has(v)) {
   re.set(v, V.length);
   V.push(verts[v]);
  }
  const o = { ...e, a: re.get(e.a), b: re.get(e.b) };
  return o;
 });
 return { verts: V, edges: E, gates: [], market: null };
}
