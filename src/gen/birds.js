// Procedural low-poly birds (object kind 'birds'): perched crows / small birds on the limb tops of the trees layers, and flying flocks that read as silhouettes in fog.
// Flocking after the boids rules (separation, alignment, cohesion); the idea of placing animals procedurally from seeds follows Infinigen (princeton-vl/infinigen, BSD-3-Clause).
// The engine renders one still frame, so the flock is a deterministic simulation stepped from the seed to a time t (p.t). `flockAt(p, t, ground)` is pure in (p, t, ground):
// a later animation or timeline can call it every frame; the raster view and the path tracer both just see the frame for p.t.
import * as THREE from 'three/webgpu';
import { mul, sstep } from '../lib/util.js';
import { woodLOD } from './lod.js';
import { WIND } from './trees.js';

// size s scales the crow-sized model; v = cruise speed (m/s), hz = wingbeat rate
export const SPECIES = { crow: { s: 1, v: 9.5, hz: 3.2 }, 'small bird': { s: .4, v: 7, hz: 11 } };
export const BIRDS_P = { kind: 'perched', species: 'crow', tint: '#1b1b1f', count: 5, seed: 1, t: 8, spread: 30, alt: 40, route: '', follow: .7, pace: 1 }; // route: id of a flight path (main.js kind 'flight') the flock follows; follow 0-1 = how tightly; pace = speed factor
const DT = .1, Z0 = () => 0;

// ---------- flock: boids stepped deterministically, then read out as transforms + wing phases ----------
let C = null; // one cached simulation: calling flockAt with a later t continues it, an earlier t or other parameters restarts it (same numbers either way)
// R = { pts: [Vector3] in the flock's frame, loop } (a drawn flight path) or null
const flockKey = (p, R) => [p.seed, p.count, p.species, p.spread, p.alt, p.pace ?? 1, R ? [p.follow, R.loop, ...R.pts.flatMap(v => [v.x, v.y, v.z])].join() : ''].join();
// the route goal at time t: a point riding the curve at cruise speed, a little ahead of the flock; held at the end unless the path loops
const goalU = (st, t) => { const s = st.cv * t + st.S * 1.5; return st.loop ? s / st.L % 1 : Math.min(1, s / st.L); };
function init(p, ground, key, R) {
 const n = Math.min(150, Math.max(1, p.count | 0)), sp = SPECIES[p.species] ?? SPECIES.crow, r = mul((p.seed | 0) * 7919 + 13), S = Math.max(2, p.spread), h0 = Math.PI / 2 - (WIND + Math.PI) + (r() - .5) * .6; /* flocks start heading downwind: the wind blows toward -(cos WIND, sin WIND), yaw h = (sin h, cos h) */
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
 if (!C || C.key !== key || C.g !== ground) C = init(p, ground, key, route);
 else if (C.step * DT > t + 1e-9) {
  const h = C.hist.findLast(e => e.s * DT <= t + 1e-9);
  if (!h) C = init(p, ground, key, route);
  else { C.x = h.x.slice(); C.v = h.v.slice(); C.a = h.a.slice(); C.step = h.s; C.hist = C.hist.filter(e => e.s <= h.s); }
 }
 const { n, sp } = C; let b0 = new Float32Array(n * 3), b1 = new Float32Array(n * 3);
 while ((C.step + 1) * DT <= t + 1e-9) { stepOnce(C, p, C.step * DT, DT, C.x, C.v, b0, b1); [C.x, b0] = [b0, C.x]; [C.v, b1] = [b1, C.v]; C.step++; C.hist.push({ s: C.step, x: C.x.slice(), v: C.v.slice(), a: C.a.slice() }); C.hist.length > 12 && C.hist.shift(); }
 let X = C.x, V = C.v; const r = t - C.step * DT;
 if (r > 1e-6) { X = b0; V = b1; stepOnce(C, p, C.step * DT, r, C.x, C.v, X, V); } // the part-step goes to scratch copies: the cached state only moves in whole DT steps
 const pos = Float32Array.from(X), vel = Float32Array.from(V), quat = new Float32Array(n * 4), phase = new Float32Array(n), flap = new Float32Array(n);
 for (let i = 0; i < n; i++) {
  const i3 = i * 3, sx = V[i3], sy = V[i3 + 1], sz = V[i3 + 2], sc = Math.hypot(sx, sy, sz) || 1, yaw = Math.atan2(sx, sz), pitch = Math.asin(Math.max(-1, Math.min(1, sy / sc)));
  const aLeft = C.a[i3] * Math.cos(yaw) - C.a[i3 + 2] * Math.sin(yaw), roll = Math.max(-.6, Math.min(.6, -aLeft * .08)); // bank into the turn (left wing down when turning left)
  _q.setFromEuler(_e.set(-pitch, yaw, roll)); quat.set([_q.x, _q.y, _q.z, _q.w], i * 4);
  const ph = ((t * sp.hz + C.off[i]) % 1 + 1) % 1; phase[i] = ph;
  const glide = sstep(.15, .45, Math.sin(t * .35 + C.ph[i])) * (1 - sstep(-.1, .25, pitch)); // some birds glide with wings set, mostly on the way down
  flap[i] = (.18 * glide + (1 - glide) * Math.sin(ph * 6.2832) * 1.05) * (.35 + .65 * sstep(-.35, .2, pitch));
 }
 return { n, pos, vel, quat, phase, flap, hz: sp.hz };
}

// ---------- geometry: body, head, beak, tail, (legs), two wings. Origin = body centre, forward +z, up +y, the left wing reaches +x ----------
const flat = (g, col = 1) => { g = g.index ? g.toNonIndexed() : g; g.computeVertexNormals(); g.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count * 3).fill(col), 3)); g.deleteAttribute('uv'); return g; };
const ell = (rx, ry, rz, x, y, z, col = 1, ws = 7, hs = 5) => flat(new THREE.SphereGeometry(1, ws, hs).scale(rx, ry, rz).translate(x, y, z), col);
export const LEG = .17; // body centre to the feet
export function birdGeo(legs = false) {
 const tail = new THREE.BoxGeometry(.06, .014, .26, 1, 1, 2); { const P = tail.attributes.position; for (let i = 0; i < P.count; i++) if (P.getZ(i) < 0) P.setX(i, P.getX(i) * 2.4); } tail.translate(0, .005, -.3);
 const beak = new THREE.ConeGeometry(.024, .1, 4).rotateX(Math.PI / 2).translate(0, .05, .315), g = [ell(.075, .08, .21, 0, 0, 0, 1, 8, 6), ell(.05, .05, .06, 0, .06, .2), flat(beak, .4), flat(tail, .9)];
 if (legs) for (const sx of [-1, 1]) g.push(flat(new THREE.CylinderGeometry(.008, .007, .1, 4).translate(sx * .035, -.12, .02), .3), flat(new THREE.BoxGeometry(.03, .01, .06).translate(sx * .035, -.17, .04), .3));
 return mergeParts(g);
}
const mergeParts = L => { const P = [], Cc = []; for (const g of L) { P.push(...g.attributes.position.array); Cc.push(...g.attributes.color.array); } const m = new THREE.BufferGeometry(); m.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); m.setAttribute('color', new THREE.Float32BufferAttribute(Cc, 3)); m.computeVertexNormals(); return m; };
// wing in the xz plane reaching +x (mirror = the right wing); a fan of feathered-edge triangles with a little camber
export function wingGeo(mirror = false) {
 const R = [[0, .06], [.2, .075], [.42, .03], [.56, -.1], [.45, -.19], [.3, -.17], [.15, -.15], [0, -.1]], P = [], c = [.2, .012, -.03];
 for (let i = 0; i < R.length; i++) { const a = R[i], b = R[(i + 1) % R.length]; P.push(...c, a[0], a[0] > .1 && a[0] < .4 ? .008 : 0, a[1], b[0], b[0] > .1 && b[0] < .4 ? .008 : 0, b[1]); }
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

// ---------- the builder ----------
let PL; const plumage = (c, k) => { PL ??= new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .55, side: THREE.DoubleSide }); const m = PL.clone(); m.color.set(c).multiplyScalar(k); return m; };
const GEO = {}; // shared geometries (not disposed with the object: clear() disposes per-mesh geometry, so build clones)
const _BM = new THREE.Matrix4(), _BW = new THREE.Matrix4(), _Bq = new THREE.Quaternion(), _Bqa = new THREE.Quaternion(), _Ba = new THREE.Euler(), _Bw = new THREE.Vector3();
// instance j of the mesh triple ims = [body, left wing, right wing]: hinge at the shoulder; folded: swept back along the flank, else spread and lifted by the wingbeat angle
function put(ims, j, b) {
 _BM.compose(_v.fromArray(b.pos), _Bq.fromArray(b.quat), _s.setScalar(b.sc)); ims[0].setMatrixAt(j, _BM);
 [1, -1].forEach((side, k) => { _Bqa.setFromEuler(_Ba.set(0, side * b.fold * 1.45, side * (b.fold * -.55 + (1 - b.fold) * b.flap), 'ZYX')); _BW.compose(_n.set(side * .07, .03, .02), _Bqa, _Bw.setScalar(1 - .3 * b.fold)); ims[k + 1].setMatrixAt(j, _BW.premultiply(_BM)); });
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
 const sp = SPECIES[p.species] ?? SPECIES.crow, n = Math.min(150, Math.max(1, p.count | 0)), s = sp.s, r = mul((p.seed | 0) * 31 + 5), inv = o.matrixWorld.clone().invert(), X = [];
 const gl = (x, z) => { _v.set(x, 0, z).applyMatrix4(o.matrixWorld); return (ctx.ground(_v.x, _v.z) - o.position.y) / (o.scale.x || 1); };
 const flying = p.kind === 'flying', K = birdK(p, ctx.shutter), sh = ctx.shutter || 0, mid = K >> 1, scl = [];
 const route = ctx.route && { loop: ctx.route.loop, pts: ctx.route.pts.map(v => v.clone().applyMatrix4(inv)) };
 const poses = t => Array.from({ length: K }, (_, i) => flockAt(p, Math.max(0, t + ((i + .5) / K - .5) * sh), gl, route)); // ascending in time, which the cached simulation likes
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
   const sc = s * (.92 + r() * .16), yaw = r() * 6.283, tilt = new THREE.Quaternion().setFromUnitVectors(_up, nn.clone().lerp(_up, .75).normalize()), qq = new THREE.Quaternion().setFromEuler(new THREE.Euler(-.14, yaw, 0, 'YXZ')).premultiply(tilt),
    c = q.clone().addScaledVector(_up, LEG * sc).applyMatrix4(inv); X.push({ pos: c.toArray(), quat: [qq.x, qq.y, qq.z, qq.w], fold: 1, flap: 0, sc });
  }
 }
 if (!X.length) return X;
 const k = flying ? 0 : 1; GEO[k] ??= birdGeo(!!k); GEO.wl ??= wingGeo(false); GEO.wr ??= wingGeo(true);
 const G = [GEO[k], GEO.wl, GEO.wr].map(g => g.clone()), dither = K > 1 && ctx.preview, SL = []; // one geometry set shared by all slots: one BLAS in the tracer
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
