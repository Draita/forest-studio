/* Horizon ring mesh (plan 2g): one static mesh, 70 square rings from 5 km to 60 km x 288 points (about 40k triangles), a square hole at the macro edge.
   Heights come from horizon.js ringH (altitude - L0 = scene y); positions are offset by -wx, -wz like the macro chunks. Vertex colour: snow above a snowline that rises
   with distance, grey rock on steep faces, a dark forest tint below the treeline. Lit by the sun and sky from the normals only. Rebuilt on onHorizon (new grid or window). */
import * as THREE from 'three/webgpu';
import { attribute, vertexColor, mix as tMix, float } from 'three/tsl';
import { macro, onHorizon, onShade } from './world.js';
import { ringH, ringShadow, RIN, HH } from './horizon.js';
import { S } from '../state.js';
import { sstep } from '../lib/util.js';
import LOOK from './presets/look.json' with { type: 'json' };

const K = 70;
const SIDE = 72;
const P = SIDE * 4;
const { snow: SNOW, rock: ROCK, forest: FOREST } = LOOK.ring;
let mesh = null;
let tracing = false;
let sc = null;
const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);

function build() {
 const hz = macro.hz;
 const on = !!(hz && macro.world && macro.grid);
 if (mesh) mesh.visible = on && !tracing;
 if (!on) return;
 const { wx, wz, L0 } = macro.world;
 const g = macro.grid;
 const pos = new Float32Array(K * P * 3);
 const col = new Float32Array(K * P * 3);
 for (let k = 0; k < K; k++) {
  const r = RIN * Math.pow(HH / RIN, k / (K - 1));
  for (let p = 0; p < P; p++) {
   const s = (p / SIDE) | 0;
   const t = (((p % SIDE) / SIDE) * 2 - 1) * r;
   const x = s === 0 ? t : s === 1 ? r : s === 2 ? -t : -r;
   const z = s === 0 ? -r : s === 1 ? t : s === 2 ? r : -t;
   const c = (k * P + p) * 3;
   pos[c] = x - wx;
   pos[c + 1] = ringH(hz, g, x, z) - L0;
   pos[c + 2] = z - wz;
  }
 }
 const idx = [];
 for (let k = 0; k < K - 1; k++) {
  for (let p = 0; p < P; p++) {
   const a = k * P + p;
   const b = k * P + ((p + 1) % P);
   idx.push(a, b, a + P, b, b + P, a + P); /* counter-clockwise seen from above: normals up */
  }
 }
 const geo = new THREE.BufferGeometry();
 geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
 geo.setIndex(idx);
 geo.computeVertexNormals();
 const ny = geo.attributes.normal.array;
 const W = S.world;
 for (let i = 0; i < K * P; i++) {
  const r = Math.max(Math.abs(pos[i * 3] + wx), Math.abs(pos[i * 3 + 2] + wz));
  const h = pos[i * 3 + 1] + L0;
  const sl = W.snowline + (r - RIN) * 0.012;
  const steep = 1 - sstep(0.55, 0.85, ny[i * 3 + 1]);
  const c = mix(mix(mix(ROCK, FOREST, 1 - sstep(W.treeline - 250, W.treeline, h)), ROCK, steep * 0.8), SNOW, sstep(sl - 120, sl + 120, h) * (1 - 0.65 * steep));
  col.set(c, i * 3);
 }
 geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
 geo.setAttribute('shade', new THREE.BufferAttribute(new Float32Array(K * P).fill(1), 1));
 geo.computeBoundingSphere();
 if (!mesh) {
  const m = new THREE.MeshPhysicalNodeMaterial();
  m.vertexColors = true;
  m.roughness = 0.9;
  m.metalness = 0;
  m.colorNode = vertexColor().mul(tMix(float(LOOK.shadow), float(1), attribute('shade'))); /* 2g: the mountains' sun shadow, as the macro ground's (chunks.js shade) */
  mesh = new THREE.Mesh(geo, m);
  mesh.name = 'horizonRing';
  mesh.userData.noTrace = true;
  mesh.frustumCulled = false;
  sc.add(mesh);
 } else {
  mesh.geometry.dispose();
  mesh.geometry = geo;
 }
 mesh.visible = !tracing;
 shadeRing();
}
/* 2g: the ring's sun shadow (horizon.js ringShadow over the ring and the macro grid), again when the sun moves */
function shadeRing() {
 if (!mesh || !macro.hz || !macro.world) return;
 const { wx, wz, L0 } = macro.world, p = mesh.geometry.attributes.position.array, q = new Float32Array(p.length);
 for (let i = 0; i < p.length; i += 3) (q[i] = p[i] + wx), (q[i + 1] = p[i + 1] + L0), (q[i + 2] = p[i + 2] + wz);
 const a = mesh.geometry.attributes.shade;
 a.array.set(ringShadow(macro.hz, macro.grid, q, (180 - S.sun.azim + 360) % 360, S.sun.elev));
 a.needsUpdate = true;
}

export const initRing = scene => {
 sc = scene;
 onHorizon(build);
 onShade(shadeRing);
};
export const ringTrace = t => {
 tracing = t;
 if (mesh) mesh.visible = !t && !!macro.hz;
};
