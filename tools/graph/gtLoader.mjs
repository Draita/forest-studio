/* Node module hook that lets the real src/gen/terrain.js (GT: erosion, streams, river) run in plain Node for the equivalence check:
   'simplex-noise' (not installed, browser import map) -> src/graph/lib/noise.js (pure port), './snow.js' (pulls in three.js) -> a stub of its one constant.
   Used by world-fine-check.mjs:  register('./gtLoader.mjs', import.meta.url) */
import { pathToFileURL } from 'node:url';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const NOISE = pathToFileURL(join(ROOT, 'tools/graph/simplexShim.mjs')).href; /* createSimplex2D: simplex-noise 4.0.3 (scale 70.0) */
const SNOW = 'data:text/javascript,export const SNOW=[0.82,0.845,0.87]';

export async function resolve(specifier, context, next) {
 if (specifier === 'simplex-noise') return { url: NOISE, shortCircuit: true };
 if (specifier === './snow.js' && context.parentURL?.endsWith('/src/gen/terrain.js')) return { url: SNOW, shortCircuit: true };
 return next(specifier, context);
}
