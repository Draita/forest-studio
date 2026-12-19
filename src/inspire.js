// "Inspire me": one seed -> one coherent scene. A mood is picked first and everything else follows from it (sky, sun, fog, snow, terrain, tree layers, subject, camera, art look).
// Pure data in, applyState() object out: no THREE, no Math.random (all draws come from the seeded mul()), so the same seed gives the same scene.
// Layout lives in a camera frame: u = right of the view axis, v = distance ahead. Bands: framing trees (near), flanking stands around a gap (middle), a tree wall (background).
import { mul } from './lib/util.js';
import { REAL } from './gen/trees.js';
import { rg, ri, pk, f1, SKY, CON, BIR, MIX, BRD, SHORE, M, MOODS } from './gen/moods.js';
export { rg, ri, pk, f1, SKY, M, MOODS };
import C from './inspire.json' with { type: 'json' }; /* composition presets: figure subjects, subject tree / figure framing, foreground dressing (grass, rocks, a prop) */
const FIG = C.fig, SJ = C.subject, GR = C.grass, RK = C.rocks, PR = C.prop;
// o.mood forces a mood; o.cam = { x, z, tx, tz, s: S.cam copy, rel: serialize().cam } keeps the existing camera and composes the scene around it
export function inspire(seed, o = {}) {
 const r = mul((seed | 0) * 7919 + 13), pm = pk(r, MOODS), name = o.mood ?? pm, m = M[name], K = o.cam, lake = !!m.lake;
 // camera (always drawn, so keeping the camera does not shift the rest of the scene)
 const dx = rg(r, [-3, 3]), dz = rg(r, [4, 10]), yaw = rg(r, [-.2, .2]), cx = K ? K.x : dx, cz = K ? K.z : dz, eye = rg(r, m.eye);
 let fx = Math.sin(yaw), fz = -Math.cos(yaw); if (K) { const l = Math.hypot(K.tx - K.x, K.tz - K.z) || 1; fx = (K.tx - K.x) / l; fz = (K.tz - K.z) / l; }
 const rx = -fz, rz = fx, th = Math.atan2(-fx, -fz), W = (u, v) => [f1(cx + u * rx + v * fx, 1), f1(cz + u * rz + v * fz, 1)], P3 = (u, v) => { const [x, z] = W(u, v); return [x, 0, z]; }; // frame (u right, v ahead) -> world; th turns a stand's local x onto u
 const focal = K ? K.s.focal : ri(r, m.focal), fst = f1(rg(r, m.f), 1), asp = K ? K.s.aspect : pk(r, m.ar), [aw, ah] = asp.split(':').map(Number), a = aw / ah, lg = Math.min(36, 24 * Math.max(a, 1 / a)), sw = a >= 1 ? lg : lg * a, vh = v => v * sw / 2 / focal; // vh: visible half-width at distance v
 const sky = SKY[m.sky], dens = rg(r, m.dens), con = m.con;
 const s = { terrain: { hills: f1(rg(r, m.hills), 1), drifts: f1(rg(r, [.4, 1.1])), seed: ri(r, [1, 999]), ...m.scale && { scale: f1(rg(r, m.scale), 4) } }, sky: { top: sky[0], bottom: sky[1] },
  sun: { elev: f1(rg(r, m.sun[0]), 1), azim: ri(r, [0, 359]), intensity: f1(rg(r, m.sun[1])), ...m.sky === 'dawn' && { color: '#ffd9bc' } }, fog: { density: f1(rg(r, m.fog[0]), 4), height: ri(r, m.fog[1]), pockets: ri(r, m.fog[2]), color: sky[2], glow: f1(rg(r, [1.2, 1.9])) } };
 if (m.snow) s.snowfall = { on: true, count: ri(r, m.snow[0]), size: f1(rg(r, m.snow[1]), 4), area: ri(r, [35, 50]), streak: f1(rg(r, [.1, .3])) };
 const art = pk(r, m.art), O = [];
 // lake: its near shore sits ~8 m ahead of the camera; no stand may overlap it
 const R = lake ? ri(r, m.lake) : 0, lu = rg(r, [-6, 6]), lv = R + rg(r, [7, 10]);
 if (lake) { const [x, z] = W(lu, lv); Object.assign(s.terrain, { lake: true, lakeX: x, lakeZ: z, lakeR: R }); }
 const clear = (u, v, w, d) => !lake || Math.hypot(Math.max(Math.abs(u - lu) - w / 2 - 5, 0), Math.max(Math.abs(v - lv) - d / 2 - 5, 0)) > R + 8;
 const sp = () => r() < con ? [pk(r, CON), true] : [pk(r, m.br), false];
 // a stand = one 'trees' object; width/depth are padded 4 m inside the wanted area because the clump generator spills about that far out
 const stand = (uc, vc, w, d, n, h, ex = {}) => { if (w < 6 || !clear(uc, vc, w, d)) return; const [p, lf] = ex.sp ?? sp(), [x, z] = W(uc, vc);
  const o = ['trees', { preset: p, leaves: lf, count: Math.max(1, n | 0), width: f1(w, 1), depth: f1(d, 1), seed: ri(r, [1, 9999]), scale: f1(Math.min(1.6, h / REAL[p])), vary: .35, snow: f1(rg(r, [.15, .45])), well: .6 }, [x, 0, z], th];
  if (n >= .5) O.push(o); }; // a stand that rounds to no tree (the lone-tree moods' near-0 density) stays empty; its draws are still taken, so the rest of the seed is unchanged
 const side = (v, g, ext, d, n, h) => { for (const sg of [-1, 1]) { const out = g + ext, w = out - g - 8; stand(sg * (g + out) / 2, v, w, d, n * dens, h); } };
 // subject distance D along the view axis
 const D = lake ? lv + R + 12 : ri(r, m.D), su = f1(rg(r, [-1, 1]) * Math.max(5, vh(D) * m.gap) * .3, 1);
 // background wall first (farthest layer first), then the middle flanks around the gap, then near framing trees
 if (lake) { const v = lv + R + 26 + rg(r, [0, 6]); stand(0, v, 2 * vh(v) + 70, ri(r, [14, 22]), ri(r, [30, 55]) * dens, rg(r, [17, 24])); stand(0, v + 40, 160, 24, ri(r, [30, 50]) * dens, rg(r, [20, 26])); }
 else for (const k of [0, 1]) { const v = D + 30 + k * 35 + rg(r, [0, 10]); stand(0, v, 2 * vh(v) + 60, ri(r, [16, 26]), ri(r, [30, 60]) * dens, rg(r, [18, 24]) * (k ? 1.1 : 1)); }
 if (!lake) { for (const k of [.5, 1.15]) { const v = D * k + rg(r, [-3, 6]), g = Math.max(6, vh(v) * m.gap); side(v, g, ri(r, [24, 45]), ri(r, [12, 22]), ri(r, [8, 16]), rg(r, [14, 20])); } }
 else for (const sg of [-1, 1]) { const v = lv + rg(r, [-6, 10]); stand(sg * (R + 34), v, 28, 20, ri(r, [5, 10]) * dens, rg(r, [12, 18])); }
 { const vn = rg(r, [11, 18]); side(vn, Math.max(6, vh(vn) * m.gap * .9), ri(r, [14, 30]), rg(r, [8, 14]), ri(r, [2, 5]), rg(r, [12, 18])); }
 // subject
 const [sx, sz] = W(su, D); let ty = eye + D * .07;
 if (m.subj === 'shore' || m.subj === 'tree') { const [p, lf] = m.subj === 'shore' ? [pk(r, SHORE), false] : r() < con ? [SJ.conifer, true] : [pk(r, m.br), false]; O.push(['trees', { preset: p, leaves: lf, count: 1, seed: ri(r, [1, 9999]), scale: f1(Math.min(1.6, rg(r, m.sh ?? SJ.h) / REAL[p])), snow: f1(rg(r, m.tsn ?? SJ.snow)), well: SJ.well }, [sx, 0, sz], th + rg(r, [0, 6.28])]); if (m.subj === 'shore') ty = eye + D * SJ.shoreTy; }
 else if (m.subj === 'figure') { const [k, p] = pk(r, FIG); O.push([k, { ...p }, [sx, 0, sz], th + Math.PI + rg(r, SJ.figTurn)]); ty = SJ.figTy; }
 else ty = eye + D * SJ.otherTy;
 // trail: a footpath from just ahead of the camera through the gap to (and past) the subject
 if (!lake && (m.subj === 'trail' || r() < (m.trail ?? 0))) { const n = 7, e = D + (m.subj === 'trail' ? 24 : 10), ph = rg(r, [0, 6.28]), am = rg(r, [.5, 1.6]), path = [...Array(n)].map((_, i) => { const v = 2 + (e - 2) * i / (n - 1), t = v / D; return W(f1((t < 1 ? su * t : su) + Math.sin(ph + v * .12) * am, 1), v); });
  O.push(['trail', { length: 30, stride: f1(rg(r, [.55, .75])), wander: .08, walkers: 1, seed: ri(r, [1, 999]), color: '#7a838b', depth: .16, drag: .5, age: .15, path }, [0, 0, 0], 0]); }
 // ground cover and a prop beside the path, in the foreground only (never in the lake)
 if (!lake) { if (r() < (m.grass ?? 0)) { const v = rg(r, GR.v); O.push(['scatter', { type: GR.type, count: ri(r, GR.count), width: 2 * vh(v) + GR.pad, depth: GR.depth, seed: ri(r, [1, 999]), scale: GR.scale, snow: GR.snow, color: GR.color }, P3(0, v + GR.ahead), th]); }
  if (r() < RK.p) { const v = rg(r, RK.v), u = pk(r, [-1, 1]) * (vh(v) * RK.side + RK.off); if (!m.bare) O.push(['scatter', { type: RK.type, count: ri(r, RK.count), width: RK.width, depth: RK.depth, seed: ri(r, [1, 999]), scale: RK.scale, snow: RK.snow, color: RK.color }, P3(u, v), th]); }
  if (r() < PR.p) { const v = rg(r, PR.v), u = pk(r, [-1, 1]) * (vh(v) * PR.side + PR.off), [x, z] = W(u, v); if (!m.bare) O.push(['prop', { type: pk(r, PR.types), seed: ri(r, [1, 999]), scale: f1(rg(r, PR.scale)), snow: PR.snow }, [x, 0, z], rg(r, [0, 6.28])]); } }
 // camera: focused on the subject (autofocus off, so the distance is the one composed here)
 const [tx, tz] = [sx, sz], foc = f1(Math.hypot(tx - cx, tz - cz), 1);
 s.cam = K ? { ...K.s } : { focal, fStop: fst, aspect: asp, af: false, focus: foc, eye: f1(eye, 1) }; s.art = { preset: art };
 if (m.exp) s.render = { exposure: f1(rg(r, m.exp)) };
 if (m.nat != null) s.nature = { amount: m.nat };
 if (m.clouds) s.clouds = { cover: f1(rg(r, m.clouds[0])), dark: f1(rg(r, m.clouds[1])), streak: f1(rg(r, m.clouds[2])), dir: ri(r, [0, 359]) };
 return { u: 2, mood: name, s, cam: K ? K.rel : [f1(cx, 1), f1(eye, 2), f1(cz, 1), tx, f1(ty, 1), tz], objs: O };
}
/* 10 km world: turn a framed scene (camera, objects, lake, trail path; all about the origin) to the heading whose skyline shows the most separate ridge layers,
   each one rising above the last as seen from eye height, with the top of the skyline low in the frame (negative space). M(x, z) = macro height over the window ground; H(x, z) = macro + horizon ring height (optional) for the 5-60 km view.
   Deterministic: 24 headings, the first best wins. Returns the turn (radians) */
export function aimWorld(st, M, H) {
 const [cx, cy, cz, tx, , tz] = st.cam,
  h0 = Math.atan2(tx - cx, tz - cz);
 let best = -1e9,
  phi = 0;
 for (let k = 0; k < 24; k++) {
  const a = h0 + (k / 24) * 6.2832,
   sa = Math.sin(a),
   ca = Math.cos(a);
  let top = -1,
   layers = 0,
   lastD = 0;
  for (let d = 300; d < 6000; d *= 1.12) {
   const e = Math.atan((M(cx + sa * d, cz + ca * d) - cy) / d);
   if (e > top + 0.002) {
    if (d > lastD * 1.6) layers++;
    lastD = d;
    top = e;
   }
  }
  /* real peaks over the horizon (up to 0.12 rad) score, a flat run-out at the edge costs */
  const s = Math.min(layers, 4) - Math.max(0, top - 0.1) * 30 - (k ? 0 : -0.01) + (H ? Math.min(top, 0.12) * 8 - (top < 0.01 ? 1 : 0) : 0);
  if (s > best) {
   best = s;
   phi = (k / 24) * 6.2832;
  }
 }
 if (!phi) return 0;
 const c = Math.cos(phi),
  s = Math.sin(phi),
  R = (x, z) => [x * c + z * s, -x * s + z * c];
 const [ax, az] = R(cx, cz),
  [bx, bz] = R(tx, tz);
 st.cam = [ax, cy, az, bx, st.cam[4], bz];
 for (const o of st.objs) {
  const [x, z] = R(o[2][0], o[2][2]);
  o[2] = [x, o[2][1], z];
  o[3] = (o[3] ?? 0) + phi;
  if (o[1].path) o[1].path = o[1].path.map(([px, pz]) => R(px, pz));
 }
 const T = st.s.terrain;
 if (T?.lake) [T.lakeX, T.lakeZ] = R(T.lakeX, T.lakeZ);
 return phi;
}
