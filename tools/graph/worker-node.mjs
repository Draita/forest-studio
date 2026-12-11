/* worker_threads entry for graph-check: same protocol as the browser worker in src/graph/core/worker.js */
import { parentPort } from 'node:worker_threads';
import { loadNodes, rootDir } from './loadNodes.mjs';
import { pathToFileURL } from 'node:url';
import { join } from 'node:path';

const registry = await loadNodes();
const { handleMessage } = await import(pathToFileURL(join(rootDir, 'src/graph/core/worker.js')).href);
parentPort.on('message', m => {
 const r = handleMessage(m, registry);
 parentPort.postMessage(r.msg, r.transfer);
});
