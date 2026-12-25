/* the real conifer needle atlas and trees in plain node (no browser, no graphics card): a real 2D canvas (tools/headless/shims.mjs on @napi-rs/canvas) under gen/trees.js.
   const { needleTex, frostTex, groupVariant, REAL, tex } = await loadReal();  needleTex().mipmaps: [{ data RGBA bottom-up, width, height }] with the app's coverage-kept alpha */
export async function loadReal() {
 const { register } = await import('node:module');
 register('./napiHook.mjs', import.meta.url);
 const S = await import('../headless/shims.mjs');
 S.patchContext();
 S.installFetch();
 globalThis.location = { protocol: 'http:' };
 globalThis.window = globalThis;
 const mk = t => (t === 'canvas' ? S.make2d(300, 150) : { style: {}, addEventListener() {}, removeEventListener() {} });
 globalThis.document = { createElement: mk, createElementNS: (n, t) => mk(t) };
 const THREE = await import('three');
 const { loadImage } = await import('@napi-rs/canvas');
 THREE.ImageLoader.prototype.loadAsync = async function (u) { const f = S.localFile(u); if (!f) throw new Error('no ' + u); return loadImage(f); };
 const { loadNodes } = await import('./loadNodes.mjs');
 await loadNodes();
 const T = await import('../../src/gen/trees.js');
 const G = await import('../../src/graph/sinks/groupGeo.js');
 return { needleTex: T.needleTex, frostTex: T.frostTex, REAL: T.REAL, groupVariant: G.groupVariant, treeGeo: T.treeGeo };
}
