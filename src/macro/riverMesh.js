/* Macro river ribbons (plan 3b): one static mesh of flat frozen strips along the macro rivers (rivers.js ribbons), 0.25 m over the lowest ground
   across the channel, rebuilt on each world publish. Discarded inside max(|x|, |z|) < 450, where the window carves and draws its own river
   (handed in as its riverPath, field.js riverT), so the two meet on the edge. Far away the strips are lifted a little with distance, because the
   coarse chunk triangles sit above the true valley floor. Not for the tracer: userData.noTrace, hidden while it walks the scene. */
import * as THREE from 'three/webgpu';
import { mix, positionLocal, positionWorld, cameraPosition, materialColor, vec3, length, max, abs, attribute, smoothstep } from 'three/tsl';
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
 const lines = ribbons(macro.grid).map(smooth);
 const { P, I } = ribbonGeo(lines, macro.S.M, wx, wz);
 const M = macro.S.M;
 const TL = (macro.world.treeline ?? 1800) + 100;
 const fade = new Float32Array(P.length / 3);
 let v = 0;
 for (const l of lines) {
  /* taper the width to 0 over the last 30 m of each end (arc length), then sit the pair at the lowest ground across the channel + 0.15 m so no bank pokes through */
  const al = [0];
  for (let i = 1; i < l.length; i++) al.push(al[i - 1] + Math.hypot(l[i][0] - l[i - 1][0], l[i][1] - l[i - 1][1]));
  for (let i = 0; i < l.length; i++, v += 2) {
   const f = Math.min(1, al[i] / 30, (al[l.length - 1] - al[i]) / 30);
   const cx = (P[v * 3] + P[v * 3 + 3]) / 2, cz = (P[v * 3 + 2] + P[v * 3 + 5]) / 2;
   for (const k of [v, v + 1]) {
    P[k * 3] = cx + (P[k * 3] - cx) * f;
    P[k * 3 + 2] = cz + (P[k * 3 + 2] - cz) * f;
   }
   /* the drawn chunk is linear between vertices 5-40 m apart, so across a V channel it sits ABOVE the true bed: take the highest ground over the channel and 12 m beyond each bank */
   const ex = P[v * 3] - cx, ez = P[v * 3 + 2] - cz, el = Math.hypot(ex, ez) || 1, ux = ex / el, uz = ez / el;
   let y = M(cx, cz);
   for (const t of [-1, 1]) {
    y = Math.max(y, M(cx + t * ux * (el + 12), cz + t * uz * (el + 12)), M(cx + t * ux * el, cz + t * uz * el));
   }
   y += 0.3;
   P[v * 3 + 1] = y;
   P[v * 3 + 4] = y;
   fade[v] = fade[v + 1] = y > TL ? 0 : 1;
  }
 }
 const keep = Array.from(I);
 const geo = new THREE.BufferGeometry();
 geo.setAttribute('position', new THREE.BufferAttribute(P, 3));
 geo.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(P.length).map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
 geo.setAttribute('side', new THREE.BufferAttribute(new Float32Array(P.length / 3).map((_, i) => (i % 2 ? -1 : 1)), 1));
 geo.setAttribute('fade', new THREE.BufferAttribute(fade, 1));
 geo.setIndex(new THREE.BufferAttribute(new Uint32Array(keep), 1));
 geo.computeBoundingSphere();
 if (!mesh) {
  const m = new THREE.MeshPhysicalNodeMaterial();
  m.color.setRGB(0.17, 0.2, 0.23); // snow-dusted: seen from above a dark flat strip read as a grey slab on the snow
  /* snow-dusted ice in the terrain's light: the window's ice strip is mostly snow cover, so the ribbon takes the macro ground's sheen, sss glow and shadow grid */
  m.roughness = 0.7;
  m.metalness = 0;
  m.sheen = 0.35;
  m.sheenRoughness = 0.7;
  m.sheenColor = new THREE.Color('#dde8f3');
  m.emissiveNode = sssN;
  m.colorNode = mix(materialColor, vec3(0.5, 0.52, 0.54), smoothstep(0.45, 1.0, abs(attribute('side')))).mul(macroLit());
  m.transparent = true;
  m.opacityNode = smoothstep(1.0, 0.6, abs(attribute('side'))).mul(attribute('fade'));
  m.side = THREE.DoubleSide;
  m.polygonOffset = true;
  m.polygonOffsetFactor = -2;
  m.polygonOffsetUnits = -2;
  /* 0.06 % of the camera distance over the coarse far chunks */
  m.positionNode = positionLocal.add(vec3(0, length(positionLocal.xz.sub(cameraPosition.xz)).mul(0.0004).add(0.3), 0));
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
