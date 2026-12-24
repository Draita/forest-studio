/* Node module hook for the wet-road check in street-kit-check: runs the REAL src/gen/streets.js in plain Node.
   three / three/webgpu / three/addons -> the three.js install named by FOREST_THREE (a node_modules/three folder); simplex-noise stays the real package. */
import { pathToFileURL } from 'node:url';
import { join } from 'node:path';

const THREE = process.env.FOREST_THREE;
const u = p => pathToFileURL(p).href;

export async function resolve(specifier, context, next) {
 if (THREE && (specifier === 'three' || specifier === 'three/webgpu')) return { url: u(join(THREE, 'build/three.module.js')), shortCircuit: true };
 if (THREE && specifier.startsWith('three/addons/')) return { url: u(join(THREE, 'examples/jsm', specifier.slice(13))), shortCircuit: true };
 /* the tree library loads textures through the DOM at import time; streets.js never calls it */
 if (specifier === '@dgreenheck/ez-tree') return { url: 'data:text/javascript,' + encodeURIComponent('export class Tree {}; export const TreePreset = {};'), shortCircuit: true };
 return next(specifier, context);
}
