/*
 * migrate.js - builds the world graph (graph JSON, see core/graph.js) from today's state.
 *
 * buildWorld(oldS = {}, opts = {}) -> graph JSON   the default world graph with every slider of S.terrain, S.sky, S.sun, S.fog, S.snowfall, S.nature and KIND.trees.p
 *                                                  set from oldS / opts (missing values = today's defaults, copied below from state.js DEF() and features/*.js)
 * migrateState(oldS, opts) = buildWorld            every saved state and built-in preset becomes a graph this way
 * buildWorldFine(oldS, opts) = buildWorld(oldS, { ...opts, fine: true })   the same world with the fine nodes of terrain / water / atmosphere / env / ground (floor, tracks, wells, frost, wind plaster) instead of the legacy.* wrappers (same exposed sliders)
 * opts: { fine: true (see above), trees: KIND.trees.p overrides, objs: [[kind, p, pos, rotY, scale, name], ...] (scene objects; every 'trees' entry becomes a tree node; every species gets its group, see below), forest: { seed, ...FOREST_OPT options } (adds the legacy.forest options) }
 *
 * Wiring (socket names are the contract with the legacy.terrain / erosion / water / fog / snowfall / sky wrappers):
 *   terrain.terrain -> erosion.terrain -> water.terrain ; erosion.terrain -> forest.terrain
 *   forest.scene -> floor / tracks / wells / plants .stands ;  floor, tracks, wells, plants, weather, frost -> life ;  life -> windPlaster.life ;  fog.fog -> windPlaster.fog
 * Tree layers: layerN = the N-th trees entry of opts.objs, a tree.layer node carrying the layer's settings. Every species has a group (lib/treeGroups.js) the group's nodes sit beside it as layerN.<node> (node.group = layerN, named after the layer),
 *   layerN.out.geometry -> layerN.tree, and the layer's size / variation / lean / twig + branch density / snow / bark / leaf colour are exposed with the group's own sliders. p.gp (node overrides) and p.parts (swapped parts) and p.species ride in the node's data param.
 * Exposed (graph-level sliders) are the keys the panels edit today, so the lil-gui panel can be built from `exposed`.
 */
import { GRAPH_VERSION } from './core/graph.js';
import { groupOf, groupParts, LAYER_EXPOSED } from './lib/treeGroups.js';
import { sketchTreeGraph } from './lib/sketchTree.js';
import { houseParts, kindOf } from './lib/houseGroups.js';
import { labelOf } from './labels.js';

/* today's defaults (state.js DEF(), features/*.js defaults, main.js KIND.trees.p) */
export const WORLD_DEFAULTS = {
 terrain: { hills: 1.5, drifts: 0.8, tex: 1, scale: 0.01, seed: 3, lake: false, lakeX: 0, lakeZ: -50, lakeR: 42, mirror: 0.7, ripples: 0.25, ice: 0.5, reeds: 150, sculpt: '', water: '', frozen: '', stream: false, streamN: 1, shape: 'none', shapeH: 25, shapeR: 120, shapeX: 0, shapeZ: 0, shapeA: 0, river: false, riverW: 8, riverIce: true, riverPath: [] },
 sky: { top: '#dde4ea', bottom: '#f6f3ec', exponent: 1.5, intensity: 1 },
 sun: { elev: 18, azim: 210, intensity: 0.35, color: '#fff3e2' },
 fog: { on: true, density: 0.013, color: '#e3e8ee', glow: 1.7, height: 70, aniso: 0.6, falloff: 0.7, pockets: 8 },
 snowfall: { on: false, count: 8000, size: 0.006, area: 45, streak: 0.15, wind: 10, blow: false, drift: false, gust: 0.5 },
 wind: { sway: 0, strength: 1, dir: 30 },
 nature: { amount: 1, tracks: true, trackN: 3, under: true, underAmt: 0.8, plants: true, plantAmt: 1, floor: true, wind: true, windAmt: 0.7, rime: 0.5, reroll: 0 },
 trees: { preset: 'Ash Medium', count: 1, width: 0, depth: 0, seed: 1, scale: 1, vary: 0.25, lean: 5, twigs: 1.3, branches: 1, snow: 0.5, well: 1, bark: '#4b4640', leaves: false, leaf: '#56604a' },
 forest: { seed: 1, area: 300, trees: 1500, shape: 'rolling', water: 'none', mix: 'mixed', snow: 0.5, clearings: 0.4, riverW: 0, frozen: 'auto', weather: 'auto', sun: 'auto', wSpruce: 0, wBeech: 0, wHornbeam: 0, wBirch: 0, wAlder: 0 }
};

const pickKeys = (o, keys) => Object.fromEntries(keys.filter(k => o[k] !== undefined).map(k => [k, o[k]]));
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
function fineWorld({ terrain, sky, sun, fog, snow, wind, node, link, exposed, mver }) {
 const D = WORLD_DEFAULTS;
 node('terrain', 'terrain.noise', { ...own(terrain, ['hills', 'scale', 'seed', 'shape', 'lake', 'lakeX', 'lakeZ', 'lakeR']), ...(mver && { macro: true, mver }) }, 0, 0);
 node('erosion', 'terrain.erode', {}, 260, 0);
 node('landform', 'terrain.shape', own(terrain, ['shapeH', 'shapeR', 'shapeX', 'shapeZ', 'shapeA', 'drifts']), 520, 0);
 node('sculpt', 'terrain.sculpt', own(terrain, ['sculpt']), 780, 0);
 node('rivers', 'terrain.riverCarve', { ...own(terrain, ['stream', 'streamN', 'river', 'riverW', 'riverIce']), riverPath: (terrain.riverPath || []).map(p => [...p]) }, 1040, 0);
 node('paint', 'water.lakePaint', own(terrain, ['water']), 1300, 0);
 node('mesh', 'terrain.mesh', own(terrain, ['tex']), 1560, 0);
 node('shore', 'water.shore', own(terrain, ['mirror', 'ripples', 'reeds']), 1560, 160);
 node('frozen', 'water.ice', own(terrain, ['ice', 'frozen']), 1300, 160);
 for (const [a, b] of [['terrain', 'erosion'], ['erosion', 'landform'], ['landform', 'sculpt'], ['sculpt', 'rivers'], ['rivers', 'paint'], ['paint', 'mesh'], ['paint', 'shore']]) link(a, 'height', b, 'height');
 for (const k of Object.keys(D.terrain).filter(k => k !== 'riverPath')) exposed.push({ node: TERRAIN_OWNER[k], param: k, label: labelOf(TERRAIN_OWNER[k], k) });

 node('sky', 'env.sky', own(sky, Object.keys(D.sky)), 0, 300);
 node('sun', 'env.sun', { elev: sun.elev, azim: sun.azim, intensity: sun.intensity, color: sun.color }, 260, 300);
 link('sky', 'env', 'sun', 'sky');
 Object.keys(D.sky).forEach(k => exposed.push({ node: 'sky', param: k, label: labelOf('sky', k) }));
 node('fog', 'atmosphere.fog', own(fog, ['on', 'density', 'color', 'glow', 'height', 'aniso', 'falloff']), 260, 520);
 node('pockets', 'atmosphere.pockets', own(fog, ['pockets']), 0, 520);
 link('pockets', 'pockets', 'fog', 'pockets');
 Object.keys(D.fog).forEach(k => exposed.push({ node: k === 'pockets' ? 'pockets' : 'fog', param: k, label: labelOf(k === 'pockets' ? 'pockets' : 'fog', k) }));
 const sk = ['on', 'count', 'size', 'area', 'streak', 'wind'];
 node('snowfall', 'atmosphere.snowfall', own(snow, sk), 0, 740);
 sk.forEach(k => exposed.push({ node: 'snowfall', param: k, label: labelOf('snowfall', k) }));
 /* the world wind: S.wind strength / direction (+ the extra keys a saved wind may carry); trees, snowfall and the wind consumers read it through world.wind() */
 node('windField', 'atmosphere.windField', Object.fromEntries(Object.entries(WIND_KEYS).filter(([, k]) => wind[k] !== undefined).map(([p, k]) => [p, wind[k]])), 260, 740);
}

/* windField param -> S.wind key */
export const WIND_KEYS = { strength: 'strength', direction: 'dir', frequency: 'freq', gusts: 'gust', gustFrequency: 'gustFreq', speed: 'speed' };

export function buildWorld(oldS = {}, opts = {}) {
 const D = WORLD_DEFAULTS;
 /* the default world is the fine one; { fine: false } builds the old legacy.terrain / erosion / water / fog / snowfall / sky wrappers (kept as the oracle of tools/graph/world-fine-check.mjs) */
 const fine = opts.fine !== false;
 const sec = k => ({ ...D[k], ...Object.fromEntries(Object.entries(oldS[k] || {}).filter(([, v]) => v !== undefined)) });
 const terrain = sec('terrain');
 const sky = sec('sky');
 const sun = sec('sun');
 const fog = sec('fog');
 const snow = sec('snowfall');
 const wind = sec('wind');
 const nat = sec('nature');
 const nodes = [];
 const links = [];
 const exposed = [];
 const groups = {};
 const node = (id, type, params, x, y, group) => nodes.push({ id, type, v: 1, params, pos: [x, y], ...(group && { group }) });
 const link = (a, as, b, bs) => links.push({ from: [a, as], to: [b, bs] });
 const expose = (id, keys, sec = '') => keys.forEach(k => exposed.push({ node: id, param: k, label: labelOf(id, k) }));

 if (fine) fineWorld({ terrain, sky, sun, fog, snow, wind, node, link, exposed, mver: opts.mver });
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
  node('forest', fine ? 'forest.generate' : 'legacy.forest', fo, 520, 260);
  if (!fine) link('erosion', 'terrain', 'forest', 'terrain');
  else {
   link('paint', 'height', 'forest', 'height');
   link('rivers', 'river', 'forest', 'river');
  }
 }

 const tp = { ...D.trees, ...(opts.trees || {}) };
 const tnode = (id, p, x, y, extra = {}) => {
  const keys = Object.keys(D.trees);
  node(id, 'tree.layer', { ...pickKeys(p, keys), ...(Object.keys(extra).length ? pickKeys(p, Object.keys(p).filter(k => !keys.includes(k) && k !== 'pts' && k !== 'sk' && k !== 'gp' && k !== 'grp' && k !== 'parts' && k !== 'species' && k !== 'name')) : {}), ...extra }, x, y);
  return keys;
 };
 /* a tree layer's group: the species group (layerN) holding the trunk / radius / snow load / stiffness / output nodes and one part group each for the crown, foliage and bark (parent = layerN, ref = the species the part comes from; swapping a part = another ref). Group-in-group, nested through groups[id].parent */
 const PART = { crown: 'Crown', foliage: 'Foliage', bark: 'Bark' };
 const treeGroup = (id, name, p, gk, y0) => {
  const gr = groupParts(gk, p);
  groups[id] = { id, name, exposed: [], species: gk };
  for (const m of gr.nodes) {
   const gid = m.slot ? id + '.' + m.slot : id;
   if (m.slot && !groups[gid]) groups[gid] = { id: gid, name: PART[m.slot], parent: id, ref: gr.refs[m.slot], slot: m.slot, exposed: [] };
   node(id + '.' + m.id, m.type, m.params, m.pos[0] + 1560, m.pos[1] + y0, gid);
  }
  for (const l of gr.links) link(id + '.' + l.from[0], l.from[1], id + '.' + l.to[0], l.to[1]);
  return gr;
 };
 /* a drawn tree (p.sk.g): its group is the sketch graph itself (tree.sketchSkeleton -> silhouette -> levels -> snow load -> radius -> stiffness -> bark / foliage -> output) */
 const drawnGroup = (id, name, p, y0) => {
  const sk = p.sk;
  const cfg = { ...sk.g, snow: p.snow ?? 0.5, seed: p.seed, leaves: !!p.leaves };
  const json = sketchTreeGraph(cfg, { pts: sk.S[0].P, strokes: sk.S.slice(1).map(q => ({ pts: q.P, pa: q.pa })) });
  groups[id] = { id, name, exposed: [], species: 'drawn' };
  for (const m of json.nodes) node(id + '.' + m.id, m.type, { ...m.params, ...(p.gp?.[m.id] || {}) }, m.pos[0] + 1560, m.pos[1] + y0, id);
  for (const l of json.links) link(id + '.' + l.from[0], l.from[1], id + '.' + l.to[0], l.to[1]);
  return json.nodes.some(m => m.id === 'snow') ? [{ node: 'snow', param: 'amount', label: 'Snow load' }] : [];
 };
 const layerGroup = (id, name, p, y0, to = id) => {
  let ex;
  if (p.sk?.g) ex = drawnGroup(id, name, p, y0);
  else {
   const gk = !p.sk && (p.species || groupOf(p.preset));
   if (!gk) return;
   ex = treeGroup(id, name, p, gk, y0).exposed;
  }
  link(id + '.out', 'geometry', to, 'tree');
  for (const [k, label] of LAYER_EXPOSED) exposed.push({ node: id, param: k, label: name + ': ' + label });
  for (const e of ex) exposed.push({ node: id + '.' + e.node, param: e.param, label: name + ': ' + e.label });
 };
 /* the template tree is the default world's one tree (its group is layer0); a scene with its own objects has none */
 if (!opts.objs) {
  expose('tree', tnode('tree', tp, 780, 260));
  layerGroup('layer0', 'Tree', tp, 260, 'tree');
 }
 let n = 0;
 const trees = (opts.objs || []).filter(o => o[0] === 'trees');
 for (const [kind, p, pos, rot] of trees) {
  if (kind !== 'trees') continue;
  n++;
  /* frozen positions and a drawn skeleton ride in the `data` asset param (JSON), the object's position and heading in x / z / rot */
  const data = { ref: '', params: JSON.parse(JSON.stringify({ ...(p.pts && { pts: ArrayBuffer.isView(p.pts) ? Array.from(p.pts) : p.pts }), ...(p.sk && { sk: p.sk }), ...(p.gp && { gp: p.gp }), ...(p.parts && { parts: p.parts }), ...(p.species && { species: p.species }) })) };
  const id = 'layer' + n;
  tnode(id, { ...tp, ...p }, 780, 260 + 200 * n, { x: pos?.[0] ?? 0, z: pos?.[2] ?? 0, rot: ((rot || 0) * 180) / Math.PI, data });
  layerGroup(id, trees[n - 1][5] || p.name || id, p, 260 + 400 * n);
 }

 /* house layers: houseN = the N-th 'building' entry of opts.objs, a building.layer node; its house group's nodes sit beside it as houseN.<node> (group houseN), houseN.out.spec -> houseN.house (lib/houseGroups.js) */
 const HPART = { shape: 'Shape', walls: 'Walls', roof: 'Roof' };
 const houses = (opts.objs || []).filter(o => o[0] === 'building');
 houses.forEach(([, p, pos, rot, , name], k) => {
  const id = 'house' + (k + 1),
   y0 = 260 + 400 * (n + k + 1),
   label = name || p.name || id;
  const data = { ref: '', params: JSON.parse(JSON.stringify({ ...(p.gp && { gp: p.gp }), ...(p.parts && { parts: p.parts }), ...(p.fp && { fp: p.fp }) })) };
  node(id, 'building.layer', { ...pickKeys(p, ['style', 'seed', 'shape', 'floors', 'roof', 'snow', 'party']), x: pos?.[0] ?? 0, z: pos?.[2] ?? 0, rot: ((rot || 0) * 180) / Math.PI, data }, 780, y0);
  const gr = houseParts(p);
  groups[id] = { id, name: label, exposed: [], house: kindOf(p) };
  /* part groups shape / walls / roof inside houseN (ref = the style the part comes from; a part card's dropdown swaps it, lib/houseGroups.js swapPart) */
  for (const m of gr.nodes) {
   const gid = m.slot ? id + '.' + m.slot : id;
   if (m.slot && !groups[gid]) groups[gid] = { id: gid, name: HPART[m.slot], parent: id, ref: gr.refs[m.slot], slot: m.slot, exposed: [] };
   node(id + '.' + m.id, m.type, m.params, m.pos[0] + 1560, m.pos[1] + y0, gid);
  }
  for (const l of gr.links) link(id + '.' + l.from[0], l.from[1], id + '.' + l.to[0], l.to[1]);
  link(id + '.out', 'spec', id, 'house');
  for (const [k2, l2] of [['style', 'Style'], ['seed', 'Variation'], ['floors', 'Floors'], ['roof', 'Roof'], ['snow', 'Snow cover']]) exposed.push({ node: id, param: k2, label: label + ': ' + l2 });
  for (const e of gr.exposed) exposed.push({ node: id + '.' + e.node, param: e.param, label: label + ': ' + e.label });
 });

 const G = fine ? { floor: 'ground.floor', tracks: 'ground.trackPlan', wells: 'ground.wellPlan', frost: 'ground.frost', windPlaster: 'atmosphere.windPlaster' } : {};
 const gt = (k, t) => G[k] || t;
 node('floor', gt('floor', 'legacy.floor'), { floor: nat.floor }, 780, 740);
 node('tracks', gt('tracks', 'legacy.tracks'), pickKeys(nat, ['tracks', 'trackN']), 780, 860);
 node('wells', gt('wells', 'legacy.wells'), pickKeys(nat, ['under', 'underAmt']), 780, 980);
 node('plants', fine ? 'foliage.plants' : 'legacy.plants', pickKeys(nat, ['plants', 'plantAmt']), 780, 1100);
 node('weather', fine ? 'atmosphere.weather' : 'legacy.weather', pickKeys(snow, ['blow', 'drift', 'gust']), 780, 1220);
 node('frost', gt('frost', 'legacy.frost'), pickKeys(nat, ['rime']), 780, 1340);
 expose('floor', ['floor']);
 expose('tracks', ['tracks', 'trackN']);
 expose('wells', ['under', 'underAmt']);
 expose('plants', ['plants', 'plantAmt']);
 expose('weather', ['blow', 'drift', 'gust']);
 expose('frost', ['rime']);
 if (fine) {
  /* fine ground: forest.stands turns the forest scene into the stand rows the placement nodes read; they output matrices / quads / points, the sinks only build meshes */
  node('stands', 'forest.stands', {}, 520, 740);
  node('floorPlace', 'ground.floorPlace', {}, 1040, 740);
  node('trackQuads', 'ground.trackQuads', {}, 1040, 860);
  node('frostPlace', 'ground.frostPlace', {}, 1040, 1340);
  if (opts.forest) {
   link('forest', 'scene', 'stands', 'scene');
   link('forest', 'stands', 'stands', 'points');
  }
  for (const f of ['floor', 'tracks', 'wells', 'frost', 'floorPlace', 'trackQuads', 'frostPlace', 'windPlaster']) link('stands', 'stands', f, 'stands');
  if (opts.forest) link('forest', 'scene', 'plants', 'stands');
 } else if (opts.forest) for (const f of ['floor', 'tracks', 'wells', 'plants']) link('forest', 'scene', f, 'stands');
 /* ground plants as generic nodes: candidates -> fit (density, water, trunks, snow) -> keep filter -> one kind filter + Instance on Points per plant asset; the sink instances what comes out */
 if (fine) {
  node('plantPts', 'foliage.plantPoints', { seed: terrain.seed | 0 }, 1040, 1500);
  node('plantFit', 'foliage.plantFit', { lake: !!terrain.lake, snow: 0.5, amount: nat.plants ? nat.amount * nat.plantAmt : 0 }, 1300, 1500);
  node('plantKeep', 'scatter.filter', { mode: 'attr', attr: 'keep', min: 0.5, max: 1 }, 1560, 1500);
  link('paint', 'height', 'plantPts', 'height');
  link('plantPts', 'points', 'plantFit', 'points');
  if (opts.forest) link('forest', 'stands', 'plantFit', 'stands');
  link('paint', 'height', 'plantFit', 'height');
  link('paint', 'mask', 'plantFit', 'mask');
  link('plantFit', 'points', 'plantKeep', 'points');
  [['grass', 'foliage.grass', 6], ['fern', 'foliage.fern', 4], ['bramble', 'foliage.bramble', 3], ['spruce', 'foliage.spruce', 3], ['seedling', 'foliage.seedling', 3]].forEach(([k, type, nv], j) => {
   node(k + 'Asset', type, {}, 1300, 1620 + 120 * j);
   node(k + 'Kind', 'scatter.filter', { mode: 'attr', attr: 'kind', min: j, max: j }, 1560, 1620 + 120 * j);
   node(k + 'Inst', 'scatter.instanceOnPoints', { scaleMin: 1, scaleMax: 1, variants: nv }, 1820, 1620 + 120 * j);
   link('plantKeep', 'points', k + 'Kind', 'points');
   link(k + 'Kind', 'points', k + 'Inst', 'points');
   link(k + 'Asset', 'asset', k + 'Inst', 'asset');
  });
 }

 node('life', fine ? 'foliage.life' : 'legacy.life', pickKeys(nat, ['amount', 'reroll']), 1040, 1000);
 expose('life', ['amount', 'reroll']);
 for (const f of ['floor', 'tracks', 'wells', 'plants', 'weather', 'frost']) link(f, 'feature', 'life', f);
 node('windPlaster', gt('windPlaster', 'legacy.windPlaster'), pickKeys(nat, ['wind', 'windAmt']), 1300, 1000);
 expose('windPlaster', ['wind', 'windAmt']);
 link('life', 'life', 'windPlaster', 'life');
 link('fog', 'fog', 'windPlaster', 'fog');
 if (fine) for (const f of ['floorPlace', 'trackQuads', 'frostPlace']) link('life', 'life', f, 'life');
 if (fine) link('fog', 'fog', 'frostPlace', 'fog');
 /* output nodes (fine world): the wind state and the LOD setting the sinks read, and the scene that collects every domain; defaults change nothing */
 if (fine) {
  node('outWind', 'output.wind', {}, 520, 880);
  node('outLod', 'output.lod', {}, 520, 1000);
  node('outScene', 'output.scene', {}, 1560, 1000);
  link('windField', 'wind', 'outWind', 'wind');
  for (const [from, socket, to] of [['mesh', 'mesh', 'terrain'], ['shore', 'lake', 'water'], ['sun', 'env', 'sky'], ['fog', 'fog', 'atmosphere'], ['snowfall', 'snow', 'snow'], ['outWind', 'wind', 'wind'], ['windPlaster', 'plaster', 'ground'], ['life', 'life', 'foliage']]) link(from, socket, 'outScene', to);
  if (!opts.objs) link('tree', 'layer', 'outScene', 'trees');
 }

 return { version: GRAPH_VERSION, seed: terrain.seed | 0, nodes: nodes.sort((a, b) => (a.id < b.id ? -1 : 1)), links, groups, exposed };
}

/* graph node -> S section: [section, key prefix to strip]; the rest of the node's params are that section's keys (sky also carries S.sun as sun*) */
export const SECTION_MAP = {
 terrain: 'terrain', fog: 'fog', snowfall: 'snowfall', sky: 'sky',
 floor: 'nature', tracks: 'nature', wells: 'nature', plants: 'nature', frost: 'nature', life: 'nature', windPlaster: 'nature', weather: 'snowfall',
 /* the fine world's nodes (buildWorld default): the S section each one edits */
 landform: 'terrain', sculpt: 'terrain', rivers: 'terrain', paint: 'terrain', mesh: 'terrain', shore: 'terrain', frozen: 'terrain', pockets: 'fog', sun: 'sun', windField: 'wind'
};

export const migrateState = (oldS, opts) => buildWorld(oldS, opts);

/* the same world as fine pure nodes (no legacy.* node in terrain / water / fog / sky): world-fine.json; the legacy one stays the default until the integration switches */
export const buildWorldFine = (oldS, opts = {}) => buildWorld(oldS, { ...opts, fine: true });
export const buildWorldLegacy = (oldS, opts = {}) => buildWorld(oldS, { ...opts, fine: false });
export const migrateStateFine = buildWorldFine;

/*
 * upgradeGraph(json) - an old save (S.graph written while legacy.terrain / erosion / water / fog / snowfall / sky / weather were the default) becomes the fine world:
 * those wrappers, their links and exposed sliders are dropped and the fine nodes are built from the wrappers' own settings. Every other node (trees, features, user nodes) and its links stay.
 * A graph without such a wrapper comes back unchanged (same object).
 */
const SWAP = /^legacy\.(terrain|erosion|water|fog|snowfall|sky|weather)$/;
export function upgradeGraph(json) {
 if (!json?.nodes?.some(n => SWAP.test(n.type))) return json;
 const D = WORLD_DEFAULTS;
 const P = t => json.nodes.find(n => n.type === t)?.params || {};
 const pick = (o, ks) => Object.fromEntries(ks.filter(k => o[k] !== undefined).map(k => [k, o[k]]));
 const sk = P('legacy.sky');
 const S = {
  terrain: pick(P('legacy.terrain'), Object.keys(D.terrain)),
  sky: pick(sk, Object.keys(D.sky)),
  sun: { elev: sk.sunElev, azim: sk.sunAzim, intensity: sk.sunIntensity, color: sk.sunColor },
  fog: pick(P('legacy.fog'), Object.keys(D.fog)),
  snowfall: { ...pick(P('legacy.snowfall'), Object.keys(D.snowfall)), ...pick(P('legacy.weather'), ['blow', 'drift', 'gust']) }
 };
 const f = buildWorldFine(S);
 const keep = n => !SWAP.test(n.type);
 const ids = new Set(f.nodes.filter(n => !n.type.startsWith('legacy.') && !/^layer/.test(n.id)).map(n => n.id));
 /* a save with its own tree layers keeps them: the default world's template tree would be a stray extra layer */
 if (json.nodes.some(n => n.type === 'tree.layer' && /^layer\d+$/.test(n.id))) ids.delete('tree');
 const nodes = json.nodes.filter(n => keep(n) && !ids.has(n.id)).concat(f.nodes.filter(n => ids.has(n.id)));
 const have = new Set(nodes.map(n => n.id));
 const gone = new Set(json.nodes.filter(n => !keep(n) || ids.has(n.id)).map(n => n.id));
 const links = json.links.filter(l => !gone.has(l.from[0]) && !gone.has(l.to[0]) && have.has(l.from[0]) && have.has(l.to[0]));
 const key = l => l.from.join('.') + '>' + l.to.join('.');
 const seen = new Set(links.map(key));
 /* the fine links, and the two the fine world adds to the legacy features: weather -> life, fog -> windPlaster */
 for (const l of f.links) if (have.has(l.from[0]) && have.has(l.to[0]) && !seen.has(key(l)) && (ids.has(l.from[0]) || ids.has(l.to[0]))) links.push(l);
 const exposed = (json.exposed || []).filter(e => have.has(e.node) && !gone.has(e.node));
 /* a saved tree layer keeps its node but gains the species group's per-layer sliders (size, snow, bark ...) the default world exposes on it */
 for (const e of f.exposed) if ((ids.has(e.node) || (/^layer\d+$/.test(e.node) && have.has(e.node + ".out"))) && !exposed.some(x => x.node === e.node && x.param === e.param)) exposed.push(e);
 return { ...json, nodes: nodes.sort((a, b) => (a.id < b.id ? -1 : 1)), links, exposed };
}
