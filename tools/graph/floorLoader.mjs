/* Node module hook for ground-floor-check: runs the REAL src/gen/floor.js and its frozen original (ref/floor.ref.js) in plain Node.
   three / three/webgpu / three/addons -> the three.js install named by FOREST_THREE (a node_modules/three folder), 'simplex-noise' -> src/graph/lib/noise.js,
   './props.js' (scanned bark meshes: needs a browser) -> ref/props.stub.js, which builds deterministic stand-in meshes. */
import { pathToFileURL, fileURLToPath } from 'node:url';
import { join, dirname } from 'node:path';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const THREE = process.env.FOREST_THREE;
const u = p => pathToFileURL(p).href;

export async function resolve(specifier, context, next) {
 if (specifier === 'simplex-noise') return { url: u(join(ROOT, 'src/graph/lib/noise.js')), shortCircuit: true };
 if (specifier === './props.js' && /gen\/floor\.js$|floor\.ref\.js$/.test(context.parentURL || '')) return { url: u(join(ROOT, 'tools/graph/ref/props.stub.js')), shortCircuit: true };
 if ((specifier === './snow.js' || specifier === './lod.js') && /gen\/frost\.js$/.test(context.parentURL || '')) return { url: u(join(ROOT, 'tools/graph/ref/frost.deps.js')), shortCircuit: true };
 if (THREE && (specifier === 'three' || specifier === 'three/webgpu')) return { url: u(join(THREE, 'build/three.module.js')), shortCircuit: true };
 if (THREE && specifier.startsWith('three/addons/')) return { url: u(join(THREE, 'examples/jsm', specifier.slice(13))), shortCircuit: true };
 return next(specifier, context);
}
