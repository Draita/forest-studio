/*
 * sinks/groupGeo.js - a species group tree (lib/treeGroups.js growGroup -> tree.treeOutput geometry) as a variant of main.js builders.trees: the same { b, l, map } object gen/trees.js treeGeo returns,
 * so placement, LOD, wind and wells stay the builder's. part 0 (bark) -> b, parts 1 / 2 (needles / leaves) -> l (drawn when the layer's Leaves is on).
 *
 *   groupVariant(p, seed, hh, bc, host) -> { b, l, map, grp: true } | null     host = { needleTex, twigTex }: the card textures of the conifer needles and the broadleaf twig cards
 * Vertex colours as sinks/tree.js applyTree: the bark tint bc (Color | null) and the layer's snow on up-facing normals.
 */
import * as THREE from 'three/webgpu';
import { growGroup, foliageOf } from '../lib/treeGroups.js';

const sst = (a, b, x) => {
 const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
 return t * t * (3 - 2 * t);
};

export function groupVariant(p, seed, hh, bc, host) {
 const geo = growGroup(p, seed, hh);
 if (!geo) return null;
 const snow = p.snow ?? 0.5;
 const n = geo.position.length / 3;
 const part = geo.attrs.part;
 const col = new Float32Array(n * 3);
 const tint = bc ? [bc.r, bc.g, bc.b] : [1, 1, 1];
 for (let i = 0; i < n; i++) {
  const w = snow * sst(0.2, 0.75, geo.normal[3 * i + 1]) * (part[i] === 0 ? 0.85 : 0.7);
  for (let d = 0; d < 3; d++) col[3 * i + d] = (part[i] === 0 ? tint[d] : 1) * (1 - w) + w;
 }
 const out = [null, null];
 const idx = [[], []];
 for (let k = 0; k < geo.index.length; k += 3) idx[part[geo.index[k]] === 0 ? 0 : 1].push(geo.index[k], geo.index[k + 1], geo.index[k + 2]);
 /* each part gets its own compact vertex set (the LOD, the far stand-in and the bounds read every vertex of a geometry) */
 idx.forEach((I, q) => {
  const map = new Int32Array(n).fill(-1);
  let m = 0;
  for (const v of I) if (map[v] < 0) map[v] = m++;
  const take = (src, k) => {
   const a = new Float32Array(m * k);
   for (let v = 0; v < n; v++) if (map[v] >= 0) a.set(src.subarray(v * k, v * k + k), map[v] * k);
   return new THREE.BufferAttribute(a, k);
  };
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', take(geo.position, 3));
  g.setAttribute('normal', take(geo.normal, 3));
  g.setAttribute('uv', take(geo.uv, 2));
  g.setAttribute('color', take(col, 3));
  /* the Tree Output wind attributes ride along for sinks/windsway.js bakeTreeWind (lib/windbake.js bakeAttrs) */
  g.userData.nodeWind = { pivot: take(geo.attrs.pivot, 3).array, level: take(geo.attrs.level, 1).array, stiffness: take(geo.attrs.stiffness, 1).array, phase: take(geo.attrs.phase, 1).array };
  if (m) g.setIndex(new THREE.BufferAttribute(Uint32Array.from(I, v => map[v]), 1));
  g.computeBoundingBox();
  g.computeBoundingSphere();
  out[q] = m ? g : null;
 });
 if (!out[0]) return null;
 const con = foliageOf(p) === 'needle';
 const map = con ? host.needleTex() : (host.twigTex(/^(Bush|Trellis)/.test(p.preset) ? 'Oak' : p.preset.split(' ')[0], false)?.map ?? null);
 return { b: out[0], l: out[1] || new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array(0), 3)), map, grp: true };
}
