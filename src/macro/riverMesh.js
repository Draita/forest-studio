/* Macro river ribbons (plan 3b): one static mesh of flat frozen strips along the macro rivers (rivers.js ribbons), 0.25 m over the lowest ground
   across the channel, rebuilt on each world publish. Discarded inside max(|x|, |z|) < 450, where the window carves and draws its own river
   (handed in as its riverPath, field.js riverT), so the two meet on the edge. Far away the strips are lifted a little with distance, because the
   coarse chunk triangles sit above the true valley floor. Not for the tracer: userData.noTrace, hidden while it walks the scene. */
import * as THREE from 'three/webgpu';
import { positionLocal, positionWorld, cameraPosition, materialColor, vec3, length, max, abs, attribute, smoothstep } from 'three/tsl';
import { sssN } from '../snowmat.js';
import { macroLit } from './chunks.js';
import { macro, onMacro } from './world.js';
import { ribbons, ribbonGeo } from './rivers.js';
import LOOK from './presets/look.json' with { type: 'json' };

/* Chaikin corner cutting (3 passes) so the polyline bends are round, then a slow width swell along the flow; width is a hash of arc length */
const smooth = l => {
 let q = l;
 for (let it = 0; it < 3; it++) {
  const o = [q[0]];
  for (let i = 0; i < q.length - 1; i++) {
   const a = q[i], b = q[i + 1];
   o.push([a[0] * 0.75 + b[0] * 0.25, a[1] * 0.75 + b[1] * 0.25, a[2] * 0.75 + b[2] * 0.25], [a[0] * 0.25 + b[0] * 0.75, a[1] * 0.25 + b[1] * 0.75, a[2] * 0.25 + b[2] * 0.75]);
  }
  o.push(q[q.length - 1]);
  q = o;
 }
 return q.map((p, i) => [p[0], p[1], p[2] * (0.75 + 0.5 * (0.5 + 0.5 * Math.sin(i * 0.11 + p[0] * 0.003)))]);
};

let mesh = null;
let sc = null;
let tracing = false;

function build() {
 const on = !!(macro.S && macro.grid);
 if (mesh) mesh.visible = on && !tracing;
 if (!on) return;
 const { wx, wz } = macro.world;
 const { P, I } = ribbonGeo(ribbons(macro.grid).map(smooth), macro.S.M, wx, wz);
 /* drop segments that would float or show as dashes: the strip is flat across, so on a slope one bank rises above it (white dashes) */
 const M = macro.S.M;
 for (let i = 0; i < P.length / 3; i++) P[i * 3 + 1] = M(P[i * 3], P[i * 3 + 2]) + 0.25; // every vertex follows the macro ground (the strip was flat across the channel and floated over or cut through slopes)
 const keep = [], bad = i => { const x = P[i * 3], z = P[i * 3 + 2]; return Math.abs(M(x, z) - P[i * 3 + 1]) > 0.7; };
 for (let k = 0; k < I.length; k += 6) if (![0, 1, 2, 5].some(j => bad(I[k + j]))) keep.push(...I.slice(k, k + 6));
 const geo = new THREE.BufferGeometry();
 geo.setAttribute('position', new THREE.BufferAttribute(P, 3));
 geo.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(P.length).map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
 geo.setAttribute('side', new THREE.BufferAttribute(new Float32Array(P.length / 3).map((_, i) => (i % 2 ? -1 : 1)), 1));
 geo.setIndex(new THREE.BufferAttribute(new Uint32Array(keep), 1));
 geo.computeBoundingSphere();
 if (!mesh) {
  const m = new THREE.MeshPhysicalNodeMaterial();
  m.color.setRGB(0.1, 0.12, 0.14); // snow-dusted: seen from above a dark flat strip read as a grey slab on the snow
  /* snow-dusted ice in the terrain's light: the window's ice strip is mostly snow cover, so the ribbon takes the macro ground's sheen, sss glow and shadow grid */
  m.roughness = 0.7;
  m.metalness = 0;
  m.sheen = 0.35;
  m.sheenRoughness = 0.7;
  m.sheenColor = new THREE.Color('#dde8f3');
  m.emissiveNode = sssN;
  m.colorNode = materialColor.mul(macroLit());
  m.transparent = true;
  m.opacityNode = smoothstep(1.0, 0.55, abs(attribute('side')));
  m.side = THREE.DoubleSide;
  m.polygonOffset = true;
  m.polygonOffsetFactor = -2;
  m.polygonOffsetUnits = -2;
  /* 0.06 % of the camera distance over the coarse far chunks */
  m.positionNode = positionLocal.add(vec3(0, length(positionLocal.xz.sub(cameraPosition.xz)).mul(0.0006), 0));
  /* the window cut as a mask, not alphaTest (Live would light the ribbon as a two-sided foliage card: chunks.js mkMat) */
  m.maskNode = max(abs(positionWorld.x), abs(positionWorld.z)).greaterThanEqual(450);
  mesh = new THREE.Mesh(geo, m);
  mesh.name = 'macroRivers';
  mesh.userData.noTrace = true;
  mesh.frustumCulled = false;
  sc.add(mesh);
 } else {
  mesh.geometry.dispose();
  mesh.geometry = geo;
 }
 mesh.visible = !tracing;
}

export const initRivers = scene => {
 sc = scene;
 onMacro(build);
};
export const riverTrace = t => {
 tracing = t;
 if (mesh) mesh.visible = !t && !!macro.S;
};
