/* forest.generate - the random forest of gen/forest.js as a pure node (replaces legacy.forest): a seed and a few options -> the scene state (applyState shape), the terrain patch it needs
   and the trees as instance Points per layer (species x tile, the layers the trees sink grows: one species group each).
   Same numbers as gen/forest.js forest(); the environment it reads comes from the graph: `height` (the carved terrain Field) and `river` (the river centre line, for the bank strip).
   Unlinked it reads a flat map without water. `layers` = [{ name, preset, species, seed, snow, well, leaves, width, depth, pos: [x, y, z], rot, points }]
   points: P = world x / ground y / z, scale = height factor k, rot = yaw, attrs { lean, bend, shape, sx, sy, sz }. Sink: sinks/forest.js. */
import { defineNode, num, int, enumOf } from '../../core/define.js';
import { T, makePoints } from '../../core/types.js';
import { asFn } from '../../lib/heightField.js';
import { isUnset } from '../../lib/fields.js';
import { forest, forestTerrain, FOREST_OPT, FOREST_AREAS, FOREST_TREES, SHAPES, SPECIES, SP, CROWN, MIXES, WEATHER, SUN } from '../../../gen/forest.js';

/* distance (m) from a point to the river's water edge (negative on the water), 99 beyond ~16 m; river = the Curves of terrain.riverCarve */
export const riverEnv = river => {
 const m = river && river.count ? river.offsets[1] : 0;
 if (m < 2) return { wd: () => 99, rpts: () => [] };
 const P = river.P;
 const R = river.radius;
 const nrm = river.attrs?.normal;
 const wd = (x, z) => {
  let bd = 99;
  for (let i = 0; i < m - 1; i++) {
   const ax = P[3 * i];
   const az = P[3 * i + 2];
   const dx = P[3 * i + 3] - ax;
   const dz = P[3 * i + 5] - az;
   const l2 = dx * dx + dz * dz;
   if (l2 < 1e-9) continue;
   const t = Math.min(1, Math.max(0, ((x - ax) * dx + (z - az) * dz) / l2));
   const d = Math.hypot(x - ax - dx * t, z - az - dz * t) - (R[i] + (R[i + 1] - R[i]) * t);
   if (d < bd) bd = d;
  }
  return bd;
 };
 const rpts = () => Array.from({ length: m }, (_, k) => [P[3 * k], P[3 * k + 2], nrm ? nrm[2 * k] : 0, nrm ? nrm[2 * k + 1] : 0, R[k]]);
 return { wd, rpts };
};

/* the trees of one layer entry of scene.objs as Points (pts rows: x, z, k, lean, yaw, bend, shape, sx, sy, sz, relative to the layer origin) */
export const layerPoints = (o, H) => {
 const [, p, pos] = o;
 const n = p.pts.length;
 const q = makePoints(n);
 const at = Object.fromEntries(['lean', 'bend', 'shape', 'sx', 'sy', 'sz'].map(k => [k, new Float32Array(n)]));
 p.pts.forEach((t, k) => {
  const x = pos[0] + t[0];
  const z = pos[2] + t[1];
  q.P[3 * k] = x;
  q.P[3 * k + 1] = H(x, z);
  q.P[3 * k + 2] = z;
  q.N[3 * k + 1] = 1;
  q.scale[k] = t[2];
  q.rot[k] = t[4];
  q.id[k] = k;
  at.lean[k] = t[3];
  at.bend[k] = t[5];
  at.shape[k] = t[6];
  at.sx[k] = t[7];
  at.sy[k] = t[8];
  at.sz[k] = t[9];
 });
 Object.assign(q.attrs, at);
 return q;
};

/* every tree of every layer as one Points set for the plants density: attrs r (crown radius), h (height), con (1 conifer). Estimated from the species table (crown = CROWN.generate x h: 0.17 conifer, 0.26 broadleaf):
   the editor's sink replaces it by the measured crowns of the grown trees (main.js userData.W). */
export const standPoints = layers => {
 const n = layers.reduce((s, L) => s + L.points.n, 0);
 const q = makePoints(n);
 const r = new Float32Array(n);
 const h = new Float32Array(n);
 const con = new Float32Array(n);
 let j = 0;
 for (const L of layers) {
  const sp = SP[L.species] ?? SP.spruce;
  const c = !L.species || SP[L.species]?.conifer ? 1 : 0;
  for (let k = 0; k < L.points.n; k++, j++) {
   q.P[3 * j] = L.points.P[3 * k];
   q.P[3 * j + 1] = L.points.P[3 * k + 1];
   q.P[3 * j + 2] = L.points.P[3 * k + 2];
   q.id[j] = j;
   q.scale[j] = L.points.scale[k];
   h[j] = sp.h * L.points.scale[k];
   r[j] = h[j] * (c ? CROWN.generate.conifer : CROWN.generate.broadleaf);
   con[j] = c;
  }
 }
 Object.assign(q.attrs, { r, h, con });
 return q;
};

export default defineNode({
 id: 'forest.generate',
 title: 'Forest',
 domain: 'forest',
 version: 1,
 cost: 'view',
 inputs: {
  height: T.Field,
  river: T.Curves,
  seed: int(1, { min: 0, max: 999999 }),
  area: int(FOREST_OPT.area, { min: FOREST_AREAS[0], max: FOREST_AREAS[FOREST_AREAS.length - 1] }),
  trees: int(FOREST_OPT.trees, { min: FOREST_TREES[0], max: FOREST_TREES[1] }),
  shape: enumOf(['random', ...SHAPES], FOREST_OPT.shape),
  water: enumOf(['none', 'river', 'lake', 'both'], FOREST_OPT.water),
  mix: enumOf(Object.keys(MIXES), FOREST_OPT.mix),
  snow: num(FOREST_OPT.snow, { min: 0, max: 1 }),
  clearings: num(FOREST_OPT.clearings, { min: 0, max: 1 }),
  riverW: num(FOREST_OPT.riverW, { min: 0, max: 14 }),
  frozen: enumOf(['auto', 'yes', 'no'], FOREST_OPT.frozen),
  weather: enumOf(['auto', ...Object.keys(WEATHER)], FOREST_OPT.weather),
  sun: enumOf(['auto', ...Object.keys(SUN)], FOREST_OPT.sun),
  wSpruce: int(0, { min: 0, max: 100 }),
  wBeech: int(0, { min: 0, max: 100 }),
  wHornbeam: int(0, { min: 0, max: 100 }),
  wBirch: int(0, { min: 0, max: 100 }),
  wAlder: int(0, { min: 0, max: 100 })
 },
 outputs: { scene: T.Any, terrain: T.Any, layers: T.Any, stands: T.Points },
 run(i) {
  const o = { area: i.area, trees: i.trees, shape: i.shape, water: i.water, mix: i.mix, snow: i.snow, clearings: i.clearings, riverW: i.riverW, frozen: i.frozen, weather: i.weather, sun: i.sun };
  if (i.mix === 'custom') o.weights = Object.fromEntries(SPECIES.map(k => [k, i['w' + k[0].toUpperCase() + k.slice(1)]]));
  const H = isUnset(i.height) ? () => 0 : asFn(i.height);
  const scene = forest(i.seed, o, { H, ...riverEnv(i.river) });
  const layers = scene.objs
   .filter(q => q[0] === 'trees')
   .map(q => {
    const p = q[1];
    return { name: p.name, preset: p.preset, species: SPECIES.find(k => p.name.toLowerCase().startsWith(k)) ?? '', seed: p.seed, snow: p.snow, well: p.well, leaves: p.leaves, width: p.width, depth: p.depth, pos: q[2].slice(), rot: q[3], points: layerPoints(q, H) };
   });
  return { scene, terrain: forestTerrain(i.seed, o), layers, stands: standPoints(layers) };
 }
});
