/* node tools/graph/macro-near-check.mjs: the near trees of the macro forest (nearPick.js): every tree whose shadow lands in the picture is in the list, also one behind the camera; what those extra casters cost in triangles; the cap of
   trees holds and trees in view go before them. Truth: points up each trunk are followed along the light to the ground of the real map and looked up in the view and the sun's box. */
import { register } from 'node:module';
import { pathToFileURL } from 'node:url';
import path from 'node:path';
const ctx = () => new Proxy(function () {}, { get: (t, k) => (k === 'createLinearGradient' || k === 'createRadialGradient' ? () => ({ addColorStop() {} }) : k === 'getImageData' ? (x, y, w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }) : ctx()), set: () => true, apply: () => ctx() });
const el = () => { const L = {}; return { getContext: ctx, style: {}, width: 0, height: 0, addEventListener: (k, f) => (L[k] = f), removeEventListener() {}, set src(v) { setTimeout(() => L.error?.(new Error('no images'))) } }; };
globalThis.document = { createElement: el, createElementNS: el }; globalThis.location = { protocol: 'http:' }; globalThis.window = globalThis;
register('./legacyHook.mjs', import.meta.url);
const { loadNodes, rootDir } = await import('./loadNodes.mjs');
await loadNodes();
const imp = p => import(pathToFileURL(path.join(rootDir, p)).href);
const THREE = await import('three/webgpu'), { MeshoptSimplifier } = await import('three/addons/libs/meshopt_simplifier.module.js');
await MeshoptSimplifier.ready;
const { macroGrid } = await imp('src/macro/height.js'), { sampler, pickWindow } = await imp('src/macro/sample.js'), { buildChunk, CHUNK } = await imp('src/macro/forestCore.js'), { pickNear } = await imp('src/macro/nearPick.js');
const { groupVariant } = await imp('src/graph/sinks/groupGeo.js'), { lodGeo, LODK } = await imp('src/gen/lod.js'), FORMS = (await import('../../src/gen/treeForms.json', { with: { type: 'json' } })).default;
let bad = 0; const ok = (c, m) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if (!c) bad++; };
const seed = 1, g = macroGrid({ seed, size: 10000, mtnH: 1500, mtnScale: 1, erosion: 0.6 }), pw = pickWindow(g), L0 = sampler(g, pw).alt(0, 0), S = sampler(g, { wx: pw.wx, wz: pw.wz, L0 });
const world = { seed, cover: 0.6, treeline: 1000, snowline: 1150, windDir: 0, wx: pw.wx, wz: pw.wz, fill: false };
/* triangles of a grown spruce at the three levels (forest.js geoAt): bark, needles and snow */
const host = { needleTex: () => ({}), frostTex: () => ({}), twigTex: () => ({ map: {} }) }, vt = groupVariant({ preset: 'Pine Large', snow: 1, twigs: 1, branches: 1, leaves: true, scale: 1, gp: FORMS.stand.gp }, 25, 0, null, host);
const n3 = q => (q.index?.count ?? q.attributes.position.count) / 3, TRI = LODK.map((k, l) => [vt.b, vt.l, vt.t].filter(Boolean).reduce((s, q, j) => s + n3(l ? lodGeo(q, k, j > 0) : q), 0));
console.log('triangles of a spruce at the three levels:', TRI.map(v => Math.round(v)).join(', '));
const MAX = 700, H = w => Math.min((Math.floor(w / 512) / 600) * 22, 35), cache = new Map(), chunk = (i, j) => { const k = i + ',' + j; if (!cache.has(k)) cache.set(k, buildChunk(world, S, i, j)); return cache.get(k); };
let oldMiss = 0, miss = 0, worst = 0, tested = 0;
/* stands: the densest chunks of a stretch of forest, looked at from their middle */
const spots = []; for (let i = -14; i <= -5; i++) for (let j = -4; j <= 6; j++) spots.push([chunk(i, j).n, i, j]);
spots.sort((a, b) => b[0] - a[0]);
for (const [, i, j] of [spots[0], spots[12], spots[40]]) for (const elev of [8, 20, 45]) {
 const x = (i + 0.5) * CHUNK, z = (j + 0.5) * CHUNK, cam = new THREE.PerspectiveCamera(40, 1.5, 0.1, 20000), yaw = 0.7; cam.position.set(x, S.top(x, z, 1.2) + 1.8, z); cam.lookAt(x + Math.cos(yaw) * 10, cam.position.y - 0.5, z + Math.sin(yaw) * 10); cam.updateMatrixWorld();
 const fr = new THREE.Frustum().setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse)), planes = fr.planes.map(p => [p.normal.x, p.normal.y, p.normal.z, p.constant]);
 /* the sun behind the camera, a little to the side */
 const e = (elev * Math.PI) / 180, a = yaw + Math.PI - 0.3, d = [Math.cos(a) * Math.cos(e), Math.sin(e), Math.sin(a) * Math.cos(e)], cx = x + Math.cos(yaw) * 35, cz = z + Math.sin(yaw) * 35, c = [cx, S.M(cx, cz), cz], half = 60;
 const D = []; for (let q = -1; q <= 1; q++) for (let p = -1; p <= 1; p++) { const r = chunk(i + p, j + q); D.push(r.data); }
 const b = new Float32Array(D.reduce((s, q) => s + q.length, 0)); let o = 0; for (const q of D) (b.set(q, o), (o += q.length));
 const shapes = [{ s: 0, b, end: b.length / 4, h: H }], opt = { x, z, R: 85, near: 30, planes, max: MAX }, r0 = pickNear(shapes, { ...opt, sun: null }), r = pickNear(shapes, { ...opt, sun: { d, c, half: half + 8 } }), inL = new Set(r.list.map(t => t[1])), in0 = new Set(r0.list.map(t => t[1]));
 const inView = (X, Y, Z) => planes.every(p => p[0] * X + p[1] * Y + p[2] * Z + p[3] >= 0);
 for (let t = 0; t < b.length / 4; t++) {
  const X = b[t * 4], Y = b[t * 4 + 1], Z = b[t * 4 + 2]; if (Math.hypot(X - x, Z - z) > 85) continue;
  let lands = false; for (let k = 1; k <= 8 && !lands; k++) for (let s = 0.5, y0 = Y + (H(b[t * 4 + 3]) * k) / 8; s < 170; s += 1) { const PX = X - d[0] * s, PY = y0 - d[1] * s, PZ = Z - d[2] * s; if (PY > S.top(PX, PZ, 1.2)) continue; const rx = PX - c[0], ry = PY - c[1], rz = PZ - c[2], q = rx * d[0] + ry * d[1] + rz * d[2], u = [rx - d[0] * q, ry - d[1] * q, rz - d[2] * q], hx = Math.hypot(d[0], d[2]); lands = inView(PX, PY, PZ) && Math.abs((u[0] * d[2] - u[2] * d[0]) / hx) < half && Math.hypot(...u) < half * 1.2; break; }
  if (!lands) continue;
  tested++; if (!in0.has(t) && r0.cut2 === null) oldMiss++; if (!inL.has(t) && r.list.length < MAX) miss++;
 }
 const extra = r.list.length - r.seen, tri = q => q.reduce((s, t) => s + TRI[t[3] ? 2 : t[2] < 196 ? 0 : t[2] < 2025 ? 1 : 2], 0), T0 = tri(r0.list), T1 = tri(r.list); worst = Math.max(worst, (T1 - T0) / T0);
 console.log(`stand ${i},${j} sun ${elev} deg: ${r.seen} trees as before (${(T0 / 1e6).toFixed(2)} M triangles), ${extra} casters out of view (+${((T1 - T0) / 1e6).toFixed(2)} M, +${((100 * (T1 - T0)) / T0).toFixed(0)} %)`);
 ok(r.list.length <= MAX && r.seen === r0.seen && r.list.slice(0, r.seen).every((t, n) => !t[3] && t[1] === r0.list[n][1]), 'the trees in view are the same as before and the cap holds');
}
ok(tested > 0 && oldMiss > 0 && miss === 0, `of ${tested} trees whose shadow lands in the picture ${miss} are missing (${oldMiss} were)`);
{ /* the cap: trees in view first */
 const n = 900, b = new Float32Array(n * 4); for (let t = 0; t < n; t++) b.set([10 + (t % 30), 0, (t < 650 ? 0 : -60) + ((t / 30) | 0) * 0.1, 512 * 500], t * 4);
 const planes = [[0, 0, 1, 10], ...Array(5).fill([0, 0, 0, 1])], r = pickNear([{ s: 0, b, end: n, h: H }], { x: 0, z: 0, R: 85, near: 5, planes: [[0, 0, 1, -48 + 10], ...planes.slice(1)], sun: { d: [0, 0.3, -0.954], c: [10, 0, 0], half: 68 }, max: MAX });
 ok(r.list.length === MAX && r.seen === 650 && r.list.slice(0, 650).every(t => !t[3]) && r.cut2 === null, `650 in view and 250 behind: ${r.seen} in view, ${r.list.length} in all`);
}
console.log(bad ? bad + ' failures' : 'macro near ok');
process.exit(bad ? 1 : 0);
