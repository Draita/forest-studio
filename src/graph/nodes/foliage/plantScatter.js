/* foliage.plantScatter - where the ground plants poke through the snow: the placement loop of features/plants.js lifePlants as a pure node.
   Per 3 m cell (seeded by the cell index, so stable) five draws try a grass tuft (x2), a bracken frond, a bramble and a young spruce; the density map (dead grass in the open, bracken and bramble at
   forest edges, spruces around big spruces), trunks, water and the snow depth decide, deeper snow sinks the plant to its tips. Cells within `radius` of the view centre (and not behind it) only: the plants are a view-dependent layer.
   Inputs   stands     Points of the trees, attrs r (crown, row index 2), h (row index 3), con (1 conifer); density comes from them as in nature.js
            obstacles  Points, scale = radius (trunks, props)
            height / snowDepth / wet   Fields (ground, snow depth in m, water where > 0)
   Outputs  grass, fern, bramble, spruce   Points: P on the ground (already sunk), rot = yaw, scale, attrs variant, tiltX, tiltZ (radians, XYZ euler with the yaw)
   Not modelled: the shared ground reserve of the tracks / wells builders (R_.dens / R_.put), which the ground nodes own. */
import { defineNode, num, int } from '../../core/define.js';
import { T, makePoints } from '../../core/types.js';
import { mul, sstep } from '../../../lib/util.js';
import { isUnset } from '../../lib/fields.js';

const VARIANTS = { g: 6, f: 4, b: 3, s: 3 };
const RATES = [['g', 0.55], ['g', 0.55], ['f', 0.35], ['b', 0.2], ['s', 0.2]];
const SINK = { g: (dp) => Math.min(0.25, dp * 0.6), f: dp => Math.min(0.35, dp * 0.7), b: dp => Math.min(0.2, dp * 0.5) };

/* spatial hash over rows [x, z, ...]: q(x, z, f) visits the rows in the 3x3 cells around (x, z) (nature.js hashQ) */
const hashQ = (L, c) => {
 const m = new Map();
 for (const t of L) {
  const k = Math.floor(t[0] / c) * 7919 + Math.floor(t[1] / c);
  (m.get(k) ?? m.set(k, []).get(k)).push(t);
 }
 return (x, z, f) => {
  const i = Math.floor(x / c);
  const j = Math.floor(z / c);
  for (let a = i - 1; a <= i + 1; a++) for (let b = j - 1; b <= j + 1; b++) m.get(a * 7919 + b)?.forEach(f);
 };
};

/* the placement itself, on plain functions: ground(x, z) = height, depth(x, z), wet(x, z) -> bool, rows TR = [x, z, r, h, con], O = [x, z, radius] */
export function plantCells({ TR, O, ground, depth, wet, amt, seed, view }) {
 const tq = hashQ(TR, 12);
 const rho = (x, z) => {
  let s = 0;
  tq(x, z, t => {
   const d2 = (x - t[0]) ** 2 + (z - t[1]) ** 2;
   if (d2 < 144) s += Math.exp(-d2 / 25) * Math.min(1.5, 0.4 + t[2] / 3);
  });
  return s;
 };
 const big = hashQ(TR.filter(t => t[4] && t[3] > 6), 12);
 const ob = hashQ(O, 8);
 const { cx, cz, fx, fz, R } = view;
 const CS = 3;
 const out = { g: [], f: [], b: [], s: [] };
 for (let iz = Math.floor((cz - R) / CS); iz <= (cz + R) / CS; iz++)
  for (let ix = Math.floor((cx - R) / CS); ix <= (cx + R) / CS; ix++) {
   const dx = ix * CS - cx;
   const dz = iz * CS - cz;
   if (dx * dx + dz * dz > R * R || dx * fx + dz * fz < -8) continue;
   const r = mul(((ix * 73856093) ^ (iz * 19349663) ^ (seed * 83492791)) | 0);
   for (const [k, rate] of RATES) {
    const x = (ix + r()) * CS;
    const z = (iz + r()) * CS;
    const u = r();
    const ry = r() * 6.283;
    const sc = 0.75 + r() * 0.5;
    const vi = (r() * VARIANTS[k]) | 0;
    if (u > 0.95 * amt) continue;
    const rh = rho(x, z);
    let d;
    if (k === 'g') d = 1 - sstep(0.1, 1, rh);
    else if (k === 's') {
     let y = 0;
     big(x, z, t => {
      const dd = Math.hypot(x - t[0], z - t[1]);
      if (dd > t[2]) y += Math.exp(-(((dd - t[2] * 1.8) / (t[2] * 0.8)) ** 2));
     });
     d = Math.min(1, y);
    } else d = sstep(0.08, 0.5, rh) * (1 - sstep(1, 2.2, rh));
    if (u > d * rate * amt || wet(x, z)) continue;
    let hit = 0;
    ob(x, z, t => (hit ||= Math.hypot(x - t[0], z - t[1]) < t[2] + 0.2));
    if (hit) continue;
    const dp = depth(x, z);
    const sink = k === 's' ? Math.min(0.7 * 1.2 * sc, 0.2 + dp * 1.5) : SINK[k](dp);
    out[k].push({ x, y: ground(x, z) - sink, z, ry, sc, vi, tx: (r() - 0.5) * 0.15, tz: (r() - 0.5) * 0.15 });
   }
  }
 return out;
}

const toPoints = L => {
 const p = makePoints(L.length);
 const variant = new Uint8Array(L.length);
 const tiltX = new Float32Array(L.length);
 const tiltZ = new Float32Array(L.length);
 L.forEach((q, k) => {
  p.P[3 * k] = q.x;
  p.P[3 * k + 1] = q.y;
  p.P[3 * k + 2] = q.z;
  p.N[3 * k + 1] = 1;
  p.rot[k] = q.ry;
  p.scale[k] = q.sc;
  p.id[k] = k;
  variant[k] = q.vi;
  tiltX[k] = q.tx;
  tiltZ[k] = q.tz;
 });
 p.attrs.variant = variant;
 p.attrs.tiltX = tiltX;
 p.attrs.tiltZ = tiltZ;
 return p;
};
const rows = (p, ...names) => {
 const a = names.map(n => p.attrs?.[n]);
 return Array.from({ length: p.n }, (_, k) => [p.P[3 * k], p.P[3 * k + 2], ...a.map((v, i) => (v ? v[k] : i === 0 ? p.scale[k] : 0))]);
};

export default defineNode({
 id: 'foliage.plantScatter',
 title: 'Plant Scatter',
 domain: 'foliage',
 version: 1,
 cost: 'view',
 inputs: {
  stands: T.Points,
  obstacles: T.Points,
  height: T.Field,
  snowDepth: T.Field,
  wet: T.Field,
  amount: num(1, { min: 0, max: 2 }),
  snow: num(0.5, { min: 0, max: 1 }),
  seed: int(3, { min: 0, max: 999999 }),
  viewX: num(0, { min: -450, max: 450 }),
  viewZ: num(0, { min: -450, max: 450 }),
  dirX: num(0, { min: -1, max: 1 }),
  dirZ: num(0, { min: -1, max: 1 }),
  radius: num(60, { min: 3, max: 450 })
 },
 outputs: { grass: T.Points, fern: T.Points, bramble: T.Points, spruce: T.Points },
 run(i, ctx) {
  const f = (F, d) => (isUnset(F) ? () => d : (x, z) => F.sample(x, z));
  const TR = rows(i.stands, 'r', 'h', 'con').map(t => [t[0], t[1], t[2], t[3], t[4]]);
  const O = rows(i.obstacles, 'scale');
  const wet = f(i.wet, 0);
  const o = plantCells({ TR, O, ground: f(i.height, 0), depth: f(i.snowDepth, 0), wet: (x, z) => wet(x, z) > 0, amt: i.amount, seed: i.seed, view: { cx: i.viewX, cz: i.viewZ, fx: i.dirX, fz: i.dirZ, R: i.radius } });
  ctx.budget.take(o.g.length + o.f.length + o.b.length + o.s.length);
  return { grass: toPoints(o.g), fern: toPoints(o.f), bramble: toPoints(o.b), spruce: toPoints(o.s) };
 }
});
