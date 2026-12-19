// Procedural low-poly birds (object kind 'birds'): perched crows / small birds on the limb tops of the trees layers, and flying flocks that read as silhouettes in fog.
// Flocking after the boids rules (separation, alignment, cohesion); the idea of placing animals procedurally from seeds follows Infinigen (princeton-vl/infinigen, BSD-3-Clause).
// The engine renders one still frame, so the flock is a deterministic simulation stepped from the seed to a time t (p.t). `flockAt(p, t, ground)` is pure in (p, t, ground):
// a later animation or timeline can call it every frame; the raster view and the path tracer both just see the frame for p.t.
import * as THREE from 'three/webgpu';
import { mul, sstep } from '../lib/util.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { woodLOD } from './lod.js';
import { WIND } from './trees.js';
import { AS, hNorm } from '../lib/tex.js';
import { cvs } from '../lib/dom.js';

// size s scales the crow-sized model; v = cruise speed (m/s), hz = wingbeat rate
export const SPECIES = { crow: { s: 1, v: 9.5, hz: 3.2 }, 'small bird': { s: .4, v: 7, hz: 11 } };
export const BIRDS_P = { kind: 'perched', species: 'crow', tint: '#1b1b1f', count: 5, seed: 1, t: 8, spread: 30, alt: 40, route: '', follow: .7, pace: 1 }; // route: id of a flight path (main.js kind 'flight') the flock follows; follow 0-1 = how tightly; pace = speed factor
const DT = .1, Z0 = () => 0;

// ---------- flock: boids stepped deterministically, then read out as transforms + wing phases ----------
const CL = []; // cached simulations, one per (flockKey, ground), most recent last, at most 8: calling flockAt with a later t continues one, an earlier t restarts it (same numbers either way)
// R = { pts: [Vector3] in the flock's frame, loop } (a drawn flight path) or null
const flockKey = (p, R) => [p.seed, p.count, p.species, p.spread, p.alt, p.pace ?? 1, R ? [p.follow, R.loop, ...R.pts.flatMap(v => [v.x, v.y, v.z])].join() : ''].join();
// the route goal at time t: a point riding the curve at cruise speed, a little ahead of the flock; held at the end unless the path loops
const goalU = (st, t) => { const s = st.cv * t + st.S * 1.5; return st.loop ? s / st.L % 1 : Math.min(1, s / st.L); };
function init(p, ground, key, R) {
 const n = Math.min(300, Math.max(1, p.count | 0)), sp = SPECIES[p.species] ?? SPECIES.crow, r = mul((p.seed | 0) * 7919 + 13), S = Math.max(2, p.spread), h0 = Math.PI / 2 - (WIND + Math.PI) + (r() - .5) * .6; /* flocks start heading downwind: the wind blows toward -(cos WIND, sin WIND), yaw h = (sin h, cos h) */
 const st = { key, g: ground, n, sp, S, step: 0, h0, x: new Float32Array(n * 3), v: new Float32Array(n * 3), a: new Float32Array(n * 3), ph: new Float32Array(n), off: new Float32Array(n), dy: new Float32Array(n) };
 st.cv = sp.v * (p.pace ?? 1);
 let c0 = new THREE.Vector3(0, p.alt, 0);
 if (R) {
  st.R = new THREE.CatmullRomCurve3(R.pts, !!R.loop, 'centripetal');
  st.L = Math.max(1, st.R.getLength());
  st.loop = !!R.loop;
  c0 = st.R.getPointAt(0);
  const d = st.R.getTangentAt(0);
  st.h0 = Math.atan2(d.x, d.z);
 }
 for (let i = 0; i < n; i++) {
  const sp_ = st.cv * (.85 + r() * .3), h = (R ? st.h0 : h0) + (r() - .5) * .5;
  st.x.set([c0.x + (r() * 2 - 1) * S, c0.y + (r() * 2 - 1) * S * .25, c0.z + (r() * 2 - 1) * S], i * 3); st.v.set([Math.sin(h) * sp_, (r() - .5) * 1.5, Math.cos(h) * sp_], i * 3);
  st.ph[i] = r() * 6.2832; st.off[i] = r(); st.dy[i] = (r() * 2 - 1) * S * .2;
 }
 st.hist = [{ s: 0, x: st.x.slice(), v: st.v.slice(), a: st.a.slice() }]; // recent whole-step states, so a timeline asking a little earlier than last time (motion blur sub-times) doesn't restart the simulation
 return st;
}
// one boids step of dt from state (x, v) at time t into (ox, ov); acc (per bird) is kept for the bank angle
function stepOnce(st, p, t, dt, x, v, ox, ov) {
 const { n, sp, S, g, a } = st, R2 = (S * 1.2 + 6) ** 2, rs = 2.2 * sp.s + S * .2, A = S * 2.2 + 25, w = st.cv / A, goalPh = st.h0, maxA = st.cv * 1.3, clear = 8 + S * .1;
 const q = st.R?.getPointAt(goalU(st, t)), f = st.R ? p.follow ?? .7 : 0;
 const gx = A * Math.cos(w * t + goalPh) , gz = A * Math.sin(w * t + goalPh), gy = p.alt + S * .15 * Math.sin(w * t * 1.7 + goalPh);
 for (let i = 0; i < n; i++) {
  const i3 = i * 3; let cx = 0, cy = 0, cz = 0, vx = 0, vy = 0, vz = 0, sx = 0, sy = 0, sz = 0, k = 0;
  for (let j = 0; j < n; j++) {
   if (j === i) continue; const j3 = j * 3, dx = x[j3] - x[i3], dy = x[j3 + 1] - x[i3 + 1], dz = x[j3 + 2] - x[i3 + 2], d2 = dx * dx + dy * dy + dz * dz; if (d2 > R2) continue;
   k++; cx += dx; cy += dy; cz += dz; vx += v[j3]; vy += v[j3 + 1]; vz += v[j3 + 2];
   if (d2 < rs * rs) { const f = (rs / Math.sqrt(d2 + 1e-4) - 1); sx -= dx * f; sy -= dy * f; sz -= dz * f; }
  }
  let ax = sx * 2.2, ay = sy * 2.2, az = sz * 2.2;
  if (k) { ax += (vx / k - v[i3]) * 1.1 + cx / k * .2; ay += (vy / k - v[i3 + 1]) * 1.1 + cy / k * .2; az += (vz / k - v[i3 + 2]) * 1.1 + cz / k * .2; }
  // gentle goal: a slow loop around the flock's origin, plus a per-bird wander
  // on a flight path the goal rides the curve instead, each bird aiming at its own spot beside it (follow = pull strength)
  const qx = q ? q.x + Math.cos(st.ph[i]) * S * .4 * st.off[i] : gx, qz = q ? q.z + Math.sin(st.ph[i]) * S * .4 * st.off[i] : gz;
  const ux = qx - x[i3], uz = qz - x[i3 + 2], ul = Math.hypot(ux, uz) || 1, pull = maxA * (.22 + .8 * f), wa = 1.2 * (1 - .6 * f); ax += ux / ul * pull; az += uz / ul * pull;
  ax += Math.sin(t * .7 + st.ph[i]) * wa; az += Math.cos(t * .53 + st.ph[i] * 1.7) * wa;
  // stay in an altitude band around p.alt (+ own offset) and well above the terrain
  const ty = q ? q.y + st.dy[i] * (1 - .5 * f) : gy + st.dy[i], fl = g(x[i3], x[i3 + 2]) + clear; ay += (ty - x[i3 + 1]) * (.12 + .3 * f); if (x[i3 + 1] < fl) ay += (fl - x[i3 + 1]) * 1.5 + 2;
  const al = Math.hypot(ax, ay, az); if (al > maxA) { const m = maxA / al; ax *= m; ay *= m; az *= m; }
  a[i3] = ax; a[i3 + 1] = ay; a[i3 + 2] = az;
  let nx = v[i3] + ax * dt, ny = v[i3 + 1] + ay * dt, nz = v[i3 + 2] + az * dt; const sc = Math.min(st.cv * 1.3, Math.max(st.cv * .7, Math.hypot(nx, ny, nz)));
  ny = Math.max(-.5 * sc, Math.min(.5 * sc, ny)); const m = sc / (Math.hypot(nx, ny, nz) || 1); nx *= m; ny *= m; nz *= m;
  ov[i3] = nx; ov[i3 + 1] = ny; ov[i3 + 2] = nz; ox[i3] = x[i3] + nx * dt; ox[i3 + 1] = x[i3 + 1] + ny * dt; ox[i3 + 2] = x[i3 + 2] + nz * dt;
 }
}
const _e = new THREE.Euler(0, 0, 0, 'YXZ'), _q = new THREE.Quaternion();
/** Flock state at time t (s). p: { count, species, seed, spread, alt, pace, follow }; route = { pts: [Vector3] (flock frame), loop } to fly along a drawn path, boids rules kept (t is the second argument, so a timeline can drive it); ground(x, z) = terrain height in the same (local) frame, default 0.
 * Returns { n, pos: Float32Array(3n), vel: Float32Array(3n), quat: Float32Array(4n) (x y z w, forward +z, up +y), phase: Float32Array(n) (wingbeat phase, turns 0..1),
 * flap: Float32Array(n) (wing lift angle, rad: + = tips up, from the phase, glide-aware), hz }. Deterministic: same (p, t, ground) gives the same numbers, whatever was called before. */
export function flockAt(p, t = p.t ?? 0, ground = Z0, route = null) {
 const key = flockKey(p, route); t = Math.max(0, t);
 const ci = CL.findIndex(e => e.key === key && e.g === ground);
 let C = ci < 0 ? init(p, ground, key, route) : CL.splice(ci, 1)[0];
 if (ci >= 0 && C.step * DT > t + 1e-9) {
  const h = C.hist.findLast(e => e.s * DT <= t + 1e-9);
  if (!h) C = init(p, ground, key, route);
  else { C.x = h.x.slice(); C.v = h.v.slice(); C.a = h.a.slice(); C.step = h.s; C.hist = C.hist.filter(e => e.s <= h.s); }
 }
 CL.push(C);
 if (CL.length > 8) CL.shift();
 const { n, sp } = C; let b0 = new Float32Array(n * 3), b1 = new Float32Array(n * 3);
 while ((C.step + 1) * DT <= t + 1e-9) { stepOnce(C, p, C.step * DT, DT, C.x, C.v, b0, b1); [C.x, b0] = [b0, C.x]; [C.v, b1] = [b1, C.v]; C.step++; C.hist.push({ s: C.step, x: C.x.slice(), v: C.v.slice(), a: C.a.slice() }); C.hist.length > 12 && C.hist.shift(); }
 let X = C.x, V = C.v; const r = t - C.step * DT;
 const a0 = r > 1e-6 ? C.a.slice() : null; /* the part-step's acceleration only banks this output: restored below, so whole-step outputs don't depend on earlier calls */
 if (r > 1e-6) { X = b0; V = b1; stepOnce(C, p, C.step * DT, r, C.x, C.v, X, V); } // the part-step goes to scratch copies: the cached state only moves in whole DT steps
 const pos = Float32Array.from(X), vel = Float32Array.from(V), quat = new Float32Array(n * 4), phase = new Float32Array(n), flap = new Float32Array(n), gl = new Float32Array(n);
 for (let i = 0; i < n; i++) {
  const i3 = i * 3, sx = V[i3], sy = V[i3 + 1], sz = V[i3 + 2], sc = Math.hypot(sx, sy, sz) || 1, yaw = Math.atan2(sx, sz), pitch = Math.asin(Math.max(-1, Math.min(1, sy / sc)));
  const aLeft = C.a[i3] * Math.cos(yaw) - C.a[i3 + 2] * Math.sin(yaw), roll = Math.max(-.6, Math.min(.6, -aLeft * .08)); // bank into the turn (left wing down when turning left)
  _q.setFromEuler(_e.set(-pitch, yaw, roll)); quat.set([_q.x, _q.y, _q.z, _q.w], i * 4);
  const ph = ((t * sp.hz + C.off[i]) % 1 + 1) % 1; phase[i] = ph;
  const glide = sstep(.15, .45, Math.sin(t * .35 + C.ph[i])) * (1 - sstep(-.1, .25, pitch)); // some birds glide with wings set, mostly on the way down
  gl[i] = glide; flap[i] = (.18 * glide + (1 - glide) * Math.sin(ph * 6.2832) * 1.05) * (.35 + .65 * sstep(-.35, .2, pitch));
 }
 if (a0) C.a = a0;
 return { n, pos, vel, quat, phase, flap, gl, hz: sp.hz };
}

// ---------- geometry: body, head, beak, tail, (legs), two wings. Origin = body centre, forward +z, up +y, the left wing reaches +x ----------
const flat = (g, col = 1) => { g = g.index ? g.toNonIndexed() : g; g.computeVertexNormals(); g.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count * 3).fill(col), 3)); g.deleteAttribute('uv'); return g; };
const ell = (rx, ry, rz, x, y, z, col = 1, ws = 7, hs = 5) => flat(new THREE.SphereGeometry(1, ws, hs).scale(rx, ry, rz).translate(x, y, z), col);
export const LEG = .17; // body centre to the feet
// tl: tail end shape, + = notched (small birds: the middle of the end edge pulled in), - = rounded fan (crows: the middle pushed out)
export function birdGeo(legs = false, tl = 0) {
 const tail = new THREE.BoxGeometry(.06, .014, .26, 2, 1, 2); { const P = tail.attributes.position; for (let i = 0; i < P.count; i++) if (P.getZ(i) < 0) { if (!P.getX(i)) P.setZ(i, P.getZ(i) + tl); P.setX(i, P.getX(i) * 2.4); } } tail.translate(0, .005, -.3);
 const beak = new THREE.ConeGeometry(.024, .1, 4).rotateX(Math.PI / 2).translate(0, .05, .315), g = [ell(.075, .08, .21, 0, 0, 0, 1, 8, 6), ell(.05, .05, .06, 0, .06, .2), flat(beak, .4), flat(tail, .9)];
 if (legs) for (const sx of [-1, 1]) g.push(flat(new THREE.CylinderGeometry(.008, .007, .1, 4).translate(sx * .035, -.12, .02), .3), flat(new THREE.BoxGeometry(.03, .01, .06).translate(sx * .035, -.17, .04), .3));
 return mergeParts(g);
}
const mergeParts = L => { const P = [], Cc = []; for (const g of L) { P.push(...g.attributes.position.array); Cc.push(...g.attributes.color.array); } const m = new THREE.BufferGeometry(); m.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); m.setAttribute('color', new THREE.Float32BufferAttribute(Cc, 3)); m.computeVertexNormals(); return m; };
// a wing in two parts so it can fold at the wrist: part 0 = the arm (shoulder to wrist, with the scalloped secondaries), part 1 = the hand (origin at the wrist, six fingered primaries, longest at the leading edge). In the xz plane reaching +x; mirror = the right wing.
// Each part is a fan from a centre over a ring of tips and notches, with a little camber.
const WRING = [
 [[0, .06], [.14, .07], [.28, .045], [.28, -.13], [.25, -.15], [.21, -.12], [.18, -.16], [.14, -.125], [.1, -.15], [.06, -.115], [0, -.12]],
 [[0, .045], [.2, .04], [.36, -.01], [.28, -.035], [.32, -.075], [.24, -.09], [.27, -.125], [.19, -.125], [.2, -.16], [.13, -.14], [.13, -.18], [.07, -.14], [0, -.12]]];
export function wingGeo(mirror = false, part = 0) {
 const R = WRING[part], P = [], c = part ? [.07, .01, -.04] : [.14, .012, -.03], cm = (x, z) => (z > 0 ? 0 : (x > .02 ? .008 : 0));
 for (let i = 0; i < R.length; i++) { const a = R[i], b = R[(i + 1) % R.length]; P.push(...c, a[0], cm(a[0], a[1]), a[1], b[0], cm(b[0], b[1]), b[1]); }
 let g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); if (mirror) { g.scale(-1, 1, 1); const A = g.attributes.position.array; for (let i = 0; i < A.length; i += 9) for (let k = 0; k < 3; k++) { const t = A[i + 3 + k]; A[i + 3 + k] = A[i + 6 + k]; A[i + 6 + k] = t; } }
 g.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(P.length).fill(1), 3)); g.computeVertexNormals(); return g;
}

// ---------- perches: the tops of limbs in the trees layers ----------
// bark geometry candidates (outer limb tops: normal pointing up, away from the trunk axis, high up the tree), cached per geometry
const CAND = new WeakMap();
function tops(g) {
 if (CAND.has(g)) return CAND.get(g); const P = g.attributes.position, N = g.attributes.normal, bb = g.boundingBox ?? (g.computeBoundingBox(), g.boundingBox), H = bb.max.y || 1, R = Math.max(bb.max.x, -bb.min.x, bb.max.z, -bb.min.z) || 1, out = [];
 if (N) for (let i = 0; i < P.count; i++) { const ny = N.getY(i); if (ny < .8) continue; const y = P.getY(i), s = .5 * Math.hypot(P.getX(i), P.getZ(i)) / R + .5 * y / H; if (s > .38) out.push(i); }
 CAND.set(g, out); return out;
}
// the wood parts of the trees layers in `objs`: { geo (level 0 bark), M (instance matrices in the layer), par }
const woodOf = objs => { const L = []; for (const o of objs.children) if (o.userData.kind === 'trees' && o.visible) for (const c of o.children) { const l = c.userData.lod; if (l?.lod === woodLOD && l.M?.length) L.push(l); } return L; };

const _m = new THREE.Matrix4(), _v = new THREE.Vector3(), _n = new THREE.Vector3(), _s = new THREE.Vector3(), _up = new THREE.Vector3(0, 1, 0);
/** Perch points in world space: [{ p: Vector3 (the foot point on the wood), n: Vector3 }]. At most `count`, within `spread` m of (cx, cz), at least 1.5 m above the ground. */
export function perchPoints(objs, p, cx, cz, ground) {
 const L = woodOf(objs), r = mul((p.seed | 0) * 911 + 3), T = []; objs.updateMatrixWorld(true);
 for (const l of L) { const cands = tops(l.geo); if (!cands.length) continue; l.M.forEach((m, i) => { _m.multiplyMatrices(l.par.matrixWorld, m); _v.setFromMatrixPosition(_m); if (Math.hypot(_v.x - cx, _v.z - cz) < p.spread) T.push([l, i, cands]); }); }
 const out = [];
 for (let tries = 0; T.length && out.length < p.count && tries < p.count * 40; tries++) {
  const [l, i, cands] = T[r() * T.length | 0], vi = cands[r() * cands.length | 0], P = l.geo.attributes.position, N = l.geo.attributes.normal;
  _m.multiplyMatrices(l.par.matrixWorld, l.M[i]); const q = new THREE.Vector3(P.getX(vi), P.getY(vi), P.getZ(vi)).applyMatrix4(_m), nn = _n.set(N.getX(vi), N.getY(vi), N.getZ(vi)).transformDirection(_m).clone();
  if (q.y - ground(q.x, q.z) < 1.5 || nn.y < .6 || out.some(o => o.p.distanceTo(q) < .4)) continue; out.push({ p: q.addScaledVector(nn, .012), n: nn });
 }
 return out;
}

// ---------- the baked crow ----------
// assets/local/crow.glb(.txt) comes from tools/birds/crow_bake.py: 3 LODs (~2000 / ~500 / ~130 tris), each with 20 poses (p00..p15 wingbeat, glide, perch upright / head-down / looking sideways) as morph targets. The asset is user-supplied and kept out of git, so a missing file just means the procedural crow.
let CROW = null, CROWP;
const NP = 20, CLEG = .146; // poses per LOD; body centre to the feet
export const loadCrow = () => (CROWP ??= (location.protocol === 'file:' ? Promise.reject() : fetch(AS + 'local/crow.glb.txt'))
 .then(r => (r.ok ? r.text() : Promise.reject()))
 .then(t => new GLTFLoader().parseAsync(Uint8Array.from(atob(t), c => c.charCodeAt(0)).buffer, ''))
 .then(g => {
  const ms = [];
  g.scene.traverse(c => c.isMesh && ms.push(c));
  ms.sort((a, b) => b.geometry.attributes.position.count - a.geometry.attributes.position.count);
  CROW = { map: ms[0].material.map, lod: ms.map(m => {
   const gb = m.geometry, B = gb.attributes.position, out = [];
   for (const k in m.morphTargetDictionary) {
    const d = gb.morphAttributes.position[m.morphTargetDictionary[k]], A = new Float32Array(B.count * 3), ge = new THREE.BufferGeometry();
    for (let i = 0; i < B.count; i++) for (let c = 0; c < 3; c++) A[i * 3 + c] = B.getComponent(i, c) + d.getComponent(i, c);
    ge.setAttribute('position', new THREE.BufferAttribute(A, 3));
    ge.setAttribute('uv', gb.attributes.uv);
    ge.setIndex(gb.index.clone()); /* own copy: a BVH build reorders the index in place, shared between poses it shatters the others */
    ge.computeVertexNormals();
    out[k === 'glide' ? 16 : k.startsWith('perch') ? 17 + (+k.slice(5) || 0) : +k.slice(1)] = ge;
   }
   return out;
  }) };
  return true;
 })
 .catch(() => (console.info('birds: no baked crow (assets/local/crow.glb.txt), using the procedural crow'), false)));
// fine feather relief: a normal map from the painted basecolor's own barbs and feather edges (same UVs, so no orientation guesswork), cached
let CNM;
const crowNm = () => CNM ??= (() => {
 const N = 1024, c = cvs(N), x = c.getContext('2d', { willReadFrequently: true });
 x.drawImage(CROW.map.image, 0, 0, N, N);
 const d = x.getImageData(0, 0, N, N).data, h = new Float32Array(N * N);
 for (let i = 0; i < N * N; i++) h[i] = Math.min(1, (d[i * 4] + d[i * 4 + 1] + d[i * 4 + 2]) / 3 / 40);
 const t = hNorm(N, h, 5, false);
 t.flipY = false;
 return t;
})();
// the crow's dark plumage: the baked basecolor is near black, so lift it to albedo ~.02-.03 with a slight blue-violet cast, low specular (a sheen lobe reads as a grey patch against bright snow); one material per time slot
function crowMat(p) {
 const c = new THREE.Color(p.tint), k = 3.4 * Math.max(.2, (c.r + c.g + c.b) / 3 / .0109);
 return new THREE.MeshPhysicalMaterial({ map: CROW.map, color: new THREE.Color(k * .9, k * .95, k * 1.12), roughness: .5, specularIntensity: .55, normalMap: crowNm(), normalScale: new THREE.Vector2(.9, .9), side: THREE.DoubleSide });
}
const _CW = new THREE.Vector3(), _Z0 = new THREE.Matrix4().makeScale(0, 0, 0);
/** The baked crow: per time slot, instances are bucketed by (LOD, pose) into InstancedMeshes sharing one geometry per (LOD, pose). LOD from the viewing distance (tree-LOD thresholds, scaled to a crow); each slot copy takes the pose of its own sub-time;
 * a bird far or slow enough on screen uses fewer distinct sub-times (K per bird from the pixel motion), which only quantises its smear. ctx.view() = { pos (world), focal }. o.userData.bv() re-buckets when the camera moves. */
function crowBuild(o, p, a) {
 const { X, K, mid, flying, ctx, poses, sh, dither } = a, n = X.length, sp = SPECIES.crow, lv = new Int8Array(n).fill(-1);
 let F = a.F;
 const sets = Array.from({ length: K }, (_, i) => {
  const m = crowMat(p), g = new THREE.Group();
  if (K > 1) { m.userData.tslot = K * 16 + i + 1; if (dither) { m.alphaHash = true; m.opacity = 1 / K; } }
  g.userData.ed = i === mid || dither;
  g.visible = g.userData.ed;
  o.add(g);
  return { i, m, g, im: [], c: new Int16Array(3 * NP), b: new Int16Array(n).fill(-1) }; /* b: each bird's bucket in this slot; a bird keeps instance index j in every bucket (zero scale where it isn't), so previousInstanceMatrix is its own */
 });
 o.userData.mats = sets.map(S => S.m);
 const mesh = (S, k) => (S.im[k] ??= (() => {
  const im = new THREE.InstancedMesh(CROW.lod[k / NP | 0][k % NP], S.m, n);
  for (let j = 0; j < n; j++) im.setMatrixAt(j, _Z0);
  im.castShadow = S.i === mid;
  im.frustumCulled = false;
  S.g.add(im);
  return im;
 })());
 const at = (j, r) => (flying ? _CW.fromArray(F[r].pos, j * 3) : _CW.fromArray(X[j].pos));
 function refresh() {
  const v = ctx.view?.(), fc = (v?.focal ?? 35) / 35, fpx = 37.5 * (v?.focal ?? 35);
  sets.forEach(S => S.c.fill(0));
  for (let j = 0; j < n; j++) {
   const sc = X[j].sc, d2 = v ? at(j, mid).applyMatrix4(o.matrixWorld).distanceToSquared(v.pos) : 0, f = 13.75 * fc * sc, D = [f * f, (f * 3.2) ** 2], pl = lv[j];
   const l0 = d2 < D[0] ? 0 : d2 < D[1] ? 1 : 2, l = pl < 0 || l0 === pl ? l0 : l0 > pl ? (d2 > D[pl] * 1.3 ? l0 : pl) : d2 < D[l0] * .77 ? l0 : pl;
   lv[j] = l;
   let kb = K;
   if (flying && K > 1) {
    const q = F[mid].vel, px = Math.max(Math.hypot(q[j * 3], q[j * 3 + 1], q[j * 3 + 2]) * sh, .45 * sc * Math.min(2.1, 6.2832 * sp.hz * sh * 1.05)) / (Math.sqrt(d2) + .5) * fpx;
    kb = Math.min(K, Math.max(1, Math.ceil(px / 3)));
    if (!(kb % 2)) kb++;
    kb = Math.min(K, kb);
   }
   for (const S of sets) {
    const r = flying && kb < K ? Math.min(K - 1, Math.round((Math.floor(S.i * kb / K) + .5) * K / kb - .5)) : S.i;
    const q = !flying ? 17 + (X[j].pv | 0) : F[r].gl[j] > .5 ? 16 : Math.round(F[r].phase[j] * 16) % 16, k = l * NP + q;
    _BM.compose(flying ? _CW.fromArray(F[r].pos, j * 3) : _CW.fromArray(X[j].pos), flying ? _Bq.fromArray(F[r].quat, j * 4) : _Bq.fromArray(X[j].quat), _s.setScalar(sc));
    if (S.b[j] !== k && S.b[j] >= 0) S.im[S.b[j]].setMatrixAt(j, _Z0);
    S.b[j] = k;
    mesh(S, k).setMatrixAt(j, _BM);
    S.c[k]++;
   }
  }
  for (const S of sets) S.im.forEach((im, k) => { im.visible = S.c[k] > 0; im.instanceMatrix.needsUpdate = true; });
 }
 refresh();
 o.userData.birds = X;
 o.userData.bv = refresh;
 o.userData.tick = (o, t) => {
  if (!flying) return true;
  if (birdK(p, ctx.shutter) !== K) return false;
  F = poses(t);
  refresh();
  return true;
 };
 return X;
}

// ---------- the builder ----------
let PL; const plumage = (c, k) => { PL ??= new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .55, side: THREE.DoubleSide }); const m = PL.clone(); m.color.set(c).multiplyScalar(k); return m; };
const GEO = {}; // shared geometries (not disposed with the object: clear() disposes per-mesh geometry, so build clones)
const _BM = new THREE.Matrix4(), _BW = new THREE.Matrix4(), _Bq = new THREE.Quaternion(), _Bqa = new THREE.Quaternion(), _Ba = new THREE.Euler(), _Bw = new THREE.Vector3();
// instance j of ims = [body, left arm, left hand, right arm, right hand]: the arm hinges at the shoulder (folded: swept back along the flank, else spread and lifted by the wingbeat angle);
// the hand hinges at the wrist and lags the arm (more bend the higher the wing), so the wing bends in the wingbeat instead of flapping flat
const _BH = new THREE.Matrix4();
function put(ims, j, b) {
 _BM.compose(_v.fromArray(b.pos), _Bq.fromArray(b.quat), _s.setScalar(b.sc)); ims[0].setMatrixAt(j, _BM);
 [1, -1].forEach((side, k) => {
  _Bqa.setFromEuler(_Ba.set(0, side * b.fold * 1.45, side * (b.fold * -.55 + (1 - b.fold) * b.flap), 'ZYX'));
  _BW.compose(_n.set(side * .07, .03, .02), _Bqa, _Bw.setScalar(1 - .3 * b.fold));
  ims[1 + 2 * k].setMatrixAt(j, _BH.multiplyMatrices(_BM, _BW));
  _Bqa.setFromEuler(_Ba.set(0, side * (b.fold * -.3 + (1 - b.fold) * .1 * Math.abs(b.flap)), side * (1 - b.fold) * .55 * b.flap, 'ZYX'));
  _BW.multiply(_BH.compose(_n.set(side * .28, 0, -.01), _Bqa, _Bw.set(1, 1, 1)));
  ims[2 + 2 * k].setMatrixAt(j, _BH.multiplyMatrices(_BM, _BW));
 });
}
const MBK = 15; // most motion blur time slots; odd and < 16 (tslot packs K * 16 + i + 1), so the middle slot sits exactly at the shutter centre (= p.t, what K = 1 shows)
/** Motion blur time slots K (odd, 1..MBK) of a flock for a shutter time (s). Flying birds only. From the nominal top speed against the body length (one copy per tenth of a body) and the wing sweep (one per ~6 degrees), so the copies blend into a smear; a function of (p, shutter) alone, so a timeline tick never changes it. */
export function birdK(p, shutter) {
 if (!(shutter > 0) || p.kind !== 'flying') return 1;
 const sp = SPECIES[p.species] ?? SPECIES.crow, k = Math.ceil(Math.max(sp.v * (p.pace ?? 1) * 1.3 * shutter / (.1 * .42 * sp.s), Math.min(2.1, 6.2832 * sp.hz * shutter * 1.05) / .105));
 return Math.min(MBK, Math.max(1, k % 2 ? k : k + 1));
}
/** Fill group o from p. ctx = { objs (scene layers), ground(x, z) world terrain height, route: { pts: [Vector3] world, loop } or null, shutter (s, 0 = off), preview (editor shows every copy dithered, else only the middle one) }.
 * A flying flock with K > 1 gets K sets of the 3 InstancedMeshes: set i holds every bird posed at time p.t + ((i + .5) / K - .5) * shutter, with a material carrying userData.tslot = K * 16 + i + 1. The path tracer draws one time sample per path
 * and lets its rays hit only the set whose slot [i / K, (i + 1) / K) holds it (vendor/gpt, hitOutsideTimeSlot): exact motion blur. cardMats shows every set to the tracer.
 * Returns the transforms at the shutter centre: [{ pos, quat, fold, flap, sc }] in o's frame. o.userData.tick(o, t) re-poses all sets in place (false = K changed, rebuild). */
export function buildBirds(o, p, ctx) {
 const sp = SPECIES[p.species] ?? SPECIES.crow, n = Math.min(300, Math.max(1, p.count | 0)), s = sp.s, r = mul((p.seed | 0) * 31 + 5), inv = o.matrixWorld.clone().invert(), X = [];
 const org = p.org ?? [0, 0, 0]; /* p.org: the flock simulation's origin in the group's frame; the group origin is the flock centre, so the gizmo turns it about itself (no p.org = old saves: group on the ground, same world place) */
 const gl = (x, z) => { _v.set(x - org[0], 0, z - org[2]).applyMatrix4(o.matrixWorld); return (ctx.ground(_v.x, _v.z) - o.position.y) / (o.scale.x || 1) + org[1]; };
 const flying = p.kind === 'flying', K = birdK(p, ctx.shutter), sh = ctx.shutter || 0, mid = K >> 1, scl = [];
 const route = ctx.route && { loop: ctx.route.loop, pts: ctx.route.pts.map(v => v.clone().applyMatrix4(inv).add(_v.fromArray(org))) };
 // Free flocks use the same local flight simulation wherever the user places them.
 const ground = p.anchor && !route ? Z0 : gl;
 const poses = t => Array.from({ length: K }, (_, i) => {
  const f = flockAt(p, Math.max(0, t + ((i + .5) / K - .5) * sh), ground, route);
  for (let k = 0; k < f.pos.length; k++) f.pos[k] -= org[k % 3];
  return f;
 });
 const bird = (f, j) => ({ pos: f.pos.subarray(j * 3, j * 3 + 3), quat: f.quat.subarray(j * 4, j * 4 + 4), fold: 0, flap: f.flap[j], sc: scl[j] });
 let F;
 if (flying) {
  F = poses(p.t);
  for (let j = 0; j < F[0].n; j++) scl.push(s * (.92 + r() * .16));
  for (let j = 0; j < F[0].n; j++) { const b = bird(F[mid], j); X.push({ ...b, pos: [...b.pos], quat: [...b.quat] }); }
 } else {
  const w = o.getWorldPosition(new THREE.Vector3()), pts = perchPoints(ctx.objs, { ...p, count: n }, w.x, w.z, ctx.ground);
  // no wood around: sit on the snow instead (birds on the ground, a few metres around the object)
  if (!pts.length) for (let i = 0; i < n; i++) { const a = r() * 6.283, d = r() * Math.min(p.spread, 12), x = w.x + Math.cos(a) * d, z = w.z + Math.sin(a) * d; pts.push({ p: new THREE.Vector3(x, ctx.ground(x, z) + .02, z), n: _up.clone() }); }
  for (const { p: q, n: nn } of pts) {
   const sc = s * (.92 + r() * .16), yaw = r() * 6.283, tilt = new THREE.Quaternion().setFromUnitVectors(_up, nn.clone().lerp(_up, .75).normalize()), crow = p.species === 'crow' && CROW, pv = crow ? Math.floor(r() * 3) : 0, qq = new THREE.Quaternion().setFromEuler(new THREE.Euler(crow ? 0 : -.14, yaw, 0, 'YXZ')).premultiply(tilt),
    c = q.clone().addScaledVector(_up, (crow ? CLEG : LEG) * sc).applyMatrix4(inv); X.push({ pos: c.toArray(), quat: [qq.x, qq.y, qq.z, qq.w], fold: 1, flap: 0, sc, pv });
  }
 }
 if (!X.length) return X;
 if (p.species === 'crow') {
  if (CROW) return crowBuild(o, p, { X, K, mid, flying, ctx, poses, F, sh, dither: K > 1 && ctx.preview });
  loadCrow().then(ok => ok && o.parent && ctx.again?.()); // procedural stand-in until the baked crow arrives
 }
 const k = (flying ? 'f' : 'p') + p.species; GEO[k] ??= birdGeo(!flying, p.species === 'crow' ? -.03 : .06); GEO.al ??= wingGeo(false, 0); GEO.hl ??= wingGeo(false, 1); GEO.ar ??= wingGeo(true, 0); GEO.hr ??= wingGeo(true, 1);
 const G = [GEO[k], GEO.al, GEO.hl, GEO.ar, GEO.hr].map(g => g.clone()), dither = K > 1 && ctx.preview, SL = []; // one geometry set shared by all slots: one BLAS in the tracer
 for (let i = 0; i < K; i++) {
  const m = plumage(p.tint, 1), ed = i === mid || dither; // ed: shown in the editor view
  if (K > 1) { m.userData.tslot = K * 16 + i + 1; if (dither) { m.alphaHash = true; m.opacity = 1 / K; } }
  const ims = G.map(g => { const im = new THREE.InstancedMesh(g, m, X.length); im.castShadow = i === mid; im.receiveShadow = false; im.frustumCulled = false; im.visible = im.userData.ed = ed; o.add(im); return im; });
  X.forEach((b, j) => put(ims, j, flying ? bird(F[i], j) : b));
  ims.forEach(im => im.instanceMatrix.needsUpdate = true);
  SL.push(ims);
 }
 o.userData.birds = X;
 o.userData.tick = (o, t) => {
  if (!flying) return true; // perched birds don't depend on t
  if (birdK(p, ctx.shutter) !== K) return false;
  poses(t).forEach((f, i) => { for (let j = 0; j < f.n; j++) put(SL[i], j, bird(f, j)); SL[i].forEach(im => im.instanceMatrix.needsUpdate = true); });
  return true;
 };
 return X;
}
