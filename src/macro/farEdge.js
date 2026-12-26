/* The far forest as the SSR sees it when a reflected ray leaves the frame (live/pipe.js): the screen has no data there, so the water and ice showed sky where the 10 km world's forest stands.
   chunks.js hands over the ground's world map (G = canopy cover, 8 m texels) and switches `on` while the 10 km world is shown; with it off (every other scene) the post pass is unchanged. */
import * as THREE from 'three/webgpu';
import { uniform, texture, textureLoad, ivec2, mix, vec2, vec3, float, step, max, select, smoothstep } from 'three/tsl';
import { CM } from './canopy.js';

const dummy = new THREE.DataTexture(new Uint8Array([0, 0, 0, 0]), 1, 1, THREE.RGBAFormat, THREE.UnsignedByteType);
dummy.needsUpdate = true;
export const FE = { on: uniform(0), off: uniform(new THREE.Vector2()), node: texture(dummy) };
FE.loads = []; /* the sampler-free reads (coverAt) of the same texture: they follow the node's texture */
export const farEdgeSet = (tex, on, wx, wz) => {
 if (tex && FE.node.value !== tex) (FE.node.value = tex), FE.loads.forEach(n => (n.value = tex));
 FE.on.value = tex && on ? 1 : 0;
 FE.off.value.set(wx, wz);
};
/* forest share (0..1) met by the ray from world point p along unit direction d: 6 taps from 30 to 600 m. A tap counts where the ray is under the treetops (22 m plus a slope allowance of .12 per metre of distance, as the valley floor lies below the stands) */
export const farForest = (p, d, clip) => { /* clip(t): the clip position of the ray's point at t m; a point inside the frame does not count, the screen itself answers there */
 let f = float(0);
 for (const t of [30, 70, 130, 230, 380, 600]) {
  const q = p.xz.add(d.xz.mul(t)).add(FE.off);
  const cov = FE.node.sample(vec2(q.x.add(CM.HALF).div(2 * CM.HALF), q.y.add(CM.HALF).div(2 * CM.HALF))).level(0).g,
   c = clip(t), e = max(c.x.abs(), c.y.abs()).div(c.w.max(1e-3)), out = select(c.w.lessThan(0.01), float(1), smoothstep(0.94, 1.02, e));
  f = max(f, smoothstep(0.35, 0.65, cov).mul(step(d.y.mul(t), 22 + 0.12 * t)).mul(out));
 }
 return f.mul(FE.on);
};
export const FOREST_TINT = vec3(0.21, 0.29, 0.44); /* the forest's share of the sky colour: sRGB 45 55 70 against the sky 100 102 104 in the photo */
/* the canopy cover (0..1, 8 m texels) of the stand at a scene xz, bilinear by hand from four texel loads: no sampler (the crown materials sit near the 16 limit). The closed-stand measure of the crown bounce (skybake.js) */
export const coverAt = xz => worldAt(xz).g;
/* the same for all of the map (R the mountains' sun shadow, G cover) */
export const worldAt = xz => {
 const q = xz.add(FE.off), u = q.x.add(CM.HALF).div(CM.CELL).sub(0.5).clamp(0, CM.N - 1.001), v = q.y.add(CM.HALF).div(CM.CELL).sub(0.5).clamp(0, CM.N - 1.001),
  i = u.floor(), j = v.floor(), fx = u.sub(i), fz = v.sub(j),
  at = (a, b) => { const n = textureLoad(dummy, ivec2(i.add(a), j.add(b))); FE.loads.push(n); return n; };
 return mix(mix(at(0, 0), at(1, 0), fx), mix(at(0, 1), at(1, 1), fx), fz);
};
