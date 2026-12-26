/* The material of the forest's far quads (forest.js impMatFor, farStands.js). The renderer's depth is logarithmic, and three writes it per pixel: a shader that writes its own depth is run in full before the depth test, so every
   quad behind a ridge or behind a nearer tree was shaded for nothing (view k of the 10 km map: 5.6 screens of quads a frame, 1.9 of them pass the test). A quad that faces the camera is flat in depth, so its corners' logarithmic
   depth is exact enough (under 0.4 m on the stands' cards, tools/graph/macro-farstands-check.mjs 12) and the graphics card's own early test works again. It needs the ground in the depth buffer first: ORDER.
   Whether a pixel is there at all goes in maskNode, not opacityNode: the mask is tested before the colour, the snow and the normals are read. */
import * as THREE from 'three/webgpu';
import { positionView, cameraNear, cameraFar, viewZToLogarithmicDepth, vec4 } from 'three/tsl';

/* renderOrder: after everything solid (0), the single trees before the stands that stand among and behind them */
export const ORDER = { trees: 1, stands: 2 };
/* only in Live's scene pass (it has several targets, an MRT): the water's mirrors (live/planar.js) cut the scene at the water with their projection's own depth, so there and in the editor three's way stays */
const log = b => b.renderer.logarithmicDepthBuffer === true && b.camera.isPerspectiveCamera === true && b.renderer.getMRT() !== null;
export class CardMaterial extends THREE.MeshStandardNodeMaterial {
 constructor(p) {
  super({ roughness: 0.9, metalness: 0, side: THREE.DoubleSide, ...p });
 }
 setupModelViewProjection(b) {
  const c = super.setupModelViewProjection(b);
  return log(b) ? vec4(c.xy, viewZToLogarithmicDepth(positionView.z.min(cameraNear.negate()), cameraNear, cameraFar).mul(c.w), c.w) : c;
 }
 setupDepth(b) {
  if (!log(b)) super.setupDepth(b);
 }
}
