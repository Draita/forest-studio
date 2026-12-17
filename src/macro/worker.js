/* Dedicated macro worker (plan 2a, 2d): macroGrid, then the sun-shadow and wind-exposure line marches on the grid it holds.
   in: { id, type: 'grid', world } | { id, type: 'load', g } | { id, type: 'shade', sun: [azimCompass, elev], wind }
   out: { id, g } | { id, shadow, expo } | { id, error }. Not the graph WorkerPool. */
import { macroGrid } from './height.js';
import { sunShadow, exposure } from './shadow.js';

let G = null;
/* the region lookup is a closure and cannot be cloned: shipped without it, rebuilt by world.js */
const plain = g => ({ ...g, regions: { s: g.regions.s, list: g.regions.list } });
self.onmessage = ({ data: { id, type, world, g, sun, wind } }) => {
 try {
  if (type === 'grid') {
   G = macroGrid(world);
   self.postMessage({ id, g: plain(G) });
  } else if (type === 'load') {
   G = g;
   self.postMessage({ id });
  } else {
   const shadow = sunShadow(G, sun[0], sun[1]);
   const expo = exposure(G, wind);
   self.postMessage({ id, shadow, expo }, [shadow.buffer, expo.buffer]);
  }
 } catch (e) {
  self.postMessage({ id, error: e.message || String(e) });
 }
};
