// Chunk worker: builds the sampler once from the macro grid, then answers { ix, iz } with buildChunk() (forestCore.js). Plain module worker, no DOM.
import { sampler } from './sample.js';
import { withAt } from './height.js';
import { riverEdge } from './riverNear.js';
import { buildChunk } from './forestCore.js';
import { canopyRows } from './canopy.js';
import { buildTile } from './farStandsCore.js';

let W, S, E;
self.onmessage = ({ data: m }) => {
 if (m.grid) {
  W = { ...m.world, wx: m.wx, wz: m.wz };
  S = sampler(withAt(m.grid), { wx: m.wx, wz: m.wz, L0: m.L0 });
  E = riverEdge(m.grid.rl, m.wx, m.wz);
  return;
 }
 if (m.st) {
  const canopy = canopyRows(W, S, m.st, m.j0, m.j1);
  self.postMessage({ canopy, st: m.st, j0: m.j0, gen: m.gen }, [canopy.buffer]);
  return;
 }
 if (m.stand) {
  const stand = buildTile(W, S, E, m.slice, m.ix, m.iz);
  self.postMessage({ stand, gen: m.gen }, [stand.data.buffer]);
  return;
 }
 const r = buildChunk(W, S, m.ix, m.iz, E);
 self.postMessage({ ...r, gen: m.gen }, [r.data.buffer]);
};
