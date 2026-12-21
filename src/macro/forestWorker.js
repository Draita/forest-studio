// Chunk worker: builds the sampler once from the macro grid, then answers { ix, iz } with buildChunk() (forestCore.js). Plain module worker, no DOM.
import { sampler } from './sample.js';
import { withAt } from './height.js';
import { riverEdge } from './riverNear.js';
import { buildChunk } from './forestCore.js';

let W, S, E;
self.onmessage = ({ data: m }) => {
 if (m.grid) {
  W = m.world;
  S = sampler(withAt(m.grid), { wx: m.wx, wz: m.wz, L0: m.L0 });
  E = riverEdge(m.grid.rivers, m.wx, m.wz);
  return;
 }
 const r = buildChunk(W, S, m.ix, m.iz, E);
 self.postMessage({ ...r, gen: m.gen }, [r.data.buffer]);
};
