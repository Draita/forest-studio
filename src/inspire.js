// "Inspire me": one seed -> one coherent scene. A mood is picked first and everything else follows from it (sky, sun, fog, snow, terrain, tree layers, subject, camera, art look).
// Pure data in, applyState() object out: no THREE, no Math.random (all draws come from the seeded mul()), so the same seed gives the same scene.
// Layout lives in a camera frame: u = right of the view axis, v = distance ahead. Bands: framing trees (near), flanking stands around a gap (middle), a tree wall (background).
import { mul } from './lib/util.js';
import { REAL } from './gen/trees.js';
export const rg = (r, [a, b]) => a + (b - a) * r(), ri = (r, v) => Math.round(rg(r, v)), pk = (r, a) => a[r() * a.length | 0], f1 = (x, n = 2) => +x.toFixed(n);
export const SKY = { cool: ['#dde4ea', '#f6f3ec', '#e3e8ee'], dawn: ['#c9d2e0', '#f1ddd0', '#e9e1dd'], snow: ['#cfd6dc', '#e4e7ea', '#d8dde2'], pale: ['#c9d8e8', '#f2f1ec', '#e6ebf0'] }; // top, horizon, fog
const CON = ['Pine Small', 'Pine Medium', 'Pine Large'], BIR = ['Birch Medium', 'Birch Large', 'Aspen Medium'], MIX = ['Birch Medium', 'Aspen Medium', 'Alder Medium'], BRD = ['Beech Medium', 'Oak Medium', 'Hornbeam Medium', 'Ash Medium'], SHORE = ['Birch Large', 'Alder Large', 'Ash Large'];
const FIG = [['group', { variant: 'Standing alone', tone: .95 }], ['group', { variant: 'Lone walker', tone: .95 }], ['person', { who: 'man', pose: 'stand', mirror: false, tone: .95 }], ['group', { variant: 'Mother and child', tone: .95 }], ['group', { variant: 'Parent and child walking', tone: .95 }]];
// per mood: ranges are [min, max], all inside LIM. con: share of conifer stands, br: broadleaf pool; dens: tree count factor; gap: half-width of the middle gap as a share of the visible half-width
export const M = {
 'foggy grove': { sky: 'cool', hills: [1, 3], sun: [[10, 20], [.1, .25]], fog: [[.018, .026], [50, 90], [8, 11]], art: ['Foggy Field', 'Overcast photo'], focal: [40, 60], f: [5.6, 8], ar: ['4:5', '3:2'], eye: [1.5, 1.7], D: [24, 38], subj: 'tree', con: .75, br: MIX, dens: [.9, 1.2], gap: .4, trail: .5, grass: .6 },
 'still lake at dawn': { sky: 'dawn', hills: [2, 4], sun: [[-2, 4], [.35, .8]], fog: [[.004, .008], [40, 80], [2, 5]], lake: [30, 44], art: ['Etching', 'Colour film', 'Foggy Field'], focal: [35, 50], f: [8, 11], ar: ['3:2', '16:9'], eye: [1.4, 1.6], subj: 'shore', con: .3, br: SHORE, dens: [.9, 1.2], gap: .5 },
 'open hill line': { sky: 'pale', hills: [6, 8], scale: [.007, .009], sun: [[12, 24], [.3, .55]], fog: [[.009, .012], [70, 120], [3, 6]], art: ['Overcast photo', 'Return Home'], focal: [60, 100], f: [8, 11], ar: ['3:2', '16:9'], eye: [1.7, 2], D: [22, 32], subj: 'figure', con: .8, br: BRD, dens: [.45, .75], gap: .6, grass: .8 },
 'dense spruce forest in snowfall': { sky: 'snow', hills: [.5, 2], sun: [[6, 14], [.05, .15]], fog: [[.022, .032], [40, 70], [8, 12]], snow: [[9000, 13000], [.006, .009]], art: ['Snowfall Silver', 'Etching'], focal: [28, 40], f: [4, 5.6], ar: ['4:5', '2:3'], eye: [1.5, 1.7], D: [20, 30], subj: 'trail', con: 1, br: MIX, dens: [1.3, 1.7], gap: .3 },
 'birch edge in thin mist': { sky: 'pale', hills: [1, 3], sun: [[8, 16], [.45, .7]], fog: [[.007, .011], [60, 100], [3, 6]], art: ['Colour film', 'Overcast photo'], focal: [70, 100], f: [3.2, 5.6], ar: ['3:2', '4:5'], eye: [1.5, 1.7], D: [20, 30], subj: 'tree', con: .15, br: BIR, dens: [.8, 1.1], gap: .5, trail: .3, grass: .9 },
 'clearing with figure': { sky: 'cool', hills: [1, 3], sun: [[10, 18], [.15, .35]], fog: [[.012, .017], [60, 90], [5, 8]], art: ['Snowfall Silver', 'Overcast photo', 'Etching'], focal: [70, 100], f: [2.8, 4], ar: ['3:2', '4:5'], eye: [1.5, 1.7], D: [14, 22], subj: 'figure', con: .65, br: BIR, dens: [.8, 1.1], gap: 1, grass: .5 },
};
export const MOODS = Object.keys(M);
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
  O.push(['trees', { preset: p, leaves: lf, count: Math.max(1, n | 0), width: f1(w, 1), depth: f1(d, 1), seed: ri(r, [1, 9999]), scale: f1(Math.min(1.6, h / REAL[p])), vary: .35, snow: f1(rg(r, [.15, .45])), well: .6 }, [x, 0, z], th]); };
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
 if (m.subj === 'shore' || m.subj === 'tree') { const [p, lf] = m.subj === 'shore' ? [pk(r, SHORE), false] : r() < con ? ['Pine Large', true] : [pk(r, m.br), false]; O.push(['trees', { preset: p, leaves: lf, count: 1, seed: ri(r, [1, 9999]), scale: f1(Math.min(1.6, rg(r, [16, 22]) / REAL[p])), snow: f1(rg(r, [.2, .45])) }, [sx, 0, sz], th + rg(r, [0, 6.28])]); if (m.subj === 'shore') ty = eye + D * .075; }
 else if (m.subj === 'figure') { const [k, p] = pk(r, FIG); O.push([k, { ...p }, [sx, 0, sz], th + Math.PI + rg(r, [-.7, .7])]); ty = 1.3; }
 else ty = eye + D * .03;
 // trail: a footpath from just ahead of the camera through the gap to (and past) the subject
 if (!lake && (m.subj === 'trail' || r() < (m.trail ?? 0))) { const n = 7, e = D + (m.subj === 'trail' ? 24 : 10), ph = rg(r, [0, 6.28]), am = rg(r, [.5, 1.6]), path = [...Array(n)].map((_, i) => { const v = 2 + (e - 2) * i / (n - 1), t = v / D; return W(f1((t < 1 ? su * t : su) + Math.sin(ph + v * .12) * am, 1), v); });
  O.push(['trail', { length: 30, stride: f1(rg(r, [.55, .75])), wander: .08, walkers: 1, seed: ri(r, [1, 999]), color: '#7a838b', depth: .16, drag: .5, age: .15, path }, [0, 0, 0], 0]); }
 // ground cover and a prop beside the path, in the foreground only (never in the lake)
 if (!lake) { if (r() < (m.grass ?? 0)) { const v = rg(r, [8, 14]); O.push(['scatter', { type: 'dry grass', count: ri(r, [120, 300]), width: 2 * vh(v) + 14, depth: 14, seed: ri(r, [1, 999]), scale: 1.1, snow: .3, color: '#4f4536' }, P3(0, v + 4), th]); }
  if (r() < .35) { const v = rg(r, [9, 16]), u = pk(r, [-1, 1]) * (vh(v) * .55 + 3); O.push(['scatter', { type: 'rocks', count: ri(r, [6, 12]), width: 12, depth: 8, seed: ri(r, [1, 999]), scale: .6, snow: .8, color: '#5d5a55' }, P3(u, v), th]); }
  if (r() < .3) { const v = rg(r, [10, 16]), u = pk(r, [-1, 1]) * (vh(v) * .5 + 3.5), [x, z] = W(u, v); O.push(['prop', { type: pk(r, ['fallen log', 'tree stump']), seed: ri(r, [1, 999]), scale: f1(rg(r, [.8, 1.2])), snow: .6 }, [x, 0, z], rg(r, [0, 6.28])]); } }
 // camera: focused on the subject (autofocus off, so the distance is the one composed here)
 const [tx, tz] = [sx, sz], foc = f1(Math.hypot(tx - cx, tz - cz), 1);
 s.cam = K ? { ...K.s } : { focal, fStop: fst, aspect: asp, af: false, focus: foc, eye: f1(eye, 1) }; s.art = { preset: art };
 return { u: 2, mood: name, s, cam: K ? K.rel : [f1(cx, 1), f1(eye, 2), f1(cz, 1), tx, f1(ty, 1), tz], objs: O };
}
