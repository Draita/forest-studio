/*
 * ground/logs - fallen logs and stumps around a stand of trees, as Points (rot = lie direction, scale = size, attr length = log length m).
 * Logs fall away from the stand centre, taken from its outer trees; stumps stand among the trees. Each placement tries up to 6 spots and needs
 * density >= a random draw, clear room (trunkDist), gentle ground (slope) and no overlap with earlier logs. Rules after gen/floor.js buildFloor.
 * The occupancy output marks the ground the logs claim so plants (ground.layerStack, foliage) can keep clear of it.
 */
import { defineNode, num, enumOf } from '../../core/define.js';
import { T, makePoints } from '../../core/types.js';
import { Hash2 } from '../../lib/points.js';
import { makeLike, clamp, isUnset } from '../../lib/fields.js';

export default defineNode({
 id: 'ground.logs',
 title: 'Logs and Stumps',
 domain: 'ground',
 version: 1,
 cost: 'fast',
 inputs: {
  trees: T.Points,
  density: T.Field,
  slope: T.Field,
  trunkDist: T.Field,
  kind: enumOf(['log', 'stump'], 'log'),
  amount: num(1, { min: 0, max: 3 }),
  heightPerScale: num(25, { min: 5, max: 50, unit: 'm' }),
  logLength: num(4, { min: 1, max: 12, unit: 'm' })
 },
 outputs: { points: T.Points, occupancy: T.Field },
 examples: [{
  params: { amount: 3 },
  inputs: { trees: T.Points.random(() => 0.5, 20) },
  expect: o => o.points.n <= 8 || 'at most 8 per stand'
 }],
 run(i, ctx) {
  const p = i.trees;
  const n = p.n;
  const rows = [];
  const H = k => p.scale[k] * i.heightPerScale;
  const trunk = k => H(k) / 60;
  if (n) {
   let cx = 0;
   let cz = 0;
   let mh = 0;
   for (let k = 0; k < n; k++) {
    cx += p.P[3 * k] / n;
    cz += p.P[3 * k + 2] / n;
    mh += H(k) / n;
   }
   const r = ctx.rng;
   const put = new Hash2(4);
   const discs = [];
   const free = (x, z, rad) => {
    let ok = true;
    put.near(x, z, rad + 2, q => {
     const o = discs[q];
     if (Math.hypot(x - o[0], z - o[1]) < rad + o[2]) ok = false;
     return ok;
    });
    return ok;
   };
   const take = (x, z, rad) => {
    discs.push([x, z, rad]);
    put.add(discs.length - 1, x, z);
   };
   const dens = (x, z) => isUnset(i.density) ? 1 : i.density.sample(x, z);
   const near = (x, z) => isUnset(i.trunkDist) ? 1e9 : i.trunkDist.sample(x, z);
   const slope = (x, z) => isUnset(i.slope) ? 0 : i.slope.sample(x, z);
   const outer = () => {
    let b = (r() * n) | 0;
    for (let t = 0; t < 4; t++) {
     const c = (r() * n) | 0;
     if (Math.hypot(p.P[3 * c] - cx, p.P[3 * c + 2] - cz) > Math.hypot(p.P[3 * b] - cx, p.P[3 * b + 2] - cz)) b = c;
    }
    return b;
   };
   const N = i.kind === 'log' ? Math.min(8, Math.floor(i.amount * (0.4 + 0.4 * Math.sqrt(n)) + r())) : Math.min(8, Math.floor(i.amount * (0.15 + n / 30) + r()));
   for (let c = 0; c < N; c++) {
    for (let tr = 0; tr < 6; tr++) {
     const t = i.kind === 'log' ? outer() : (r() * n) | 0;
     const tx = p.P[3 * t];
     const tz = p.P[3 * t + 2];
     if (i.kind === 'log') {
      const s = clamp(mh / 13, 0.5, 2.2) * (0.75 + r() * 0.5);
      const L = i.logLength * s;
      const away = Math.atan2(tz - cz, tx - cx) + (r() - 0.5) * (n < 3 ? 6.283 : 1.3);
      const dx = Math.cos(away);
      const dz = Math.sin(away);
      const D = trunk(t) + L / 2 + 0.1 + r() * H(t) * 0.2;
      const x = tx + dx * D;
      const z = tz + dz * D;
      if (dens(x, z) < r()) continue;
      const pts = [-0.5, -0.25, 0, 0.25, 0.5].map(f => [x + dx * L * f, z + dz * L * f]);
      if (pts.some(q => near(q[0], q[1]) < 0.12 || slope(q[0], q[1]) > 0.8)) continue;
      const rad = 0.35 + 0.25 * s;
      if (!pts.every(q => free(q[0], q[1], rad))) continue;
      pts.forEach(q => take(q[0], q[1], rad));
      rows.push([x, z, away, s, L]);
     } else {
      const a = r() * 6.283;
      const s = clamp(mh / 14, 0.55, 1.7) * (0.8 + r() * 0.5);
      const D = trunk(t) + 0.9 + r() * (1.5 + H(t) * 0.15);
      const x = tx + Math.cos(a) * D;
      const z = tz + Math.sin(a) * D;
      if (dens(x, z) < r() || near(x, z) < 0.5 * s) continue;
      if (!free(x, z, 0.4 + 0.3 * s)) continue;
      take(x, z, 0.4 + 0.3 * s);
      rows.push([x, z, r() * 6.283, s, 0.6 * s]);
     }
     break;
    }
   }
  }
  const m = ctx.budget.take(rows.length);
  const o = makePoints(m);
  const len = new Float32Array(m);
  for (let k = 0; k < m; k++) {
   o.P.set([rows[k][0], 0, rows[k][1]], 3 * k);
   o.N[3 * k + 1] = 1;
   o.rot[k] = rows[k][2];
   o.scale[k] = rows[k][3];
   o.id[k] = k;
   len[k] = rows[k][4];
  }
  o.attrs = { length: len };
  const occ = makeLike(i.density, 100, 25);
  for (let k = 0; k < m; k++) {
   const L = len[k];
   const dx = Math.cos(o.rot[k]);
   const dz = Math.sin(o.rot[k]);
   for (const f of [-0.5, -0.25, 0, 0.25, 0.5]) {
    const x = o.P[3 * k] + dx * L * f;
    const z = o.P[3 * k + 2] + dz * L * f;
    const ix = Math.floor((x - occ.x0) / occ.cell);
    const iz = Math.floor((z - occ.z0) / occ.cell);
    occ.set(ix, iz, 1);
   }
  }
  occ.takeDirty();
  return { points: o, occupancy: occ };
 }
});
