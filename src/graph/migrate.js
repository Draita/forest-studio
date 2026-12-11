/*
 * migrate.js - builds the world graph (graph JSON, see core/graph.js) from today's state.
 *
 * buildWorld(oldS = {}, opts = {}) -> graph JSON   the default world graph with every slider of S.terrain, S.sky, S.sun, S.fog, S.snowfall, S.nature and KIND.trees.p
 *                                                  set from oldS / opts (missing values = today's defaults, copied below from state.js DEF() and features/*.js)
 * migrateState(oldS, opts) = buildWorld            every saved state and built-in preset becomes a graph this way
 * buildWorldFine(oldS, opts) = buildWorld(oldS, { ...opts, fine: true })   the same world with the fine nodes of terrain / water / atmosphere / env instead of the legacy.* wrappers (same exposed sliders)
 * opts: { fine: true (see above), trees: KIND.trees.p overrides, objs: [[kind, p, pos, rotY, scale, name], ...] (scene objects; every 'trees' entry becomes a tree node; a Pine / Oak species also gets its group, see below), forest: { seed, ...FOREST_OPT options } (adds the legacy.forest options) }
 *
 * Wiring (socket names are the contract with the legacy.terrain / erosion / water / fog / snowfall / sky wrappers):
 *   terrain.terrain -> erosion.terrain -> water.terrain ; erosion.terrain -> forest.terrain
 *   forest.scene -> floor / tracks / wells / plants .stands ;  floor, tracks, wells, plants, weather, frost -> life ;  life -> windPlaster.life ;  fog.fog -> windPlaster.fog
 * Tree layers: layerN = the N-th trees entry of opts.objs, a legacy.tree node carrying the layer's settings. When the species has a group (lib/treeGroups.js: Pine for conifers, Oak for broadleaf) the group's nodes sit beside it as layerN.<node> (node.group = layerN, named after the layer),
 *   layerN.out.geometry -> layerN.tree, and the layer's size / variation / lean / twig + branch density / snow / bark / leaf colour are exposed with the group's own sliders. p.gp (node overrides) and p.grp (grow from the group) ride in the node's data / grp param.
 * Exposed (graph-level sliders) are the keys the panels edit today, so the lil-gui panel can be built from `exposed`.
 */
import { GRAPH_VERSION } from './core/graph.js';
import { LABEL } from './lib/legacyParams.js';
import { groupOf, groupParts, LAYER_EXPOSED } from './lib/treeGroups.js';

/* today's defaults (state.js DEF(), features/*.js defaults, main.js KIND.trees.p) */
export const WORLD_DEFAULTS = {
 terrain: { hills: 1.5, drifts: 0.8, tex: 1, scale: 0.01, seed: 3, lake: false, lakeX: 0, lakeZ: -50, lakeR: 42, mirror: 0.7, ripples: 0.25, ice: 0.5, reeds: 150, sculpt: '', water: '', frozen: '', stream: false, streamN: 1, shape: 'none', shapeH: 25, shapeR: 120, shapeX: 0, shapeZ: 0, shapeA: 0, river: false, riverW: 8, riverIce: true, riverPath: [] },
 sky: { top: '#dde4ea', bottom: '#f6f3ec', exponent: 1.5, intensity: 1 },
 sun: { elev: 18, azim: 210, intensity: 0.35, color: '#fff3e2' },
 fog: { on: true, density: 0.013, color: '#e3e8ee', glow: 1.7, height: 70, aniso: 0.6, falloff: 0.7, pockets: 8 },
 snowfall: { on: false, count: 8000, size: 0.006, area: 45, streak: 0.15, wind: 10, blow: false, drift: false, gust: 0.5 },
 nature: { amount: 1, tracks: true, trackN: 3, under: true, underAmt: 0.8, plants: true, plantAmt: 1, floor: true, wind: true, windAmt: 0.7, rime: 0.5, reroll: 0 },
 trees: { preset: 'Ash Medium', count: 1, width: 0, depth: 0, seed: 1, scale: 1, vary: 0.25, lean: 5, twigs: 1.3, branches: 1, snow: 0.5, well: 1, bark: '#4b4640', leaves: false, leaf: '#56604a' },
 forest: { seed: 1, area: 300, trees: 1500, shape: 'rolling', water: 'none', mix: 'mixed', snow: 0.5, clearings: 0.4, riverW: 0, frozen: 'auto', weather: 'auto', sun: 'auto', wSpruce: 0, wBeech: 0, wHornbeam: 0, wBirch: 0, wAlder: 0 }
};

const pickKeys = (o, keys) => Object.fromEntries(keys.filter(k => o[k] !== undefined).map(k => [k, o[k]]));
const EZ = /^(Bush|Trellis)/;
const WK = { spruce: 'wSpruce', beech: 'wBeech', hornbeam: 'wHornbeam', birch: 'wBirch', alder: 'wAlder' };

/* which fine node owns each S.terrain slider (the graph panel lists them under the same names as the legacy terrain node) */
const TERRAIN_OWNER = {
 hills: 'terrain', scale: 'terrain', seed: 'terrain', shape: 'terrain', lake: 'terrain', lakeX: 'terrain', lakeZ: 'terrain', lakeR: 'terrain',
 drifts: 'landform', shapeH: 'landform', shapeR: 'landform', shapeX: 'landform', shapeZ: 'landform', shapeA: 'landform',
 sculpt: 'sculpt',
 stream: 'rivers', streamN: 'rivers', river: 'rivers', riverW: 'rivers', riverIce: 'rivers',
 water: 'paint', frozen: 'frozen', ice: 'frozen', mirror: 'shore', ripples: 'shore', reeds: 'shore', tex: 'mesh'
};
const own = (o, ks) => pickKeys(o, ks);

/*
 * The fine terrain / water / atmosphere / env part of the world graph (opts.fine): no legacy.* node, same sliders and labels as the legacy part.
 *   terrain -> erosion -> landform -> sculpt -> rivers -> paint -> mesh ;  paint -> shore ;  pockets -> fog ;  sky -> sun
 * Outputs match the legacy wrappers: mesh / height (terrain.mesh), erosion (terrain.erode), river (terrain.riverCarve), mask (water.lakePaint), ice (water.ice),
 * lake (water.shore), fog (atmosphere.fog), snow (atmosphere.snowfall), env (env.sun).
 */
function fineWorld({ terrain, sky, sun, fog, snow, node, link, exposed }) {
 const D = WORLD_DEFAULTS;
 node('terrain', 'terrain.noise', own(terrain, ['hills', 'scale', 'seed', 'shape', 'lake', 'lakeX', 'lakeZ', 'lakeR']), 0, 0);
 node('erosion', 'terrain.erode', {}, 260, 0);
 node('landform', 'terrain.shape', own(terrain, ['shapeH', 'shapeR', 'shapeX', 'shapeZ', 'shapeA', 'drifts']), 520, 0);
 node('sculpt', 'terrain.sculpt', own(terrain, ['sculpt']), 780, 0);
 node('rivers', 'terrain.riverCarve', { ...own(terrain, ['stream', 'streamN', 'river', 'riverW', 'riverIce']), riverPath: (terrain.riverPath || []).map(p => [...p]) }, 1040, 0);
 node('paint', 'water.lakePaint', own(terrain, ['water']), 1300, 0);
 node('mesh', 'terrain.mesh', own(terrain, ['tex']), 1560, 0);
 node('shore', 'water.shore', own(terrain, ['mirror', 'ripples', 'reeds']), 1560, 160);
 node('frozen', 'water.ice', own(terrain, ['ice', 'frozen']), 1300, 160);
 for (const [a, b] of [['terrain', 'erosion'], ['erosion', 'landform'], ['landform', 'sculpt'], ['sculpt', 'rivers'], ['rivers', 'paint'], ['paint', 'mesh'], ['paint', 'shore']]) link(a, 'height', b, 'height');
 for (const k of Object.keys(D.terrain).filter(k => k !== 'riverPath')) exposed.push({ node: TERRAIN_OWNER[k], param: k, label: k });

 node('sky', 'env.sky', own(sky, Object.keys(D.sky)), 0, 300);
 node('sun', 'env.sun', { elev: sun.elev, azim: sun.azim, intensity: sun.intensity, color: sun.color }, 260, 300);
 link('sky', 'env', 'sun', 'sky');
 Object.keys(D.sky).forEach(k => exposed.push({ node: 'sky', param: k, label: k }));
 node('fog', 'atmosphere.fog', own(fog, ['on', 'density', 'color', 'glow', 'height', 'aniso', 'falloff']), 260, 520);
 node('pockets', 'atmosphere.pockets', own(fog, ['pockets']), 0, 520);
 link('pockets', 'pockets', 'fog', 'pockets');
 Object.keys(D.fog).forEach(k => exposed.push({ node: k === 'pockets' ? 'pockets' : 'fog', param: k, label: k }));
 const sk = ['on', 'count', 'size', 'area', 'streak', 'wind'];
 node('snowfall', 'atmosphere.snowfall', own(snow, sk), 0, 740);
 sk.forEach(k => exposed.push({ node: 'snowfall', param: k, label: k }));
}

export function buildWorld(oldS = {}, opts = {}) {
 const D = WORLD_DEFAULTS;
 const sec = k => ({ ...D[k], ...Object.fromEntries(Object.entries(oldS[k] || {}).filter(([, v]) => v !== undefined)) });
 const terrain = sec('terrain');
 const sky = sec('sky');
 const sun = sec('sun');
 const fog = sec('fog');
 const snow = sec('snowfall');
 const nat = sec('nature');
 const nodes = [];
 const links = [];
 const exposed = [];
 const groups = {};
 const node = (id, type, params, x, y, group) => nodes.push({ id, type, v: 1, params, pos: [x, y], ...(group && { group }) });
 const link = (a, as, b, bs) => links.push({ from: [a, as], to: [b, bs] });
 const expose = (id, keys, sec = '') => keys.forEach(k => exposed.push({ node: id, param: k, label: LABEL[sec]?.[k] || k }));

 if (opts.fine) fineWorld({ terrain, sky, sun, fog, snow, node, link, exposed });
 else {
  node('terrain', 'legacy.terrain', { ...terrain, riverPath: (terrain.riverPath || []).map(p => [...p]) }, 0, 0);
  expose('terrain', Object.keys(D.terrain).filter(k => !['sculpt', 'water', 'frozen', 'riverPath'].includes(k)), 'terrain');
  node('erosion', 'legacy.erosion', {}, 260, 0);
  node('water', 'legacy.water', {}, 520, 0);
  link('terrain', 'terrain', 'erosion', 'terrain');
  link('erosion', 'terrain', 'water', 'terrain');

  node('sky', 'legacy.sky', { ...sky, sunElev: sun.elev, sunAzim: sun.azim, sunIntensity: sun.intensity, sunColor: sun.color }, 0, 300);
  expose('sky', [...Object.keys(D.sky), 'sunElev', 'sunAzim', 'sunIntensity', 'sunColor'], 'sky');
  node('fog', 'legacy.fog', { ...fog }, 0, 520);
  expose('fog', Object.keys(D.fog), 'fog');
  node('snowfall', 'legacy.snowfall', pickKeys(snow, ['on', 'count', 'size', 'area', 'streak', 'wind']), 0, 740);
  expose('snowfall', ['on', 'count', 'size', 'area', 'streak', 'wind'], 'snowfall');
 }

 /* the forest generator only runs for a Forest growth (opts.forest): presets and saves carry their own objects */
 if (opts.forest) {
  const fo = { ...D.forest, ...opts.forest };
  for (const [k, v] of Object.entries(opts.forest.weights || {})) fo[WK[k]] = v;
  delete fo.weights;
  node('forest', opts.fine ? 'forest.generate' : 'legacy.forest', fo, 520, 260);
  if (!opts.fine) link('erosion', 'terrain', 'forest', 'terrain');
  else {
   link('paint', 'height', 'forest', 'height');
   link('rivers', 'river', 'forest', 'river');
  }
 }

 const tp = { ...D.trees, ...(opts.trees || {}) };
 const tnode = (id, p, x, y, extra = {}) => {
  const ez = EZ.test(p.preset);
  const keys = Object.keys(D.trees);
  node(id, ez ? 'legacy.ezTree' : 'legacy.tree', { ...pickKeys(p, keys), ...(Object.keys(extra).length ? pickKeys(p, Object.keys(p).filter(k => !keys.includes(k) && k !== 'pts' && k !== 'sk' && k !== 'gp' && k !== 'grp' && k !== 'name')) : {}), ...extra }, x, y);
  return keys;
 };
 /* the template tree is the default world's one tree; a scene with its own objects has none */
 if (!opts.objs) expose('tree', tnode('tree', tp, 780, 260));
 let n = 0;
 const trees = (opts.objs || []).filter(o => o[0] === 'trees');
 for (const [kind, p, pos, rot] of trees) {
  if (kind !== 'trees') continue;
  n++;
  /* frozen positions and a drawn skeleton ride in the `data` asset param (JSON), the object's position and heading in x / z / rot */
  const data = { ref: '', params: JSON.parse(JSON.stringify({ ...(p.pts && { pts: ArrayBuffer.isView(p.pts) ? Array.from(p.pts) : p.pts }), ...(p.sk && { sk: p.sk }), ...(p.gp && { gp: p.gp }) })) };
  const id = 'layer' + n;
  const gk = !EZ.test(p.preset) && !p.sk && groupOf(p.preset);
  tnode(id, { ...tp, ...p }, 780, 260 + 200 * n, { x: pos?.[0] ?? 0, z: pos?.[2] ?? 0, rot: ((rot || 0) * 180) / Math.PI, data, ...(gk && p.grp && { grp: true }) });
  if (!gk) continue;
  const name = trees[n - 1][5] || p.name || id;
  const gr = groupParts(gk, p);
  for (const m of gr.nodes) node(id + '.' + m.id, m.type, m.params, m.pos[0] + 1560, m.pos[1] + 260 + 400 * n, id);
  for (const l of gr.links) link(id + '.' + l.from[0], l.from[1], id + '.' + l.to[0], l.to[1]);
  link(id + '.out', 'geometry', id, 'tree');
  groups[id] = { id, name, exposed: [] };
  for (const [k, label] of LAYER_EXPOSED) {
   exposed.push({ node: id, param: k, label: name + ': ' + label });
  }
  for (const e of gr.exposed) exposed.push({ node: id + '.' + e.node, param: e.param, label: name + ': ' + e.label });
 }

 node('floor', 'legacy.floor', { floor: nat.floor }, 780, 740);
 node('tracks', 'legacy.tracks', pickKeys(nat, ['tracks', 'trackN']), 780, 860);
 node('wells', 'legacy.wells', pickKeys(nat, ['under', 'underAmt']), 780, 980);
 node('plants', opts.fine ? 'foliage.plants' : 'legacy.plants', pickKeys(nat, ['plants', 'plantAmt']), 780, 1100);
 node('weather', 'legacy.weather', pickKeys(snow, ['blow', 'drift', 'gust']), 780, 1220);
 node('frost', 'legacy.frost', pickKeys(nat, ['rime']), 780, 1340);
 expose('floor', ['floor']);
 expose('tracks', ['tracks', 'trackN']);
 expose('wells', ['under', 'underAmt']);
 expose('plants', ['plants', 'plantAmt']);
 expose('weather', ['blow', 'drift', 'gust']);
 expose('frost', ['rime']);
 if (opts.forest) for (const f of ['floor', 'tracks', 'wells', 'plants']) link('forest', 'scene', f, 'stands');
 /* ground plants as generic nodes: candidates -> fit (density, water, trunks, snow) -> keep filter -> one kind filter + Instance on Points per plant asset; the sink instances what comes out */
 if (opts.fine && opts.forest) {
  node('plantPts', 'foliage.plantPoints', { seed: terrain.seed | 0 }, 1040, 1500);
  node('plantFit', 'foliage.plantFit', { lake: !!terrain.lake, snow: 0.5, amount: nat.plants ? nat.amount * nat.plantAmt : 0 }, 1300, 1500);
  node('plantKeep', 'scatter.filter', { mode: 'attr', attr: 'keep', min: 0.5, max: 1 }, 1560, 1500);
  link('paint', 'height', 'plantPts', 'height');
  link('plantPts', 'points', 'plantFit', 'points');
  link('forest', 'stands', 'plantFit', 'stands');
  link('paint', 'height', 'plantFit', 'height');
  link('paint', 'mask', 'plantFit', 'mask');
  link('plantFit', 'points', 'plantKeep', 'points');
  [['grass', 'foliage.grass', 6], ['fern', 'foliage.fern', 4], ['bramble', 'foliage.bramble', 3], ['spruce', 'foliage.spruce', 3]].forEach(([k, type, nv], j) => {
   node(k + 'Asset', type, {}, 1300, 1620 + 120 * j);
   node(k + 'Kind', 'scatter.filter', { mode: 'attr', attr: 'kind', min: j, max: j }, 1560, 1620 + 120 * j);
   node(k + 'Inst', 'scatter.instanceOnPoints', { scaleMin: 1, scaleMax: 1, variants: nv }, 1820, 1620 + 120 * j);
   link('plantKeep', 'points', k + 'Kind', 'points');
   link(k + 'Kind', 'points', k + 'Inst', 'points');
   link(k + 'Asset', 'asset', k + 'Inst', 'asset');
  });
 }

 node('life', opts.fine ? 'foliage.life' : 'legacy.life', pickKeys(nat, ['amount', 'reroll']), 1040, 1000);
 expose('life', ['amount', 'reroll']);
 for (const f of ['floor', 'tracks', 'wells', 'plants', 'weather', 'frost']) link(f, 'feature', 'life', f);
 node('windPlaster', 'legacy.windPlaster', pickKeys(nat, ['wind', 'windAmt']), 1300, 1000);
 expose('windPlaster', ['wind', 'windAmt']);
 link('life', 'life', 'windPlaster', 'life');
 link('fog', 'fog', 'windPlaster', 'fog');

 return { version: GRAPH_VERSION, seed: terrain.seed | 0, nodes: nodes.sort((a, b) => (a.id < b.id ? -1 : 1)), links, groups, exposed };
}

/* graph node -> S section: [section, key prefix to strip]; the rest of the node's params are that section's keys (sky also carries S.sun as sun*) */
export const SECTION_MAP = {
 terrain: 'terrain', fog: 'fog', snowfall: 'snowfall', sky: 'sky',
 floor: 'nature', tracks: 'nature', wells: 'nature', plants: 'nature', frost: 'nature', life: 'nature', windPlaster: 'nature', weather: 'snowfall'
};

export const migrateState = (oldS, opts) => buildWorld(oldS, opts);

/* the same world as fine pure nodes (no legacy.* node in terrain / water / fog / sky): world-fine.json; the legacy one stays the default until the integration switches */
export const buildWorldFine = (oldS, opts = {}) => buildWorld(oldS, { ...opts, fine: true });
export const migrateStateFine = buildWorldFine;
