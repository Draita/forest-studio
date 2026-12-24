/* Dedicated macro worker (plan 2a, 2d): macroGrid, then the sun-shadow and wind-exposure line marches on the grid it holds.
   in: { id, type: 'grid', world } | { id, type: 'sky' } (the sky view of the held grid, skyview.js: ~1 s, out { id, sky: { v, n, cell, ms } })
   | { id, type: 'grid', world } | { id, type: 'horizon', world, wx, wz } | { id, type: 'load', g } | { id, type: 'shade', sun: [azimCompass, elev], wind }
   out: { id, g } | { id, hz } | { id, shadow, expo } | { id, error }. Not the graph WorkerPool. */
import { macroGrid, plain } from './height.js';
import { horizonGrid } from './horizon.js';
import { sunShadow, exposure } from './shadow.js';
import { skyView } from './skyview.js';
import { NF, FCELL } from './fine.js';

let G = null;
self.onmessage = ({ data: { id, type, world, g, sun, wind, wx, wz } }) => {
 try {
  if (type === 'grid') {
   G = macroGrid(world);
   self.postMessage({ id, g: plain(G) });
  } else if (type === 'load') {
   G = g;
   self.postMessage({ id });
  } else if (type === 'sky') {
   const sky = G?.hf ? skyView(G.hf, NF, FCELL) : null;
   self.postMessage({ id, sky }, sky ? [sky.v.buffer] : []);
  } else if (type === 'horizon') {
   const hz = horizonGrid(world, G, wx, wz);
   self.postMessage({ id, hz }, hz ? [hz.buffer] : []);
  } else {
   const shadow = sunShadow(G, sun[0], sun[1]);
   const expo = exposure(G, wind);
   self.postMessage({ id, shadow, expo }, [shadow.buffer, expo.buffer]);
  }
 } catch (e) {
  self.postMessage({ id, error: e.message || String(e) });
 }
};
