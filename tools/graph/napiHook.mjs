/* resolve hook for needleReal.mjs: three/webgpu -> plain three, and @napi-rs/canvas from FS_NAPI (a node_modules/@napi-rs/canvas folder; this checkout has none of its own) */
import { pathToFileURL } from 'node:url';
import { join } from 'node:path';
export async function resolve(spec, ctx, next) {
 if (spec === '@napi-rs/canvas') return { url: pathToFileURL(join(process.env.FS_NAPI || 'C:/Users/Thijmen/Documents/forest-studio/.claude/worktrees/mtn-forest/node_modules/@napi-rs/canvas', 'index.js')).href, shortCircuit: true };
 return next(spec === 'three/webgpu' ? 'three' : spec, ctx);
}
