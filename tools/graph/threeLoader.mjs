/* Node module hook that lets src/gen/props.js + life.js (grass / fern / bramble / spruce builders) run headless for foliage-fine-check:
   'three' / 'three/webgpu' -> the build/three.core.js file named by env THREE_CORE (or node_modules/three/build/three.core.js); that file has no DOM / GPU code. three is a CDN import map here, so it is not in node_modules:
   download https://cdn.jsdelivr.net/npm/three@0.187.0/build/three.core.js and point THREE_CORE at it.
   'three/addons/...' (merge helpers, unused by those builders), 'simplex-noise' (only used by other builders) and './trees.js' (the heavy tree module: only CARDV / CARDI / WIND / TS are read) are stubbed.
   Used by foliage-fine-check.mjs:  register('./threeLoader.mjs', import.meta.url) */
import { pathToFileURL } from 'node:url';
import { existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
export const threeCore = () => process.env.THREE_CORE || (existsSync(join(ROOT, 'node_modules/three/build/three.core.js')) ? join(ROOT, 'node_modules/three/build/three.core.js') : null);
const stub = s => 'data:text/javascript,' + encodeURIComponent(s);
const STUB = {
 addons: stub('const f=()=>{throw new Error("stub")};export const mergeGeometries=f,mergeVertices=f,toCreasedNormals=f;'),
 simplex: stub('const f=()=>{throw new Error("stub")};export const createNoise2D=f,createNoise3D=f,createNoise4D=f;'),
 trees: stub('export const CARDV=6,CARDI=[0,1,4,0,4,3,1,2,5,1,5,4],WIND={},TS=1/900;')
};

export async function resolve(specifier, context, next) {
 if (specifier === 'three' || specifier === 'three/webgpu') return { url: pathToFileURL(threeCore()).href, shortCircuit: true };
 if (specifier.startsWith('three/addons/')) return { url: STUB.addons, shortCircuit: true };
 if (specifier === 'simplex-noise') return { url: STUB.simplex, shortCircuit: true };
 if (specifier === './trees.js' && /\/src\/gen\//.test(context.parentURL || '')) return { url: STUB.trees, shortCircuit: true };
 return next(specifier, context);
}
