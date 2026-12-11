/*
 * make-groups - writes src/graph/groups/*.json from the node library (so the JSON is always valid against the registry).
 *   node tools/graph/make-groups.mjs
 * Group file = graph JSON (version, seed, nodes, links, groups, exposed) plus
 *   meta: { name, title, domain, inputs: { name: [[nodeId, socket], ...] }, outputs: { name: [nodeId, socket] },
 *           equivalent?: legacy node id this group rebuilds, tolerance?: { count, bbox, field } }
 * `inputs` lists the sockets an outer graph feeds (all optional: left unlinked they take the type default); `exposed` are the sliders.
 */
import { writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { loadNodes, rootDir } from './loadNodes.mjs';

const reg = await loadNodes();
const G = await import(pathToFileURL(join(rootDir, 'src/graph/core/graph.js')).href);
const OUT = join(rootDir, 'src/graph/groups');
mkdirSync(OUT, { recursive: true });

function build(name, meta, fn) {
 const g = G.createGraph(1);
 let row = 0;
 const N = (id, type, params = {}, col = 0, r = row++) => G.add(g, type, { id, params, pos: [col * 260, r * 150] }, reg);
 const L = (a, as, b, bs) => G.link(g, a, as, b, bs, reg);
 const X = (node, param, label) => G.expose(g, node, param, label, undefined, reg);
 fn({ N, L, X, g });
 const json = { ...G.saveGraph(g), meta: { name, ...meta } };
 writeFileSync(join(OUT, name + '.json'), JSON.stringify(json, null, 1) + '\n');
 console.log('wrote', name, g.nodes.length, 'nodes');
}

const FERN = { ref: 'asset:fern', params: {} };
const GRASS = { ref: 'asset:grass', params: {} };
const BRAMBLE = { ref: 'asset:bramble', params: {} };

build('fernPatch', { title: 'Fern Patch', domain: 'foliage', inputs: { height: [['scatter', 'height'], ['align', 'height']], avoid: [['mask', 'b']] }, outputs: { points: ['fern', 'points'], asset: ['fern', 'asset'] } }, ({ N, L, X }) => {
 N('patches', 'field.noise', { size: 100, res: 100, scale: 14, octaves: 3 }, 0, 0);
 N('shape', 'field.remap', { inMin: 0.35, inMax: 0.7, outMin: 0, outMax: 1, clamp: true }, 1, 0);
 N('mask', 'field.math', { op: 'mul', k: 1 }, 2, 0);
 N('scatter', 'scatter.scatterOnField', { count: 400, minDist: 0.5, thin: true }, 3, 0);
 N('jitter', 'scatter.jitter', { position: 0.15, yaw: 180, scale: 0.2 }, 4, 0);
 N('align', 'scatter.align', { normal: 'surface', blend: 0.6, yaw: 'keep', tilt: 6 }, 5, 0);
 N('fern', 'scatter.instanceOnPoints', { asset: FERN, scaleMin: 0.7, scaleMax: 1.3, variants: 3 }, 6, 0);
 L('patches', 'field', 'shape', 'field');
 L('shape', 'field', 'mask', 'a');
 L('mask', 'field', 'scatter', 'density');
 L('scatter', 'points', 'jitter', 'points');
 L('jitter', 'points', 'align', 'points');
 L('align', 'points', 'fern', 'points');
 X('scatter', 'count', 'Fern count');
 X('patches', 'scale', 'Patch size');
 X('scatter', 'minDist', 'Spacing');
 X('fern', 'scaleMax', 'Max size');
});

build('grass', { title: 'Grass', domain: 'foliage', inputs: { height: [['slope', 'height'], ['scatter', 'height']] }, outputs: { points: ['tufts', 'points'], asset: ['tufts', 'asset'] } }, ({ N, L, X }) => {
 N('meadow', 'field.noise', { size: 100, res: 100, scale: 7, octaves: 2 }, 0, 0);
 N('cover', 'field.remap', { inMin: 0.3, inMax: 0.65, outMin: 0, outMax: 1, clamp: true }, 1, 0);
 N('slope', 'field.slope', { d: 0.75 }, 0, 1);
 N('flat', 'field.remap', { inMin: 0.3, inMax: 0.8, outMin: 1, outMax: 0, clamp: true }, 1, 1);
 N('density', 'field.math', { op: 'mul' }, 2, 0);
 N('scatter', 'scatter.scatterOnField', { count: 2500, minDist: 0.15, thin: true }, 3, 0);
 N('jitter', 'scatter.jitter', { position: 0.05, yaw: 180, scale: 0.3 }, 4, 0);
 N('tufts', 'scatter.instanceOnPoints', { asset: GRASS, scaleMin: 0.8, scaleMax: 1.4, variants: 4 }, 5, 0);
 L('meadow', 'field', 'cover', 'field');
 L('slope', 'slope', 'flat', 'field');
 L('cover', 'field', 'density', 'a');
 L('flat', 'field', 'density', 'b');
 L('density', 'field', 'scatter', 'density');
 L('scatter', 'points', 'jitter', 'points');
 L('jitter', 'points', 'tufts', 'points');
 X('scatter', 'count', 'Tufts');
 X('meadow', 'scale', 'Meadow size');
 X('tufts', 'scaleMax', 'Max size');
});

build('bramble', { title: 'Bramble', domain: 'foliage', inputs: { curves: [['canes', 'curves']], height: [['align', 'height']] }, outputs: { points: ['sprigs', 'points'], asset: ['sprigs', 'asset'] } }, ({ N, L, X }) => {
 N('canes', 'ground.tracks', { count: 3, length: 14, step: 1, wander: 0.5, width: 0.2, area: 60 }, 0, 0);
 N('along', 'scatter.pointsOnCurve', { mode: 'random', count: 12, spacing: 0.5 }, 1, 0);
 N('jitter', 'scatter.jitter', { position: 0.4, yaw: 180, scale: 0.35 }, 2, 0);
 N('align', 'scatter.align', { normal: 'surface', blend: 0.3, yaw: 'random', tilt: 25 }, 3, 0);
 N('sprigs', 'scatter.instanceOnPoints', { asset: BRAMBLE, scaleMin: 0.6, scaleMax: 1.5, variants: 3 }, 4, 0);
 L('canes', 'curves', 'along', 'curves');
 L('along', 'points', 'jitter', 'points');
 L('jitter', 'points', 'align', 'points');
 L('align', 'points', 'sprigs', 'points');
 X('along', 'count', 'Sprigs per cane');
 X('canes', 'count', 'Canes');
 X('jitter', 'position', 'Spread');
});

/* phase 2 exit demo: ferns keep off the paths and follow moisture */
build('fernsAvoidPathsFollowMoisture', { title: 'Ferns avoid paths, follow moisture', domain: 'foliage', inputs: { height: [['ferns', 'height'], ['align', 'height'], ['paths', 'height']] }, outputs: { points: ['fern', 'points'], paths: ['paths', 'curves'], moisture: ['moisture', 'field'], allowed: ['allowed', 'field'] } }, ({ N, L, X }) => {
 N('wet', 'field.noise', { size: 100, res: 100, scale: 18, octaves: 3 }, 0, 0);
 N('moisture', 'field.remap', { inMin: 0.3, inMax: 0.7, outMin: 0, outMax: 1, clamp: true }, 1, 0);
 N('paths', 'ground.tracks', { count: 3, length: 70, step: 2, wander: 0.3, width: 1.2, area: 80 }, 0, 1);
 N('pathDist', 'field.distanceTo', { maxDist: 8 }, 1, 1);
 N('offPath', 'field.remap', { inMin: 1.5, inMax: 5, outMin: 0, outMax: 1, clamp: true }, 2, 1);
 N('allowed', 'field.math', { op: 'mul' }, 3, 0);
 N('ferns', 'scatter.scatterOnField', { count: 600, minDist: 0.6, thin: true }, 4, 0);
 N('align', 'scatter.align', { normal: 'surface', blend: 0.5, yaw: 'random', tilt: 5 }, 5, 0);
 N('fern', 'scatter.instanceOnPoints', { asset: FERN, scaleMin: 0.7, scaleMax: 1.4, variants: 3 }, 6, 0);
 L('wet', 'field', 'moisture', 'field');
 L('moisture', 'field', 'pathDist', 'like');
 L('paths', 'curves', 'pathDist', 'curves');
 L('pathDist', 'dist', 'offPath', 'field');
 L('moisture', 'field', 'allowed', 'a');
 L('offPath', 'field', 'allowed', 'b');
 L('allowed', 'field', 'ferns', 'density');
 L('ferns', 'points', 'align', 'points');
 L('align', 'points', 'fern', 'points');
 X('ferns', 'count', 'Fern count');
 X('offPath', 'inMax', 'Path clearance');
 X('moisture', 'inMin', 'Dry cut-off');
 X('paths', 'count', 'Paths');
});

/* L3: gen/forest.js forest() placement rebuilt from fine nodes */
build('legacyForest', {
 title: 'Forest placement (rebuilds legacy.forest)',
 domain: 'forest',
 equivalent: 'legacy.forest',
 tolerance: { count: 0.02, bbox: 0.01 },
 inputs: { height: [['density', 'height'], ['mix', 'height']], shore: [['density', 'shore'], ['mix', 'shore']] },
 outputs: { trees: ['pick', 'points'], density: ['density', 'density'], clearing: ['clear', 'clearing'], core: ['edges', 'core'] }
}, ({ N, L, X }) => {
 N('edges', 'forest.edges', { size: 300, res: 150 }, 0, 0);
 N('clear', 'forest.clearings', { amount: 0.4, size: 300, res: 150 }, 1, 0);
 N('density', 'forest.standDensity', { size: 300, res: 150 }, 2, 0);
 N('cand', 'scatter.scatterOnField', { count: 1500, thin: false, minCell: 1.5, keep: 2.5 }, 3, 0);
 N('mix', 'forest.speciesMix', { mix: 'mixed' }, 4, 0);
 N('pick', 'scatter.filter', { mode: 'dart', attr: 'rho', count: 1500 }, 5, 0);
 L('edges', 'core', 'clear', 'like');
 L('edges', 'core', 'density', 'core');
 L('clear', 'clearing', 'density', 'clearing');
 L('density', 'density', 'cand', 'density');
 L('cand', 'points', 'mix', 'points');
 L('edges', 'core', 'mix', 'core');
 L('clear', 'clearing', 'mix', 'clearing');
 L('mix', 'points', 'pick', 'points');
 X('edges', 'size', 'Area');
 X('clear', 'amount', 'Clearings');
 X('cand', 'count', 'Trees');
 X('cand', 'seed', 'Seed');
 X('pick', 'count', 'Tree cap');
 X('mix', 'mix', 'Species mix');
});

/* L3: gen/floor.js floorRules densities, logs and ferns rebuilt from fine nodes */
build('legacyFloor', {
 title: 'Forest floor rules (rebuilds legacy.floor)',
 domain: 'ground',
 equivalent: 'legacy.floor',
 tolerance: { count: 0.02, field: 0.01 },
 inputs: {
  height: [['slope', 'height'], ['hollow', 'height'], ['wells', 'like'], ['ferns', 'height']],
  trees: [['wells', 'trees'], ['logs', 'trees'], ['stumps', 'trees']],
  snow: [['fern', 'snow'], ['moss', 'snow'], ['mush', 'snow']],
  wet: [['fern', 'wet'], ['moss', 'wet'], ['mush', 'wet'], ['log', 'wet'], ['stump', 'wet'], ['plant', 'wet']]
 },
 outputs: { logs: ['logs', 'points'], stumps: ['stumps', 'points'], ferns: ['ferns', 'points'], fern: ['fern', 'density'], moss: ['moss', 'density'], mush: ['mush', 'density'], log: ['log', 'density'], stump: ['stump', 'density'], plant: ['plant', 'density'], occupancy: ['logs', 'occupancy'] }
}, ({ N, L, X }) => {
 N('slope', 'field.slope', { d: 0.75 }, 0, 0);
 N('hollow', 'field.hollow', { d: 2, lo: -0.02, hi: 0.12 }, 0, 1);
 N('wells', 'ground.treeWells', { crown: 4, trunk: 0.4, maxDist: 12, size: 100, res: 100 }, 0, 2);
 for (const [k, t] of ['fern', 'moss', 'mush', 'log', 'stump', 'plant'].entries()) {
  N(t, 'ground.layerStack', { layer: t, seed: 1, size: 100, res: 100 }, 1, k);
  L('slope', 'slope', t, 'slope');
  L('hollow', 'hollow', t, 'hollow');
  L('wells', 'cover', t, 'cover');
  L('wells', 'dist', t, 'trunkDist');
 }
 N('logs', 'ground.logs', { kind: 'log', amount: 1 }, 2, 0);
 N('stumps', 'ground.logs', { kind: 'stump', amount: 1 }, 2, 1);
 N('ferns', 'scatter.scatterOnField', { cell: 2.4, lmax: 1.1111, thin: false }, 2, 2);
 for (const [t, k] of [['logs', 'log'], ['stumps', 'stump']]) {
  L(k, 'density', t, 'density');
  L('slope', 'slope', t, 'slope');
  L('wells', 'dist', t, 'trunkDist');
 }
 L('fern', 'density', 'ferns', 'density');
 X('fern', 'seed', 'Seed');
 X('logs', 'amount', 'Logs');
 X('stumps', 'amount', 'Stumps');
});

/* phase 4 principle 2 proof: any asset fits any instance socket. Moss on old branch points, ferns on log points: same instanceOnPoints, different point source and asset */
build('mossOnLimbs', { title: 'Moss on limbs', domain: 'foliage', inputs: { height: [['align', 'height']] }, outputs: { points: ['moss', 'points'], asset: ['moss', 'asset'], limbs: ['limbs', 'curves'] } }, ({ N, L, X }) => {
 N('trunk', 'tree.trunk', { height: 12, segment: 0.3 }, 0, 0);
 N('limbs', 'tree.branchLevel', { level: 1, mode: 'spiral', count: 6, spacing: 0.7, start: 0.1, end: 0.8, angle: 80, lengthRel: 0.3, gravity: 0.1 }, 1, 0);
 N('old', 'scatter.pointsOnCurve', { mode: 'random', count: 6 }, 2, 0);
 N('jitter', 'scatter.jitter', { position: 0.05, yaw: 180, scale: 0.3 }, 3, 0);
 N('align', 'scatter.align', { normal: 'surface', blend: 0.2, yaw: 'random', tilt: 40 }, 4, 0);
 N('moss', 'scatter.instanceOnPoints', { asset: FERN, scaleMin: 0.12, scaleMax: 0.3, variants: 3 }, 5, 0);
 L('trunk', 'curves', 'limbs', 'parents');
 L('limbs', 'curves', 'old', 'curves');
 L('old', 'points', 'jitter', 'points');
 L('jitter', 'points', 'align', 'points');
 L('align', 'points', 'moss', 'points');
 X('old', 'count', 'Moss per limb');
 X('moss', 'scaleMax', 'Max size');
 X('limbs', 'count', 'Limbs');
});

build('fernsOnLogs', { title: 'Ferns on logs', domain: 'foliage', inputs: { height: [['align', 'height']] }, outputs: { points: ['fern', 'points'], asset: ['fern', 'asset'], logs: ['logs', 'points'] } }, ({ N, L, X }) => {
 N('trees', 'scatter.scatterOnField', { count: 80, minDist: 4, thin: true }, 0, 0);
 N('dens', 'field.noise', { size: 100, res: 50, scale: 30, octaves: 1 }, 0, 1);
 N('often', 'field.remap', { inMin: 0, inMax: 1, outMin: 0.9, outMax: 1, clamp: true }, 1, 1);
 N('logs', 'ground.logs', { amount: 3, kind: 'log' }, 1, 0);
 N('jitter', 'scatter.jitter', { position: 0.3, yaw: 180, scale: 0.3 }, 2, 0);
 N('align', 'scatter.align', { normal: 'surface', blend: 0.3, yaw: 'random', tilt: 10 }, 3, 0);
 N('fern', 'scatter.instanceOnPoints', { asset: FERN, scaleMin: 0.5, scaleMax: 1, variants: 3 }, 4, 0);
 L('dens', 'field', 'often', 'field');
 L('often', 'field', 'logs', 'density');
 L('often', 'field', 'trees', 'density');
 L('trees', 'points', 'logs', 'trees');
 L('logs', 'points', 'jitter', 'points');
 L('jitter', 'points', 'align', 'points');
 L('align', 'points', 'fern', 'points');
 X('trees', 'count', 'Trees');
 X('logs', 'amount', 'Logs');
 X('fern', 'scaleMax', 'Max size');
});
