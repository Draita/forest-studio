/* Writes src/graph/groups/world-default.json (the default world: fine pure nodes) and src/graph/groups/world-fine.json (the same, kept for the L3 check)
   from src/graph/migrate.js buildWorld() / buildWorldFine() with today's defaults.
   node tools/graph/gen-world.mjs         then check them: node tools/graph/gen-world.mjs --check (loads both through loadGraph; unknown node types or params warn,
   both graphs (the default world is the fine one now) must load without any warning and without a legacy.* node in the terrain / water / fog / sky domains) */
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { loadNodes, rootDir } from './loadNodes.mjs';

const imp = p => import(pathToFileURL(join(rootDir, p)).href);
const registry = await loadNodes();
const { buildWorld, buildWorldFine } = await imp('src/graph/migrate.js');
const G = await imp('src/graph/core/graph.js');
const worlds = { 'world-default.json': buildWorld({}), 'world-fine.json': buildWorldFine({}, { forest: {} }) };
let bad = 0;
for (const [name, json] of Object.entries(worlds)) {
 const file = join(rootDir, 'src/graph/groups', name);
 if (process.argv.includes('--check')) {
  const { graph, warnings } = G.loadGraph(json, registry);
  console.log(`${name}: nodes ${graph.nodes.length} links ${graph.links.length} exposed ${graph.exposed.length}`);
  if (true) {
   warnings.forEach(w => console.log('FAIL warn: ' + w));
   const legacy = graph.nodes.filter(n => n.type.startsWith('legacy.') && /^(terrain|erosion|water|fog|sky|snowfall|weather)$/.test(n.type.slice(7)));
   legacy.forEach(n => console.log('FAIL legacy node in the fine graph: ' + n.type));
   bad += warnings.length + legacy.length;
  } else warnings.slice(0, 3).forEach(w => console.log('warn: ' + w));
 } else {
  writeFileSync(file, JSON.stringify(json, null, 1) + '\n');
  console.log('wrote ' + file);
 }
}
if (bad) process.exit(1);
