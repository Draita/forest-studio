// forest-studio: far-tree impostors. Each tree shape is baked once from the full-detail parts into a row of N side views (albedo + normals, premultiplied
// by coverage so the mips stay clean), then far instances draw one upright quad showing the view nearest the camera. Lit like any mesh (sun, fog, GI); raster
// only: the path tracer always keeps real trees.
import * as THREE from 'three/webgpu';
import { texture, uv, attribute, vec2, vec4, float, select, normalView, normalViewGeometry, cameraViewMatrix, fwidth, log2 } from 'three/tsl';

export const IMPN = 16; // views around the tree
const CPX = 96, // a view cell holds ~96x96 px whatever the crown's shape: impostors start ~120 m out, where few trees stand taller on screen; normals bake at half that
 BK = new WeakMap(), // source material -> [albedo, normal] bake materials
 Y = new THREE.Vector3(0, 1, 0),
 q0 = new THREE.Quaternion(),
 q1 = new THREE.Quaternion(),
 p0 = new THREE.Vector3(),
 s0 = new THREE.Vector3(),
 d0 = new THREE.Vector3();
const loaded = t => !t || (t.image?.width > 1 && t.image.complete !== false);
const bakeMats = m => {
 if (BK.has(m)) return BK.get(m);
 const o = { side: THREE.DoubleSide, alphaTest: m.alphaTest || 0, vertexColors: m.vertexColors },
  a = new THREE.MeshBasicNodeMaterial({ ...o, map: m.map, color: m.color }),
  n = new THREE.MeshBasicNodeMaterial(o),
  v = normalView.normalize();
 n.colorNode = vec4(select(v.z.lessThan(0), v.negate(), v).mul(0.5).add(0.5), 1); // ortho bake camera on +z: view space is the quad's own frame; back faces turned toward it
 n.opacityNode = m.map ? texture(m.map).a : float(1);
 const r = [a, n];
 BK.set(m, r);
 return r;
};
// the quad material over the baked atlases (dw x dh px: the albedo atlas). iv: view index node, Z: view-space normal of the quad (the bake's +z)
export function impMat(tA, tN, dw, dh, iv, Z) {
 const u2 = vec2(uv().x.add(iv).div(IMPN), uv().y.oneMinus()), // render-target rows run top-down
  A = texture(tA, u2),
  Nt = texture(tN, u2),
  a = A.a.max(1e-3),
  nq = Nt.xyz.div(Nt.a.max(1e-3)).mul(2).sub(1), // un-premultiply
  X = cameraViewMatrix.mul(vec4(0, 1, 0, 0)).xyz.cross(Z).normalize(),
  mat = new THREE.MeshStandardNodeMaterial({ roughness: 0.9, metalness: 0, alphaHash: true });
 // needles thinner than a texel bake as faint alpha (and mips average it further), so a hashed far crown thins to a haze next to the
 // mesh it stands in for: lift coverage x1.3 plus 35% a mip level (after Golus' mip-scaled alpha)
 const ml = log2(fwidth(u2.x).mul(dw).max(fwidth(u2.y).mul(dh)).max(1));
 mat.colorNode = vec4(A.rgb.div(a), A.a.mul(ml.mul(0.35).add(1.3)).min(1));
 mat.normalNode = X.mul(nq.x).add(Z.cross(X).mul(nq.y)).add(Z.mul(nq.z)).normalize();
 return mat;
}
// parts: [[geometry, material], ...] of one tree shape in its local space. Returns { get } : get(R) bakes on first call (null while a texture is still loading,
// retried after a second), then gives { geo, mat, bill, ym }; re-bakes when a part's vertex colours change in place (wind plaster, rime), meanwhile the old bake
let win = 0,
 spent = 0,
 wait = false;
export const impWait = () => wait && !(wait = false); // some impostor still to bake: true once, then the caller re-runs its LOD pass
const CACHE = new Map(); // one bake per geometry + material set, shared by every layer that grew the same shape
/* the bake scenes: three keeps a render object per bake mesh in a strong Set until its geometry or material is disposed, which kept the shape's arrays alive (3904 of them, 116 MB, after 5 scene switches).
   Released once per scene replace (main.js applyState), not after each bake: that would drop the bake pipelines and recompile them for every shape */
const BAKED = [];
export const impRelease = () => BAKED.splice(0).forEach(sc => sc.traverse(m => m.isMesh && m.dispatchEvent({ type: 'dispose' })));
export function impostor(parts) {
 const key = parts.map(([g, m]) => g.id + ':' + m.id).join();
 if (CACHE.has(key)) return CACHE.get(key);
 let I = null,
  fail = -1e9;
 const ver = () => parts.map(([g]) => g.attributes.color?.version).join();
 const get = R => {
  const t0 = performance.now();
  const cv = ver();
  if (I?.cv === cv) return I;
  if (t0 - fail < 1000) return (wait = true), I;
  if (t0 - win > 150) (win = t0), (spent = 0);
  if (spent > 20 || !parts.every(([, m]) => loaded(m.map))) return (wait = true), spent > 20 || (fail = t0), I; // over this window's bake budget, or a texture still loading: impWait() asks for another LOD pass
  const bb = new THREE.Box3();
  parts.forEach(([g]) => bb.union((g.boundingBox ?? g.computeBoundingBox(), g.boundingBox)));
  const r = Math.hypot(Math.max(-bb.min.x, bb.max.x), Math.max(-bb.min.z, bb.max.z)) * 1.02,
   y0 = bb.min.y,
   h = bb.max.y - y0,
   sa = Math.sqrt((2 * r) / h),
   cw = Math.max(8, Math.round((CPX * sa) / 4) * 4),
   ch = Math.max(8, Math.round(CPX / sa / 4) * 4),
   cam = new THREE.OrthographicCamera(-IMPN * r, IMPN * r, bb.max.y, y0, 0.01, 40 * r + 10);
  cam.position.z = 20 * r + 5;
  cam.updateMatrixWorld();
  // baked through a throwaway 4x MSAA target into plain 8-bit ones (albedo sRGB) that keep only their colour and mips: ~1 MB a shape instead of ~60
  const rt = (cs, o, s = cs === THREE.SRGBColorSpace ? 1 : 2) => {
   const t = new THREE.RenderTarget((cw * IMPN) / s, ch / s, o);
   Object.assign(t.texture, { colorSpace: cs, generateMipmaps: !o.samples, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, anisotropy: 4 });
   return t;
  },
   cs = [THREE.SRGBColorSpace, THREE.NoColorSpace],
   rts = cs.map(c => rt(c, { depthBuffer: false }));
  const prt = R.getRenderTarget(),
   pc = R.getClearColor(new THREE.Color()),
   pa = R.getClearAlpha(),
   pt = R.toneMapping;
  R.setClearColor(0, 0);
  R.toneMapping = THREE.NoToneMapping;
  [0, 1].forEach(w => {
   const sc = new THREE.Scene();
   for (let k = 0; k < IMPN; k++) {
    const c = new THREE.Group();
    c.rotation.y = (-k * 2 * Math.PI) / IMPN;
    c.position.x = (k + 0.5 - IMPN / 2) * 2 * r;
    parts.forEach(([g, m]) => c.add(new THREE.Mesh(g, bakeMats(m)[w])));
    sc.add(c);
   }
   const tmp = rt(cs[w], { samples: 4 });
   R.setRenderTarget(tmp);
   R.clear();
   R.render(sc, cam);
   BAKED.push(sc);
   R.initRenderTarget(rts[w]);
   R.copyTextureToTexture(tmp.texture, rts[w].texture); // level 0: the copy rebuilds the mips
   tmp.dispose();
  });
  R.setRenderTarget(prt);
  R.setClearColor(pc, pa);
  R.toneMapping = pt;
  const geo = new THREE.PlaneGeometry(2 * r, h).translate(0, y0 + h / 2, 0),
   mat = impMat(rts[0].texture, rts[1].texture, cw * IMPN, ch, attribute('iv', 'float'), normalViewGeometry);
  mat.name = 'impostor';
  geo.computeBoundingSphere();
  // instance matrix M (parent space) seen from c (parent space) -> the quad's matrix into out, returns the view index
  const bill = (M, c, out) => {
   M.decompose(p0, q0, s0);
   d0.subVectors(c, p0).applyQuaternion(q1.copy(q0).invert());
   const k = (Math.round((Math.atan2(d0.x, d0.z) * IMPN) / (2 * Math.PI)) + IMPN) % IMPN;
   out.compose(p0, q0.multiply(q1.setFromAxisAngle(Y, (k * 2 * Math.PI) / IMPN)), s0);
   return k;
  };
  spent += performance.now() - t0;
  /* ponytail: other layers may still draw the old bake until their next sync picks up the new one; freed after 2 s, a timer, not a real use count */
  const old = I;
  old && setTimeout(old.free, 2000);
  return (I = { cv, geo, mat, bill, ym: y0 + h / 2, r, h, tex: [rts[0].texture, rts[1].texture], dim: [cw * IMPN, ch], free: () => (rts.forEach(t => t.dispose()), mat.dispose(), geo.dispose()) });
 };
 CACHE.set(key, { get });
 /* dropped when the first geometry or any part material (per-layer ones too) is disposed; the listeners go with it, so long-lived shared materials don't keep dead shapes alive */
 const src = [parts[0][0], ...new Set(parts.map(([, m]) => m))];
 const drop = () => {
  CACHE.delete(key);
  I?.free();
  I = null;
  src.forEach(o => o.removeEventListener('dispose', drop));
 };
 src.forEach(o => o.addEventListener('dispose', drop));
 return CACHE.get(key);
}
// the level-3 InstancedMesh's own geometry: the shape's quad plus a per-instance view index
export const impGeo = (im, I) => {
 let g = im.userData.ig;
 if (g?.userData.src !== I || g.attributes.iv.count < im.instanceMatrix.count) {
  g?.dispose(); /* the old one's view index; the shared quad and index of I.geo upload again on their next draw */
  g = new THREE.BufferGeometry();
  for (const k in I.geo.attributes) g.setAttribute(k, I.geo.attributes[k]);
  g.setIndex(I.geo.index);
  g.setAttribute('iv', new THREE.InstancedBufferAttribute(new Float32Array(im.instanceMatrix.count), 1));
  g.boundingSphere = I.geo.boundingSphere;
  g.userData.src = I;
  im.userData.ig = g;
 }
 return g;
};
