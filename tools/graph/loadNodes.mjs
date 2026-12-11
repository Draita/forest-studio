/* Node-side node loader: walks src/graph/nodes/**.js and registers every default export. Used by graph-check and worker-node. */
import { readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const walk = d => readdirSync(d, { withFileTypes: true }).flatMap(e => e.isDirectory() ? walk(join(d, e.name)) : e.name.endsWith('.js') ? [join(d, e.name)] : []);

let cached = null;
export async function loadNodes() {
 if (cached) return cached;
 const { registry } = await import(pathToFileURL(join(ROOT, 'src/graph/core/registry.js')).href);
 const mods = [];
 for (const f of walk(join(ROOT, 'src/graph/nodes')).sort()) mods.push(await import(pathToFileURL(f).href));
 registry.registerAll(mods);
 cached = registry;
 return registry;
}
export const rootDir = ROOT;
