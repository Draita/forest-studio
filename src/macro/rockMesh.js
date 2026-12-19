/* Macro cliffs and outcrops (plan 3d): the rocks.js sites drawn as instanced rock blocks, the boulder / outcrop geometry of gen/props.js (rockGeo, with its
   snow cap merged in), VARIANTS shapes, one InstancedMesh each. The site list follows the camera (rocksFollow, called per frame by chunks.js updateChunks): rebuilt when it has moved 50 m from the last build.
   World on only, never inside the window, not saved, userData.noTrace and hidden while the path tracer walks the scene. */
import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { mul } from '../lib/util.js';
import { rockGeo } from '../gen/props.js';
import { macro, onMacro } from './world.js';
import { rockSites, VARIANTS } from './rocks.js';

const MAX = 1500; /* instances per variant */
const root = new THREE.Group();
root.name = 'macroRocks';
root.userData.noTrace = true;
let meshes = null;
let at = null;
let tracing = false;
const m4 = new THREE.Matrix4();
const q = new THREE.Quaternion();
const up = new THREE.Vector3(0, 1, 0);
const p = new THREE.Vector3();
const sc = new THREE.Vector3();

function variants() {
 const mat = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.92, metalness: 0 });
 return Array.from({ length: VARIANTS }, (_, v) => {
  const g = rockGeo(mul(v * 977 + 13), new THREE.Color('#7d776c'), 0.7, { sink: [0.3, 0.4], cut: 1 + (v % 3) });
  const keep = h => (['uv', 'uv1'].forEach(a => h.attributes[a] && h.deleteAttribute(a)), h.index ? h.toNonIndexed() : h);
  const geo = mergeGeometries([keep(g), ...(g.userData.snow ? [keep(g.userData.snow)] : [])]);
  /* rockGeo blocks are about 0.6 m across: the site sizes are metres, so scale to unit size */
  geo.scale(1 / 0.6, 1 / 0.6, 1 / 0.6);
  const m = new THREE.InstancedMesh(geo, mat, MAX);
  m.count = 0;
  m.frustumCulled = false;
  m.userData.noTrace = true;
  root.add(m);
  return m;
 });
}

function place(cx, cz) {
 at = [cx, cz];
 const n = new Array(VARIANTS).fill(0);
 for (const s of rockSites(macro.grid, macro.S, macro.world.wx, macro.world.wz, cx, cz)) {
  const m = meshes[s.v];
  if (n[s.v] >= MAX) continue;
  q.setFromAxisAngle(up, s.ry);
  m.setMatrixAt(n[s.v]++, m4.compose(p.set(s.x, s.y, s.z), q, sc.set(...s.s)));
 }
 meshes.forEach((m, v) => {
  m.count = n[v];
  m.instanceMatrix.needsUpdate = true;
 });
}

export function initRocks(scene) {
 scene.add(root);
 root.visible = false;
 onMacro(() => {
  at = null;
  root.visible = !!macro.S && !tracing;
  if (macro.S && !meshes) meshes = variants();
 });
}
/* per frame from chunks.js updateChunks: true when the blocks were re-placed */
export function rocksFollow(cam) {
 if (!macro.S || !meshes) return false;
 const { x, z } = cam.position;
 if (at && Math.hypot(x - at[0], z - at[1]) <= 50) return false;
 place(x, z);
 return true;
}
export const rockTrace = t => {
 tracing = t;
 root.visible = !t && !!macro.S;
};
