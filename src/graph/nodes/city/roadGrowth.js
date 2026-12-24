/*
 * city.roadGrowth - priority-queue road growth with local constraints (phase 2a), the alternative to tensor streamlines.
 * Ported in logic from t-mw/citygen src/city-gen/generate.ts (MIT, https://github.com/t-mw/citygen; Parish & Mueller 2001, "Procedural Modeling of Cities"):
 * segments sit in a queue ordered by delay; each accepted segment spawns a continuation and (with probability) perpendicular branches;
 * localConstraints cuts a candidate at the first crossing (and splits the crossed road), snaps it to a nearby vertex or road, and rejects it in
 * water or on steep ground. Narrow water (<= `bridge` m) is crossed by a bridge edge. If a `tensor` is linked the growth follows its direction field.
 * Output `roads` = { verts, edges:[{ a, b, cls, w, bridge? }], gates:[], market:null }   (always one connected component)
 */
import { defineNode, num, int } from '../../core/define.js';
import { T } from '../../core/types.js';
import { fs, isField, segX, segDist, dist } from '../../lib/citygeo.js';
import { majorAt } from './tensorField.js';
import RC from '../../../lib/roadClasses.json' with { type: 'json' };

class Q {
 constructor() {
  this.a = [];
 }
 get size() { return this.a.length; }
 push(t, v) {
  const a = this.a;
  a.push([t, v]);
  let i = a.length - 1;
  while (i > 0) {
   const p = (i - 1) >> 1;
   if (a[p][0] <= a[i][0]) break;
   [a[p], a[i]] = [a[i], a[p]];
   i = p;
  }
 }
 pop() {
  const a = this.a;
  const top = a[0];
  const last = a.pop();
  if (a.length) {
   a[0] = last;
   let i = 0;
   for (;;) {
    let c = 2 * i + 1;
    if (c >= a.length) break;
    if (c + 1 < a.length && a[c + 1][0] < a[c][0]) c++;
    if (a[c][0] >= a[i][0]) break;
    [a[c], a[i]] = [a[i], a[c]];
    i = c;
   }
  }
  return top[1];
 }
}

export default defineNode({
 id: 'city.roadGrowth',
 title: 'Road Growth',
 domain: 'city',
 version: 1,
 cost: 'slow',
 inputs: {
  height: T.Field,
  river: T.Field,
  tensor: T.Any,
  cx: num(0, { min: -2000, max: 2000, unit: 'm' }),
  cz: num(0, { min: -2000, max: 2000, unit: 'm' }),
  size: num(400, { min: 100, max: 1500, unit: 'm' }),
  angle: num(15, { min: -90, max: 90, unit: '°' }),
  seg: num(24, { min: 10, max: 80, unit: 'm' }),
  branch: num(0.45, { min: 0, max: 1 }),
  maxSegs: int(500, { min: 8, max: 2000 }),
  snap: num(9, { min: 2, max: 30, unit: 'm' }),
  maxSlope: num(0.35, { min: 0.05, max: 1.5 }),
  bridge: num(60, { min: 0, max: 200, unit: 'm' })
 },
 outputs: { roads: T.Any },
 run(i, ctx) {
  const rng = ctx.rng;
  const half = i.size / 2;
  const V = [];
  const E = [];
  const hasR = isField(i.river);
  const wet = (x, z) => hasR && fs(i.river, x, z) > 0.5;
  const inb = (x, z) => Math.abs(x - i.cx) < half && Math.abs(z - i.cz) < half;
  const pop = (x, z) => Math.exp(-((x - i.cx) ** 2 + (z - i.cz) ** 2) / (2 * (i.size / 2.6) ** 2));
  const addV = (x, z) => V.push([x, z]) - 1;
  const addE = (a, b, cls, bridge) => E.push({ a: Math.min(a, b), b: Math.max(a, b), cls, w: cls === 'main' ? RC.grown.main : RC.grown.lane, bridge: !!bridge });
  const split = (ei, x, z) => {
   const e = E[ei];
   const m = addV(x, z);
   const old = { ...e };
   E[ei] = { ...old, a: Math.min(old.a, m), b: Math.max(old.a, m) };
   E.push({ ...old, a: Math.min(m, old.b), b: Math.max(m, old.b) });
   return m;
  };
  const dirTo = (x, z, d) => {
   const t = i.tensor;
   if (!t || !t.A) return d;
   const m = majorAt(t, x, z);
   const cands = [[m[0], m[1]], [-m[0], -m[1]], [-m[1], m[0]], [m[1], -m[0]]];
   let best = cands[0];
   let bs = -2;
   for (const c of cands) {
    const s = c[0] * d[0] + c[1] * d[1];
    if (s > bs) {
     bs = s;
     best = c;
    }
   }
   return best;
  };
  const rot = (d, a) => [d[0] * Math.cos(a) - d[1] * Math.sin(a), d[0] * Math.sin(a) + d[1] * Math.cos(a)];
  const q = new Q();
  const a0 = i.angle * Math.PI / 180;
  const root = addV(i.cx, i.cz);
  for (let k = 0; k < 4; k++) q.push(0, { t: 0, from: root, d: [Math.cos(a0 + k * Math.PI / 2), Math.sin(a0 + k * Math.PI / 2)], cls: 'main' });
  let count = 0;
  let guard = 0;
  while (q.size && count < i.maxSegs && guard++ < i.maxSegs * 8) {
   const s = q.pop();
   const p = V[s.from];
   let d = dirTo(p[0], p[1], s.d);
   /* up to 3 tries with a small turn */
   let placed = null;
   for (let tr = 0; tr < 3 && !placed; tr++) {
    const dd = tr === 0 ? d : rot(d, (tr === 1 ? 1 : -1) * (0.25 + rng() * 0.25));
    const len = i.seg * (0.8 + rng() * 0.4);
    let ex = p[0] + dd[0] * len;
    let ez = p[1] + dd[1] * len;
    let bridge = false;
    if (!inb(ex, ez)) continue;
    /* water anywhere along the segment (not just its end point) needs a bridge */
    let wetSeg = wet(ex, ez);
    for (let k = 1; hasR && !wetSeg && k * 3 < len; k++) wetSeg = wet(p[0] + dd[0] * k * 3, p[1] + dd[1] * k * 3);
    if (wetSeg && !wet(ex, ez)) bridge = true;
    else if (wetSeg) {
     let found = false;
     for (let k = 1; k <= 12 && !found; k++) {
      const bx = p[0] + dd[0] * (len + k * 5);
      const bz = p[1] + dd[1] * (len + k * 5);
      if (k * 5 + len > i.bridge + len) break;
      if (inb(bx, bz) && !wet(bx, bz)) {
       ex = bx;
       ez = bz;
       found = true;
      }
     }
     if (!found) continue;
     bridge = true;
    }
    if (Math.abs(fs(i.height, ex, ez) - fs(i.height, p[0], p[1])) / Math.max(dist(p, [ex, ez]), 1) > i.maxSlope) continue;
    /* first crossing */
    let hit = null;
    let ht = 2;
    E.forEach((e, ei) => {
     if (e.a === s.from || e.b === s.from || e.bridge) return;
     const X = segX(p, [ex, ez], V[e.a], V[e.b]);
     if (X && X[2] < ht && X[2] > 0.02) {
      ht = X[2];
      hit = { ei, x: X[0], z: X[1] };
     }
    });
    if (hit && !bridge) {
     const m = split(hit.ei, hit.x, hit.z);
     addE(s.from, m, s.cls, false);
     placed = { end: m, stop: true };
     break;
    }
    /* snap to a close vertex or road */
    let sv = -1;
    let sd = i.snap;
    V.forEach((v, vi) => {
     if (vi === s.from) return;
     const dd2 = dist(v, [ex, ez]);
     if (dd2 < sd) {
      sd = dd2;
      sv = vi;
     }
    });
    if (sv >= 0 && !bridge) {
     if (E.some(e => e.a === Math.min(s.from, sv) && e.b === Math.max(s.from, sv))) continue;
     addE(s.from, sv, s.cls, false);
     placed = { end: sv, stop: true };
     break;
    }
    let se = -1;
    let sed = i.snap * 0.8;
    E.forEach((e, ei) => {
     if (e.a === s.from || e.b === s.from || e.bridge) return;
     const dd2 = segDist([ex, ez], V[e.a], V[e.b]);
     if (dd2 < sed) {
      sed = dd2;
      se = ei;
     }
    });
    if (se >= 0 && !bridge) {
     const e = E[se];
     const A = V[e.a];
     const B = V[e.b];
     const dx = B[0] - A[0];
     const dz = B[1] - A[1];
     const u = Math.max(0.05, Math.min(0.95, ((ex - A[0]) * dx + (ez - A[1]) * dz) / (dx * dx + dz * dz || 1)));
     const m = split(se, A[0] + dx * u, A[1] + dz * u);
     addE(s.from, m, s.cls, false);
     placed = { end: m, stop: true };
     break;
    }
    const nv = addV(ex, ez);
    addE(s.from, nv, s.cls, bridge);
    placed = { end: nv, stop: false, d: dd };
   }
   if (!placed) continue;
   count++;
   if (placed.stop) continue;
   const e = V[placed.end];
   const pp = pop(e[0], e[1]);
   if (rng() < 0.55 + pp * 0.45) q.push(s.t + 1, { t: s.t + 1, from: placed.end, d: rot(placed.d, (rng() - 0.5) * 0.3), cls: s.cls });
   if (rng() < i.branch * (0.3 + pp)) {
    const sign = rng() < 0.5 ? -1 : 1;
    const tb = s.t + 5 + rng() * 4;
    q.push(tb, { t: tb, from: placed.end, d: rot(placed.d, sign * Math.PI / 2), cls: 'lane' });
    if (rng() < 0.4) q.push(tb + 1, { t: tb + 1, from: placed.end, d: rot(placed.d, -sign * Math.PI / 2), cls: 'lane' });
   }
  }
  const edges = E.filter(e => e.a !== e.b);
  return { roads: { verts: V.map(v => [v[0], v[1]]), edges, gates: [], market: null } };
 }
});
