/* Writes src/graph/graphs/town-old.json and town-modern.json. Run: node tools/graph/buildTownGraphs.mjs */
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { loadNodes, rootDir } from './loadNodes.mjs';

const reg = await loadNodes();
const G = await import(pathToFileURL(join(rootDir, 'src/graph/core/graph.js')).href);

const make = (nodes, links) => {
 const g = G.createGraph(1);
 nodes.forEach(([id, type, params, pos]) => G.add(g, type, { id, params, pos }, reg));
 links.forEach(([a, as, b, bs]) => G.link(g, a, as, b, bs, reg));
 return G.saveGraph(g);
};

const old = make([
 ['height', 'city.input', { name: 'height' }, [0, 0]],
 ['river', 'city.input', { name: 'river' }, [0, 120]],
 ['sites', 'city.townSites', {}, [0, 260]],
 ['wards', 'city.wards', {}, [260, 260]],
 ['wall', 'city.wall', {}, [520, 260]],
 ['streets', 'city.streets', {}, [780, 200]],
 ['blocks', 'city.blocks', {}, [1040, 260]],
 ['lots', 'city.lots', {}, [1300, 260]],
 ['specs', 'city.lotSpecs', {}, [1560, 260]]
], [
 ['sites', 'sites', 'wards', 'sites'],
 ['wards', 'wards', 'wall', 'wards'],
 ['wards', 'wards', 'streets', 'wards'],
 ['wall', 'wall', 'streets', 'wall'],
 ['height', 'field', 'streets', 'height'],
 ['river', 'field', 'streets', 'river'],
 ['wards', 'wards', 'blocks', 'wards'],
 ['streets', 'streets', 'blocks', 'streets'],
 ['wall', 'wall', 'blocks', 'wall'],
 ['blocks', 'blocks', 'lots', 'blocks'],
 ['streets', 'streets', 'lots', 'streets'],
 ['wards', 'wards', 'lots', 'wards'],
 ['height', 'field', 'lots', 'height'],
 ['lots', 'lots', 'specs', 'lots']
]);

const modern = make([
 ['height', 'city.input', { name: 'height' }, [0, 0]],
 ['river', 'city.input', { name: 'river' }, [0, 120]],
 ['tensor', 'city.tensorField', {}, [260, 60]],
 ['roads', 'city.streamlines', { dsepMajor: 55, dsepMinor: 28 }, [520, 60]],
 ['blocks', 'city.roadBlocks', { minArea: 150 }, [780, 60]],
 ['lots', 'city.lots', { frontage: 14, maxDepth: 30, minArea: 90, setback: 5 }, [1040, 60]],
 ['specs', 'city.lotSpecs', {}, [1300, 60]]
], [
 ['height', 'field', 'tensor', 'height'],
 ['river', 'field', 'tensor', 'river'],
 ['tensor', 'tensor', 'roads', 'tensor'],
 ['roads', 'roads', 'blocks', 'roads'],
 ['blocks', 'blocks', 'lots', 'blocks'],
 ['height', 'field', 'lots', 'height'],
 ['lots', 'lots', 'specs', 'lots']
]);

writeFileSync(join(rootDir, 'src/graph/graphs/town-old.json'), JSON.stringify(old, null, 1) + '\n');
writeFileSync(join(rootDir, 'src/graph/graphs/town-modern.json'), JSON.stringify(modern, null, 1) + '\n');
console.log('wrote town-old.json, town-modern.json');
