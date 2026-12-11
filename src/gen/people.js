import * as THREE from 'three/webgpu';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import { D2R } from '../lib/util.js';
import { AS } from '../lib/tex.js';
import { whoOf, loadPoses, poseLib, makeRig, applyPose, bakePose } from './pose.js';
import { clothMat } from './propmats.js';
import { objs } from '../view.js';
import { fail } from '../ui/boot.js';
import { Ht } from '../terrainField.js';
import { commit } from '../history.js';
import { MODELS, build, addObj, del } from '../main.js';
let gltf;
export const initPeople = c => {
 gltf = c.gltf;
};
// people: rigged MakeHuman figures (tools/people/, assets/people/<who>.glb), posed from the pose library (assets/people/poses.json, CC0 MakeHuman
// poses plus a few authored ones). Each (figure, pose, mirror) is baked once into plain meshes shared by every copy; old scenes' scan names map over
export const POSES = Object.fromEntries(
 ['stand', 'walk', 'lookup', 'lookback', 'point', 'clasp', 'hold_l', 'hold_r', 'talk', 'walk_hold_l', 'walk_hold_r'].map(k => [k, k])
); // label → id; every library pose once it loads
export const RIGS = new Map(),
 RLOAD = new Set(),
 PMESH = new Map(),
 TONE = new Map(),
 POSEP = loadPoses(AS + 'people/poses.json');
// group member 'who:pose', with a trailing ~ for the mirrored pose
export const mem = w => {
 const [who, p] = w.split(':'),
  mirror = p.endsWith('~');
 return { who, pose: mirror ? p.slice(0, -1) : p, mirror };
};
// arrangements: [who:pose | 'tree', x, z, rotation °, scale]; +z is where they face
export const GROUPS = {
 'Mother and child': [
  ['woman:hold_r', 0, 0],
  ['child:hold_l', -0.62, 0]
 ],
 'Lone walker': [['man:walk', 0, 0]],
 'Standing alone': [['woman:clasp', 0, 0]],
 'Looking up at a tree': [
  ['woman:lookup', 0, 0],
  ['tree', 0, 3.5]
 ],
 'Parent and child walking': [
  ['woman:walk_hold_r', 0, 0],
  ['child:walk_hold_l', -0.62, 0]
 ],
 'Walking hand in hand': [
  ['man:walk_hold_r', 0, 0],
  ['woman:walk_hold_l', -0.6, 0]
 ],
 'Couple standing': [
  ['man:hold_r', 0, 0],
  ['woman:hold_l', -0.6, 0]
 ],
 'Two talking': [
  ['man:talk', -0.55, 0, 90],
  ['woman:arms_crossed', 0.55, 0, -90]
 ],
 'Pointing at the view': [
  ['man:point', 0, 0],
  ['woman:stand', 0.7, -0.2, -10]
 ],
 'Child running ahead': [
  ['woman:walk', 0, 0],
  ['child:run01', -0.5, 2.2]
 ],
 'Three walking': [
  ['man:walk', -0.8, 0.3],
  ['woman:walk~', 0, 0],
  ['woman:walk', 0.8, 0.4]
 ],
 'Single file': [
  ['man:walk', 0, 0],
  ['woman:walk~', 0.1, -1.7],
  ['woman:walk', -0.05, -3.4]
 ],
 'Looking back': [
  ['woman:lookback', 0, 0],
  ['man:walk', 0.6, -5]
 ],
 'Family of three': [
  ['man:hold_r', 0.62, 0],
  ['woman:hold_l', 0, 0],
  ['child:stand', -0.6, 0]
 ],
 'Two by a tree': [
  ['man:lookup', -0.4, 0],
  ['woman:clasp', 0.4, 0, -15],
  ['tree', 0, 2.8]
 ],
 'Waiting under a tree': [
  ['woman:pockets', 0, 0],
  ['tree', 0.9, -0.6, 0, 1.2]
 ],
 'Distant group': [
  ['man:stand', -1, 0],
  ['woman:talk', 0, 0.6, 200],
  ['woman:arms_crossed', 1, 0.1, -30],
  ['man:lookback', 0.4, -1.2]
 ],
 'Parting ways': [
  ['man:walk', -0.8, 0, -25],
  ['woman:walk', 0.8, 0, 25]
 ],
 'Side by side, looking out': [
  ['woman:clasp', -0.35, 0],
  ['man:pockets', 0.35, 0]
 ],
 'Pointing at a tree': [
  ['man:point', 0, 0],
  ['woman:lookup', 0.6, 0],
  ['tree', 0, 6]
 ],
 'Coming home': [
  ['man:walk_hold_r', 0, 0, 180],
  ['woman:walk_hold_l', 0.6, 0, 180]
 ],
 'Child and adult looking up': [
  ['woman:lookup', 0, 0],
  ['child:lookup', 0.5, 0],
  ['tree', 0.3, 4]
 ],
 'Winter walker': [['man:walk', 0, 0]],
 'Waiting in the cold': [
  ['man:pockets', 0, 0],
  ['woman:talk', 0.7, 0.5, -120]
 ],
 'Taking a photo': [
  ['woman:photo', 0, 0],
  ['man:wave', 0.2, 4.5, 180],
  ['child:stand', -0.5, 4.3, 170]
 ],
 'Child waving': [
  ['child:wave', 0, 0],
  ['woman:stand', 0.6, -0.4, -15]
 ],
 'Crouching child': [
  ['child:crouch', 0, 0],
  ['man:stand', 0.7, -0.3, -25]
 ]
};
const phG = new THREE.CapsuleGeometry(0.22, 1.3, 4, 8).translate(0, 0.87, 0),
 phM = new THREE.MeshStandardMaterial({ color: '#444' });
// GLBs ship as base64 .txt page files: the published page can't fetch .glb files or /_blob/ assets, only its own served types
export const loadGLB = path =>
 (AS[0] === 'h' ? Promise.reject() : fetch(path + '.txt'))
  .then(r => (r.ok ? r.text() : Promise.reject(new Error(r.status))))
  .then(t => gltf.parseAsync(Uint8Array.from(atob(t), c => c.charCodeAt(0)).buffer, ''))
  .catch(() => gltf.loadAsync(path));
export const rebuildPeople = () => objs.children.filter(o => ['person', 'group', 'model'].includes(o.userData.kind)).forEach(build);
const opaque = m => Object.assign(m, { transparent: false, opacity: 1, depthWrite: true, alphaTest: 0, transmission: 0 });
// a bundled figure's rig, loaded on first use (undefined until then; null if the file has no usable skeleton)
export function personRig(who) {
 const k = 'who:' + who;
 if (!RIGS.has(k) && !RLOAD.has(k) && poseLib()) {
  RLOAD.add(k);
  loadGLB(`${AS}people/${who}.glb`)
   .then(g => {
    g.scene.updateMatrixWorld(true);
    const ms = [];
    g.scene.traverse(c => c.isMesh && ms.push(c));
    ms.forEach(c => {
     c.material = clothMat(opaque(c.material), ms);
    });
    RIGS.set(k, makeRig(g.scene));
    rebuildPeople();
   })
   .catch(e => fail(`Could not load ${who}: ${e.message}`));
 }
 return RIGS.get(k);
}
// an imported model's rig, made from its own copy so the placed originals are untouched
export function modelRig(name) {
 const k = 'asset:' + name;
 if (!RIGS.has(k) && MODELS.has(name) && poseLib()) RIGS.set(k, makeRig(SkeletonUtils.clone(MODELS.get(name))));
 return RIGS.get(k);
}
export function posed(key, rig, pose, mirror) {
 const k = key + '|' + pose + (mirror ? '|m' : '');
 if (!PMESH.has(k)) {
  applyPose(rig, pose, mirror);
  PMESH.set(k, bakePose(rig));
 }
 return PMESH.get(k);
}
export const personMeshes = (who, pose, mirror) => {
 const rig = personRig(who);
 return rig ? posed('who:' + who, rig, pose, mirror) : null;
};
const toneMat = (m, t) => {
 if (!t) return m;
 const k = m.uuid + t.toFixed(2);
 if (!TONE.has(k)) {
  const c = m.clone();
  c.color = new THREE.Color().setScalar(1 - t * 0.92);
  TONE.set(k, c);
 }
 return TONE.get(k);
};
export const meshGroup = (list, tone = 0, s = 1) => {
 if (!list) return null;
 const g = new THREE.Group();
 for (const { geometry, material } of list) {
  const m = new THREE.Mesh(geometry, toneMat(material, tone));
  m.castShadow = m.receiveShadow = true;
  g.add(m);
 }
 g.scale.setScalar(s);
 return g;
};
// print spots of a posed rig's feet (baked-mesh frame): centre a little ahead of the ankle toward the toe, heading ankle -> toe (trail convention: forward = (sin a, -cos a))
export const footAt = (rig, pose, mirror, h) => {
 applyPose(rig, pose, mirror);
 rig.root.updateMatrixWorld(true);
 const w = n => rig.map.get(n)?.getWorldPosition(new THREE.Vector3());
 const F = ['L', 'R'].map(s => {
  const a = w('foot.' + s),
   t = w('toe3-1.' + s);
  if (!a || !t) return null;
  const dx = t.x - a.x,
   dz = t.z - a.z,
   l = Math.hypot(dx, dz) || 1;
  return { x: a.x + (dx / l) * 0.045 * h, z: a.z + (dz / l) * 0.045 * h, a: Math.atan2(dx, -dz) };
 });
 return F[0] && F[1] ? F : null;
};
export function addPerson(o, who, pose, mirror, x, z, r, s, tone) {
 who = whoOf(who);
 const v = new THREE.Vector3(x, 0, z).applyMatrix4(o.matrixWorld);
 v.y = Ht(v.x, v.z) - 0.06 * s; // soles sit a little in the snow so the boots meet it instead of floating on it
 v.applyMatrix4(o.matrixWorld.clone().invert());
 let m = meshGroup(personMeshes(who, pose, mirror), tone);
 if (!m) {
  m = new THREE.Mesh(phG, phM);
  m.scale.setScalar(who === 'child' ? 0.65 : 1);
 } // placeholder while loading
 m.position.copy(v);
 m.rotation.y = r * D2R;
 m.scale.multiplyScalar(s);
 o.add(m);
}
export function explode(o) {
 o.updateMatrixWorld();
 const p = o.userData.p;
 for (const [w, x, z, r = 0, sc = 1] of GROUPS[p.variant] ?? []) {
  const v = o.localToWorld(new THREE.Vector3(x, 0, z));
  if (w === 'tree') addObj('trees', { count: 1, preset: 'Ash Large', scale: sc }, [v.x, 0, v.z]);
  else addObj('person', { ...mem(w), tone: p.tone }, [v.x, 0, v.z], o.rotation.y + r * D2R, o.scale.x * sc * p.scale);
 }
 del(o);
 commit();
}
