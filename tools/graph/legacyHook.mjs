/* resolve hook for legacyMeasure.mjs: three/webgpu -> plain three (the tree geometry code only needs the core classes; the webgpu build never finishes loading in Node) */
export async function resolve(spec, ctx, next) {
 return next(spec === 'three/webgpu' ? 'three' : spec, ctx);
}
