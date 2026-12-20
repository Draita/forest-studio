// Runtime posing for rigged figures. The pose library (assets/people/poses.json, made by tools/people/poses.py) stores,
// per bone of the MakeHuman default skeleton, the world rotation from rest to posed (figure facing +Z, its left on +X).
// The bundled people use that skeleton, so a pose lands exactly; another rig (Mixamo, Unreal, VRM, Rigify, CC, ...) is
// recognised by its bone names, its rest pose is lined up with the MakeHuman one bone by bone, and the same rotations
// go on top. The posed figure is then baked on the CPU into plain meshes: no skinning at draw time, shared by every copy,
// and the path tracer and BVH workers see ordinary geometry.
import * as THREE from 'three/webgpu';

let LIB = null;
export const poseLib = () => LIB;
export async function loadPoses(url) {
 const j = await (await fetch(url)).json(),
  B = j.bones,
  idx = new Map(B.map((n, i) => [n, i])),
  rest = j.rest.map(v => new THREE.Vector3(...v));
 const poses = j.poses.map(p => {
  const D = new Array(B.length);
  for (let i = 0; i < B.length; i++) D[i] = p.q[i] ? new THREE.Quaternion(...p.q[i]) : j.parent[i] >= 0 ? D[j.parent[i]] : new THREE.Quaternion(); // unlisted bones turn with their parent
  return { id: p.id, name: p.name, cat: p.cat, src: p.src, D, hip: new THREE.Vector3(...p.hip) };
 });
 return (LIB = { bones: B, parent: j.parent, idx, rest, poses, byId: new Map(poses.map(p => [p.id, p])) });
}
const swapLR = n => (/\.[LR]$/.test(n) ? n.slice(0, -1) + (n.endsWith('L') ? 'R' : 'L') : n);
// rotation (world, figure frame) of MakeHuman bone `name` in pose p, mirrored left/right if asked
function delta(p, name, mirror) {
 const i = LIB.idx.get(mirror ? swapLR(name) : name);
 if (i === undefined) return null;
 const q = p.D[i];
 return mirror ? new THREE.Quaternion(q.x, -q.y, -q.z, q.w) : q;
}

// ---------- recognising a skeleton: target bone -> MakeHuman bone name ----------
const words = n =>
 n
  .replace(/^.*[:|]/, '')
  .replace(/([a-z])([A-Z])/g, '$1 $2')
  .replace(/([A-Za-z])(\d)/g, '$1 $2')
  .toLowerCase()
  .split(/[\s._\-]+/)
  .filter(Boolean);
const JUNK = new Set([
 'mixamorig',
 'cc',
 'base',
 'bip',
 'bip01',
 'bip001',
 'def',
 'org',
 'mch',
 'jnt',
 'j',
 'bn',
 'b',
 'bone',
 'armature',
 'rig',
 'skeleton',
 'ik',
 'fk',
 'jt',
 'sk',
 'char',
 'character',
 'avatar'
]);
function parseName(n) {
 let side = '',
  w = words(n);
 const L = w.findIndex(x => x === 'left' || x === 'l' || x === 'lft'),
  R = w.findIndex(x => x === 'right' || x === 'r' || x === 'rgt');
 if (L >= 0) {
  side = 'L';
  w.splice(L, 1);
 } else if (R >= 0) {
  side = 'R';
  w.splice(R, 1);
 }
 w = w.filter(x => !JUNK.has(x) && !/^0+$/.test(x));
 const num = +(w.find(x => /^\d+$/.test(x)) ?? 0);
 return { side, role: w.filter(x => !/^\d+$/.test(x)).join(''), num };
}
const ROLE = [
 ['thigh', /^(upleg|upperleg|thigh|legupper|femur|hipjoint)$/],
 ['shin', /^(leg|lowerleg|calf|shin|knee|leglower|lowleg|crus)$/],
 ['foot', /^(foot|ankle)$/],
 ['toe', /^(toe|toes|toebase|ball|toe base)$/],
 ['clavicle', /^(clavicle|collar|collarbone|shoulder)$/],
 ['upperArm', /^(arm|upperarm|uparm|armupper)$/],
 ['foreArm', /^(forearm|lowerarm|elbow|armlower|lowarm|forarm)$/],
 ['hand', /^(hand|wrist)$/],
 ['neck', /^neck$/],
 ['head', /^head$/],
 ['spine', /^(spine|chest|upperchest|abdomen|torso|waist|back|spinelower|spineupper|spinemid)$/],
 ['hips', /^(hips?|pelvis)$/]
];
const FINGER = /^(?:hand)?(thumb|index|middle|ring|pinky|little|fingerthumb|fingerindex|fingermiddle|fingerring|fingerpinky)$/,
 FN = { thumb: 1, index: 2, middle: 3, ring: 4, pinky: 5, little: 5 };
const depth = b => {
 let d = 0;
 for (let p = b.parent; p?.isBone; p = p.parent) d++;
 return d;
};
const isAnc = (a, b) => {
 for (let p = b.parent; p; p = p.parent) if (p === a) return true;
 return false;
};
function chainBetween(top, bottom) {
 const c = [];
 for (let p = bottom.parent; p && p !== top; p = p.parent) c.unshift(p);
 return c;
}

// returns { map: Map<MakeHuman name, Bone>, exact } or null when it doesn't look like a humanoid
export function recognise(bones) {
 const by = new Map(bones.map(b => [b.name.replace(/\./g, ''), b])),
  k = n => n.replace(/\./g, ''); // three's GLTFLoader drops the dots from node names
 if (by.has('upperarm01L') && by.has('upperleg01L') && by.has('spine05')) {
  // MakeHuman/MPFB default skeleton: every bone by name
  const map = new Map();
  for (const n of LIB.bones) by.has(k(n)) && map.set(n, by.get(k(n)));
  return { map, exact: true };
 }
 const pick = {},
  fing = {};
 for (const b of bones) {
  const { side, role, num } = parseName(b.name),
   f = role.match(FINGER);
  if (f && side) {
   const k = side + FN[f[1].replace('finger', '')];
   (fing[k] ??= []).push(b);
   continue;
  }
  const r = ROLE.find(([, re]) => re.test(role))?.[0];
  if (!r) continue;
  const key = ['spine', 'neck', 'head', 'hips'].includes(r) ? r : side ? r + side : null;
  if (!key) continue;
  (pick[key] ??= []).push({ b, num });
 }
 const top = k => pick[k]?.sort((a, c) => depth(a.b) - depth(c.b) || a.num - c.num)[0]?.b; // the twist/roll copies sit deeper
 const m = new Map(),
  set = (n, b) => b && m.set(n, b);
 for (const s of 'LR') {
  set(`clavicle.${s}`, top('clavicle' + s));
  set(`upperarm01.${s}`, top('upperArm' + s));
  set(`lowerarm01.${s}`, top('foreArm' + s));
  set(`wrist.${s}`, top('hand' + s));
  set(`upperleg01.${s}`, top('thigh' + s));
  set(`lowerleg01.${s}`, top('shin' + s));
  set(`foot.${s}`, top('foot' + s));
  set(`toe3-1.${s}`, top('toe' + s));
  for (let f = 1; f <= 5; f++)
   (fing[s + f] ?? [])
    .sort((a, c) => depth(a) - depth(c))
    .slice(0, 3)
    .forEach((b, k) => set(`finger${f}-${k + 1}.${s}`, b));
 }
 const tL = m.get('upperleg01.L'),
  tR = m.get('upperleg01.R'),
  aL = m.get('upperarm01.L'),
  aR = m.get('upperarm01.R');
 if (!tL || !tR || !aL || !aR || !m.get('lowerleg01.L') || !m.get('lowerarm01.L')) return null;
 let hips = tL.parent;
 while (hips && !isAnc(hips, tR)) hips = hips.parent; // lowest bone above both legs
 if (!hips?.isBone) hips = top('hips');
 if (!hips) return null;
 m.set('root', hips);
 const head = top('head'),
  neck = top('neck') ?? head?.parent;
 const shoulderTop = m.get('clavicle.L') ?? aL;
 let chest = shoulderTop.parent;
 while (chest && !isAnc(chest, m.get('clavicle.R') ?? aR) && chest !== hips) chest = chest.parent;
 const sp = neck && isAnc(hips, neck) ? chainBetween(hips, neck) : chest ? chainBetween(hips, chest) : [];
 if (chest && !sp.includes(chest) && chest !== hips && !neck) sp.push(chest);
 const MS = ['spine05', 'spine04', 'spine03', 'spine02', 'spine01'];
 sp.forEach((b, i) => {
  const n = sp.length === 1 ? 'spine03' : MS[Math.round((i * 4) / (sp.length - 1))];
  m.has(n) || m.set(n, b);
 });
 if (neck && neck !== head) m.set('neck01', neck);
 if (head) m.set('head', head);
 return { map: m, exact: false };
}

// ---------- a rig ready to pose ----------
// chains aimed bone by bone at the MakeHuman rest directions. Not the hips: MakeHuman's root bone runs back to front through the pelvis,
// and as the library's rotations are world deltas, the hips' own rest orientation doesn't matter
const AIM = [
 ['spine05', 'spine04', 'spine03', 'spine02', 'spine01', 'neck01', 'head'],
 ...['L', 'R'].flatMap(s => [
  [`clavicle.${s}`, `upperarm01.${s}`, `lowerarm01.${s}`, `wrist.${s}`, `finger3-1.${s}`],
  [`upperleg01.${s}`, `lowerleg01.${s}`, `foot.${s}`, `toe3-1.${s}`],
  ...[1, 2, 3, 4, 5].map(f => [1, 2, 3].map(k => `finger${f}-${k}.${s}`))
 ])
];
const _q = new THREE.Quaternion(),
 _q2 = new THREE.Quaternion(),
 _v = new THREE.Vector3(),
 _v2 = new THREE.Vector3();
const wq = (o, q = new THREE.Quaternion()) => o.getWorldQuaternion(q),
 wp = (o, v = new THREE.Vector3()) => o.getWorldPosition(v);
function setWorldQ(b, W) {
 b.parent.getWorldQuaternion(_q2);
 b.quaternion.copy(_q2.invert().multiply(W));
 b.updateMatrixWorld(true);
}

// Skeleton.pose(), except that a bone whose parent is not a bone (an Armature node, often scaled 0.01)
// keeps that parent's transform instead of dropping it.
function bindPose(skinned, root) {
 root.updateMatrixWorld(true);
 const m = new THREE.Matrix4(),
  seen = new Set();
 for (const s of skinned)
  s.skeleton.bones
   .map((b, i) => [b, s.skeleton.boneInverses[i]])
   .sort((a, b) => depth(a[0]) - depth(b[0]))
   .forEach(([b, inv]) => {
    if (seen.has(b)) return;
    seen.add(b);
    m.copy(inv).invert();
    if (b.parent) m.premultiply(b.parent.matrixWorld.clone().invert());
    m.decompose(b.position, b.quaternion, b.scale);
    b.updateMatrixWorld(true);
   });
}

// root: a glTF scene (or clone). Returns null when there is no usable skeleton.
export function makeRig(root) {
 const skinned = [];
 root.traverse(o => o.isSkinnedMesh && skinned.push(o));
 if (!skinned.length || !LIB) return null;
 root.position.set(0, 0, 0);
 root.quaternion.identity();
 root.scale.setScalar(1);
 const bones = [...new Set(skinned.flatMap(s => s.skeleton.bones))];
 bindPose(skinned, root); // bind pose
 const rec = recognise(bones);
 if (!rec) return null;
 const { map, exact } = rec,
  all = bones.slice().sort((a, b) => depth(a) - depth(b));
 // which way it faces: its left (arms, then legs) goes to +X in the library's frame
 const left = wp(map.get('upperarm01.L'))
  .sub(wp(map.get('upperarm01.R')))
  .add(wp(map.get('upperleg01.L')).sub(wp(map.get('upperleg01.R'))));
 const F = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.atan2(-left.z, left.x)),
  Fi = F.clone().invert();
 if (!exact) {
  // line the rest pose up with the MakeHuman rest, bone by bone down each chain
  const restDir = (a, b) => _v2.copy(LIB.rest[LIB.idx.get(b)]).sub(LIB.rest[LIB.idx.get(a)]).normalize().applyQuaternion(F);
  for (const ch of AIM) {
   const got = ch.filter(n => map.has(n));
   for (let i = 0; i < got.length - 1; i++) {
    const b = map.get(got[i]),
     c = map.get(got[i + 1]);
    if (!isAnc(b, c)) continue;
    const cur = wp(c).sub(wp(b, _v));
    if (cur.lengthSq() < 1e-10) continue;
    const want = restDir(got[i], got[i + 1]),
     q = new THREE.Quaternion().setFromUnitVectors(cur.normalize(), want);
    setWorldQ(b, q.multiply(wq(b)));
   }
  }
 }
 const rest = new Map(all.map(b => [b, [b.position.clone(), b.quaternion.clone()]])),
  A = new Map([...map].map(([n, b]) => [n, wq(b)]));
 const order = [...map].sort((a, b) => depth(a[1]) - depth(b[1]));
 // size from the joints (hip height over the lowest foot joint, as the library measures it) and from a bake of the rest pose
 // (a skinned mesh's own bounding box ignores scale on the armature node, common in Mixamo and FBX-converted files)
 const hipB = map.get('root'),
  lo = Math.min(...['foot.L', 'foot.R', 'toe3-1.L', 'toe3-1.R'].filter(n => map.has(n)).map(n => wp(map.get(n)).y));
 const rig = { root, skinned, all, map, exact, F, Fi, rest, A, order, hipB, H: 1, height: 1 };
 const box = new THREE.Box3();
 for (const x of bakePose(rig)) {
  box.union(x.geometry.boundingBox);
  x.geometry.dispose();
 }
 rig.height = box.max.y - box.min.y;
 rig.H = Math.max(rig.height * 0.2, wp(hipB).y - lo);
 return rig;
}

// 'walk@0.7' = the walk pose at 0.7 of its stride: every bone's rotation blended from 'stand' toward 'walk' (a factor above 1 lengthens the stride), so one captured walk gives a crowd shorter and longer paces
const BLEND = new Map();
function poseOf(id) {
 const at = id.indexOf('@');
 if (at < 0) return LIB?.byId.get(id);
 if (!BLEND.has(id)) {
  const p = LIB?.byId.get(id.slice(0, at)),
   s = LIB?.byId.get('stand'),
   t = +id.slice(at + 1);
  BLEND.set(id, p && s ? { ...p, D: p.D.map((q, i) => s.D[i].clone().slerp(q, t)), hip: s.hip.clone().lerp(p.hip, t) } : p);
 }
 return BLEND.get(id);
}
export function applyPose(rig, id, mirror = false) {
 for (const [b, [p, q]] of rig.rest) {
  b.position.copy(p);
  b.quaternion.copy(q);
 }
 rig.root.updateMatrixWorld(true);
 const p = poseOf(id);
 if (!p) return;
 for (const [n, b] of rig.order) {
  const d = delta(p, n, mirror);
  if (!d) continue;
  setWorldQ(b, _q.copy(rig.F).multiply(d).multiply(rig.Fi).multiply(rig.A.get(n)));
 }
 const h = p.hip.clone();
 if (mirror) h.x = -h.x;
 h.applyQuaternion(rig.F).multiplyScalar(rig.H);
 if (h.lengthSq() > 1e-8 && rig.hipB.parent) {
  const t = wp(rig.hipB).add(h);
  rig.hipB.position.copy(rig.hipB.parent.worldToLocal(t));
  rig.hipB.updateMatrixWorld(true);
 }
}

// bake the current pose into plain geometry, feet on y = 0. Returns [{ geometry, material, name }]
export function bakePose(rig) {
 const out = [],
  M = new THREE.Matrix4(),
  T = new THREE.Matrix4(),
  N3 = new THREE.Matrix3(),
  v = new THREE.Vector3(),
  n = new THREE.Vector3();
 rig.root.updateMatrixWorld(true);
 rig.root.traverse(o => {
  if (!o.isMesh || !o.visible) return;
  const src = o.geometry,
   g = new THREE.BufferGeometry();
  for (const k of ['position', 'normal', 'uv', 'uv1', 'color']) if (src.attributes[k]) g.setAttribute(k, src.attributes[k].clone());
  if (src.index) g.setIndex(src.index.clone());
  g.groups = src.groups.map(x => ({ ...x }));
  if (o.isSkinnedMesh) {
   o.skeleton.update();
   const P = g.attributes.position,
    Nn = g.attributes.normal,
    si = src.attributes.skinIndex,
    sw = src.attributes.skinWeight,
    bm = o.skeleton.boneMatrices;
   const pre = new THREE.Matrix4().multiplyMatrices(o.matrixWorld, o.bindMatrixInverse),
    e = M.elements;
   for (let i = 0; i < P.count; i++) {
    e.fill(0);
    for (let k = 0; k < 4; k++) {
     const w = sw.getComponent(i, k);
     if (!w) continue;
     const j = si.getComponent(i, k) * 16;
     for (let c = 0; c < 16; c++) e[c] += w * bm[j + c];
    }
    T.multiplyMatrices(pre, M).multiply(o.bindMatrix);
    v.fromBufferAttribute(P, i).applyMatrix4(T);
    P.setXYZ(i, v.x, v.y, v.z);
    if (Nn) {
     n.fromBufferAttribute(Nn, i).applyMatrix3(N3.getNormalMatrix(T)).normalize();
     Nn.setXYZ(i, n.x, n.y, n.z);
    }
   }
  } else g.applyMatrix4(o.matrixWorld);
  out.push({ geometry: g, material: o.material, name: o.name });
 });
 const box = new THREE.Box3();
 out.forEach(x => {
  x.geometry.computeBoundingBox();
  box.union(x.geometry.boundingBox);
 });
 out.forEach(x => {
  x.geometry.translate(0, -box.min.y, 0);
  x.geometry.computeBoundingSphere();
  x.geometry.computeBoundingBox();
 });
 return out;
}

// ---------- stick-figure thumbnails, straight from the library (no model needed) ----------
const LIMBS = [
 ['root', 'spine03'],
 ['spine03', 'spine01'],
 ['spine01', 'neck01'],
 ['neck01', 'head'],
 ...['L', 'R'].flatMap(s => [
  ['spine01', `clavicle.${s}`],
  [`clavicle.${s}`, `upperarm01.${s}`],
  [`upperarm01.${s}`, `lowerarm01.${s}`],
  [`lowerarm01.${s}`, `wrist.${s}`],
  [`wrist.${s}`, `finger3-1.${s}`],
  ['root', `upperleg01.${s}`],
  [`upperleg01.${s}`, `lowerleg01.${s}`],
  [`lowerleg01.${s}`, `foot.${s}`],
  [`foot.${s}`, `toe3-1.${s}`]
 ])
];
export function joints(id, mirror = false) {
 const p = LIB.byId.get(id) ?? (LIB.restPose ??= { D: LIB.bones.map(() => new THREE.Quaternion()), hip: new THREE.Vector3() }),
  P = new Array(LIB.bones.length); // unknown id: the rest pose
 for (let i = 0; i < LIB.bones.length; i++) {
  const par = LIB.parent[i];
  if (par < 0) {
   P[i] = LIB.rest[i].clone().add(p.hip);
   continue;
  }
  P[i] = LIB.rest[i].clone().sub(LIB.rest[par]).applyQuaternion(p.D[par]).add(P[par]);
 }
 if (mirror) P.forEach(v => (v.x = -v.x));
 return P;
}
export function drawPose(cv, id, { mirror = false, yaw = 0.5, fg = '#e8e8e8', bg = null } = {}) {
 const x = cv.getContext('2d'),
  W = cv.width,
  H = cv.height,
  P = joints(id, mirror),
  I = LIB.idx,
  c = Math.cos(yaw),
  s = Math.sin(yaw);
 const pr = v => [v.x * c + v.z * s, v.y, -v.x * s + v.z * c]; // turned a little, seen from the front
 const Q = P.map(pr);
 let x0 = 1e9,
  x1 = -1e9,
  y0 = 1e9,
  y1 = -1e9;
 for (const [a, b] of LIMBS)
  for (const n of [a, b]) {
   const q = Q[I.get(n)];
   x0 = Math.min(x0, q[0]);
   x1 = Math.max(x1, q[0]);
   y0 = Math.min(y0, q[1]);
   y1 = Math.max(y1, q[1]);
  }
 const hq = Q[I.get('head')];
 y1 = Math.max(y1, hq[1] + 0.28);
 const sc = Math.min((W * 0.8) / Math.max(0.4, x1 - x0), (H * 0.84) / (y1 - y0)),
  ox = W / 2 - ((x0 + x1) / 2) * sc,
  oy = H * 0.93 + y0 * sc,
  X = q => [ox + q[0] * sc, oy - q[1] * sc];
 if (bg) {
  x.fillStyle = bg;
  x.fillRect(0, 0, W, H);
 } else x.clearRect(0, 0, W, H);
 x.fillStyle = 'rgba(0,0,0,.28)';
 x.beginPath();
 x.ellipse(W / 2, oy - y0 * sc + 1, W * 0.2, H * 0.025, 0, 0, 7);
 x.fill();
 const seg = LIMBS.map(([a, b]) => [X(Q[I.get(a)]), X(Q[I.get(b)]), (Q[I.get(a)][2] + Q[I.get(b)][2]) / 2, a, b]).sort((p, q) => p[2] - q[2]);
 x.lineCap = x.lineJoin = 'round';
 for (const [a, b, z, n] of seg) {
  const back = z < 0;
  x.strokeStyle = back ? 'rgba(232,232,232,.45)' : fg;
  x.lineWidth = Math.max(1.5, sc * (/upperleg|lowerleg|root|spine/.test(n) ? 0.1 : 0.075));
  x.beginPath();
  x.moveTo(...a);
  x.lineTo(...b);
  x.stroke();
 }
 const [hx, hy] = X(hq),
  nk = X(Q[I.get('neck01')]),
  ux = hx - nk[0],
  uy = hy - nk[1],
  ul = Math.hypot(ux, uy) || 1;
 x.fillStyle = fg;
 x.beginPath();
 x.arc(hx + (ux / ul) * sc * 0.1, hy + (uy / ul) * sc * 0.1, sc * 0.12, 0, 7);
 x.fill();
 return cv;
}
// the stock figures, and old save names mapped onto them
export const PEOPLE = ['woman', 'man', 'child'],
 WHO0 = { claudia: 'woman', carla: 'woman', eric: 'man', winter: 'man' },
 whoOf = w => WHO0[w] ?? (PEOPLE.includes(w) ? w : 'woman');
