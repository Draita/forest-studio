/*
 * lampGlow.js - the air glow of the street lamps: a soft halo round each lit lamp head and a faint cone of lit mist / snow under it (tuning: gen/lampGlow.json, data + geometry: gen/lampGlowData.js).
 * lampGlowMesh(heads) -> a Group (halo mesh + cone mesh, one draw each) for a town / street layer: heads = {x, y, z, gy, type} in the layer's local space.
 * Additive, depth tested, no depth write, no scene lights. Strength = night (POOL, propmats.js) * damp air + fog (S.fog) + snowfall (S.snowfall): zero by day.
 * The uniforms are written in onBeforeRender, so no hook is needed when fog, snow or the sun change.
 */
import * as THREE from 'three/webgpu';
import { MeshBasicNodeMaterial } from 'three/webgpu';
import { uniform, attribute, vec3, vec4, float, length, dot, normalize, pow, exp, smoothstep, abs, positionGeometry, modelViewMatrix, modelWorldMatrix, cameraProjectionMatrix, normalView, positionView } from 'three/tsl';
import { S } from '../state.js';
import { POOL } from './propmats.js';
import LG from './lampGlow.json' with { type: 'json' };
import { glowGain, glowGeometry } from './lampGlowData.js';

const U = { halo: uniform(0), cone: uniform(0), grow: uniform(1) };
export const syncLampGlow = () => {
 const g = glowGain(POOL.value, S.fog.on ? S.fog.density : 0, S.snowfall.count, S.snowfall.on);
 U.halo.value = g.halo;
 U.cone.value = g.cone;
 U.grow.value = g.grow;
};
const base = () => {
 const m = new MeshBasicNodeMaterial();
 m.transparent = true;
 m.depthWrite = false;
 m.depthTest = true;
 m.blending = THREE.AdditiveBlending;
 m.fog = false;
 m.toneMapped = true;
 return m;
};
let MH = null;
let MC = null;
const haloMat = () => {
 if (MH) return MH;
 const m = (MH = base());
 const corner = attribute('corner', 'vec2');
 const sc = modelWorldMatrix[0].xyz.length();
 const mv = modelViewMatrix.mul(vec4(positionGeometry, 1)).xyz;
 const p = mv.add(vec3(corner.mul(attribute('rad', 'float')).mul(sc).mul(U.grow), 0));
 m.vertexNode = cameraProjectionMatrix.mul(vec4(p, 1));
 const d2 = dot(corner, corner);
 const a = pow(float(1).sub(d2).max(0), 2).mul(exp(d2.mul(float(-LG.halo.falloff))));
 m.colorNode = vec4(attribute('col', 'vec3'), a.mul(attribute('str', 'float')).mul(U.halo));
 return m;
};
const coneMat = () => {
 if (MC) return MC;
 const m = (MC = base());
 m.side = THREE.DoubleSide;
 const t = attribute('tt', 'float');
 const C = LG.cone;
 const face = pow(abs(dot(normalView, normalize(positionView.negate()))), float(C.edge));
 const hf = pow(float(1).sub(t).max(0), float(C.heightFade)).mul(smoothstep(0, C.apexFade, t));
 m.colorNode = vec4(attribute('col', 'vec3'), face.mul(hf).mul(attribute('str', 'float')).mul(U.cone));
 return m;
};
export function lampGlowMesh(heads) {
 const grp = new THREE.Group();
 grp.name = 'lampGlow';
 const { halo, cone } = glowGeometry(heads);
 if (!halo) return grp;
 for (const [g, mat, name] of [[halo, haloMat(), 'halo'], [cone, coneMat(), 'cone']]) {
  const m = new THREE.Mesh(g, mat);
  m.name = name;
  m.frustumCulled = false;
  m.renderOrder = 5;
  m.castShadow = false;
  m.receiveShadow = false;
  m.onBeforeRender = syncLampGlow;
  grp.add(m);
 }
 grp.userData.count = heads.length;
 return grp;
}
