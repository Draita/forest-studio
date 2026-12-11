/* Writes src/graph/groups/world-default.json from src/graph/migrate.js buildWorld() with today's defaults.
   node tools/graph/gen-world.mjs         then check it: node tools/graph/gen-world.mjs --check (loads it through loadGraph; unknown node types of the not yet written wrappers only warn) */
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { loadNodes, rootDir } from './loadNodes.mjs';

const imp = p => import(pathToFileURL(join(rootDir, p)).href);
const registry = await loadNodes();
const { buildWorld } = await imp('src/graph/migrate.js');
const G = await imp('src/graph/core/graph.js');
const file = join(rootDir, 'src/graph/groups/world-default.json');
const json = buildWorld({});
if (process.argv.includes('--check')) {
 const { graph, warnings } = G.loadGraph(json, registry);
 console.log(`nodes ${graph.nodes.length} links ${graph.links.length} exposed ${graph.exposed.length}`);
 warnings.forEach(w => console.log('warn: ' + w));
} else {
 writeFileSync(file, JSON.stringify(json, null, 1) + '\n');
 console.log('wrote ' + file);
}
