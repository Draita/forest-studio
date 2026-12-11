// Field preview: paint a Field (TiledField) as a heat map on the terrain.
//   fieldToTexture(field, { lo, hi, max, alpha }) -> { tex: THREE.DataTexture, lo, hi, bounds: { x0, z0, x1, z1 } }   (pure texture, no scene needed)
//   fieldPreview.attach(scene, heightAt)   main.js hook: the overlay mesh follows the terrain through heightAt(x, z)
//   fieldPreview.show(field) / hide()      hover a Field socket -> show; leave -> hide
//   fieldPreview.on(fn)                    fn(result | null) on every change (a sink may draw the texture itself instead)
import * as THREE from 'three/webgpu';

// viridis-like ramp, 5 stops
const RAMP = [[68, 1, 84], [59, 82, 139], [33, 145, 140], [94, 201, 98], [253, 231, 37]];
const ramp = t => {
 const x = Math.min(0.9999, Math.max(0, t)) * (RAMP.length - 1),
  i = x | 0,
  f = x - i,
  a = RAMP[i],
  b = RAMP[i + 1];
 return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f];
};

export const heat = ramp;
export function fieldToTexture(field, { lo, hi, max = 512, alpha = 215 } = {}) {
 const sx = Math.max(1, Math.ceil(field.nx / max)),
  sz = Math.max(1, Math.ceil(field.nz / max)),
  w = Math.ceil(field.nx / sx),
  h = Math.ceil(field.nz / sz),
  v = new Float32Array(w * h);
 let mn = Infinity,
  mx = -Infinity;
 for (let j = 0; j < h; j++)
  for (let i = 0; i < w; i++) {
   const x = field.get(Math.min(field.nx - 1, i * sx), Math.min(field.nz - 1, j * sz));
   v[j * w + i] = x;
   if (Number.isFinite(x)) {
    if (x < mn) mn = x;
    if (x > mx) mx = x;
   }
  }
 lo ??= Number.isFinite(mn) ? mn : 0;
 hi ??= Number.isFinite(mx) ? mx : 1;
 const span = hi - lo || 1,
  d = new Uint8Array(w * h * 4);
 for (let k = 0; k < w * h; k++) {
  const x = v[k],
   o = k * 4;
  if (!Number.isFinite(x)) continue;
  const [r, g, b] = ramp((x - lo) / span);
  d[o] = r;
  d[o + 1] = g;
  d[o + 2] = b;
  d[o + 3] = alpha;
 }
 const tex = new THREE.DataTexture(d, w, h, THREE.RGBAFormat, THREE.UnsignedByteType);
 tex.magFilter = THREE.LinearFilter;
 tex.minFilter = THREE.LinearFilter;
 tex.colorSpace = THREE.SRGBColorSpace;
 tex.needsUpdate = true;
 return { tex, lo, hi, bounds: { x0: field.x0, z0: field.z0, x1: field.x0 + field.nx * field.cell, z1: field.z0 + field.nz * field.cell } };
}

let scene = null,
 heightAt = () => 0,
 mesh = null,
 cur = null;
const subs = new Set();
const N = 96;
function build(res) {
 const { x0, z0, x1, z1 } = res.bounds,
  pos = new Float32Array((N + 1) * (N + 1) * 3),
  uv = new Float32Array((N + 1) * (N + 1) * 2),
  idx = [];
 for (let j = 0; j <= N; j++)
  for (let i = 0; i <= N; i++) {
   const k = j * (N + 1) + i,
    x = x0 + ((x1 - x0) * i) / N,
    z = z0 + ((z1 - z0) * j) / N;
   pos.set([x, heightAt(x, z) + 0.15, z], k * 3);
   uv.set([i / N, j / N], k * 2);
   if (i < N && j < N) idx.push(k, k + N + 1, k + 1, k + 1, k + N + 1, k + N + 2);
  }
 const g = new THREE.BufferGeometry();
 g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
 g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
 g.setIndex(idx);
 return g;
}
export const fieldPreview = {
 attach(s, h) {
  scene = s;
  heightAt = h || heightAt;
 },
 show(field, o) {
  this.hide();
  cur = fieldToTexture(field, o);
  if (scene) {
   mesh = new THREE.Mesh(build(cur), new THREE.MeshBasicMaterial({ map: cur.tex, transparent: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2 }));
   mesh.frustumCulled = false;
   mesh.renderOrder = 50;
   mesh.name = 'fieldPreview';
   scene.add(mesh);
  }
  for (const f of subs) f(cur);
 },
 hide() {
  if (mesh) {
   scene?.remove(mesh);
   mesh.geometry.dispose();
   mesh.material.dispose();
   mesh = null;
  }
  cur?.tex.dispose();
  const was = cur;
  cur = null;
  if (was) for (const f of subs) f(null);
 },
 on: f => (subs.add(f), () => subs.delete(f)),
 get current() {
  return cur;
 }
};
