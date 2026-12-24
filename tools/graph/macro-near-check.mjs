/* node tools/graph/macro-near-check.mjs: the near trees of the macro forest (nearPick.js): every tree whose shadow lands in the picture is in the list, also one behind the camera; what the casters cost in triangles, the real meshes (as before, and
   still while a template has no caster) against the light ones (shadowTree.js); the caps hold and trees in view go before the others. Truth: points up each trunk are followed along the light to the ground of the real map and looked up in the view and the sun's box. */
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
const { groupVariant } = await imp('src/graph/sinks/groupGeo.js'), { lodGeo, woodLOD, cardLOD, noFoot, LODK } = await imp('src/gen/lod.js'), { MAX_TRI } = await imp('src/macro/shadowTree.js'), { variantOf, SHAPE_YOUNG } = await imp('src/macro/trees.js'), FORMS = (await import('../../src/gen/treeForms.json', { with: { type: 'json' } })).default;
let bad = 0; const ok = (c, m) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if (!c) bad++; };
const seed = 1, g = macroGrid({ seed, size: 10000, mtnH: 1500, mtnScale: 1, erosion: 0.6 }), pw = pickWindow(g), L0 = sampler(g, pw).alt(0, 0), S = sampler(g, { wx: pw.wx, wz: pw.wz, L0 });
const world = { seed, cover: 0.6, treeline: 1000, snowline: 1150, windDir: 0, wx: pw.wx, wz: pw.wz, fill: false };
/* triangles of the five grown spruces at the three levels (forest.js geoAt: the parts' own LODs, the needles whole in the second band) */
const host = { needleTex: () => ({}), frostTex: () => ({}), twigTex: () => ({ map: {} }) }, n3 = q => (q.index?.count ?? q.attributes.position.count) / 3;
const TRI = [0, 1, 2, 3, 4].map(v => {
 const f = v < 3 ? { gp: { ...FORMS.stand.gp, silhouette: { ...FORMS.stand.gp.silhouette, ...FORMS.stand.byVariant[v].silhouette } } } : v === 3 ? FORMS.open : FORMS.young, t = groupVariant({ preset: 'Pine Large', snow: 0.5, twigs: 1, branches: 1, leaves: true, scale: 1, gp: f.gp }, 8 + 17 * v, f.height || 0, null, host);
 return LODK.map((k, l) => [[t.b, woodLOD], [t.l, cardLOD], [t.s && noFoot(t.s), lodGeo], [t.co, lodGeo]].reduce((s, [g, lod], j) => { if (!g) return s; if (!l || (j === 1 && l === 1)) return s + n3(g); const q = lod(g, k); return s + (n3(q) > 2000 /* 6000 indices */ && n3(q) > 0.6 * n3(g) ? n3(lodGeo(g, k, true)) : n3(q)); }, 0));
});
console.log('triangles of the five templates at the three levels:', TRI.map(t => t.map(Math.round).join(' / ')).join(', '), '; a light caster:', MAX_TRI);
const MAX = 700, CMAX = 1400, Hs = s => w => Math.min((Math.floor(w / 512) / 600) * (s === SHAPE_YOUNG ? FORMS.young.height : 22), 35), H = Hs(0), cache = new Map(), chunk = (i, j) => { const k = i + ',' + j; if (!cache.has(k)) cache.set(k, buildChunk(world, S, i, j)); return cache.get(k); };
let oldMiss = 0, miss = 0, lightMiss = 0, tested = 0, full = 0;
/* stands: the densest chunks of a stretch of forest, looked at from their middle */
const spots = []; for (let i = -14; i <= -5; i++) for (let j = -4; j <= 6; j++) spots.push([chunk(i, j).n, i, j]);
spots.sort((a, b) => b[0] - a[0]);
for (const [, i, j] of [spots[0], spots[12], spots[40]]) for (const elev of [8, 20, 45]) {
 const x = (i + 0.5) * CHUNK, z = (j + 0.5) * CHUNK, cam = new THREE.PerspectiveCamera(40, 1.5, 0.1, 20000), yaw = 0.7; cam.position.set(x, S.top(x, z, 1.2) + 1.8, z); cam.lookAt(x + Math.cos(yaw) * 10, cam.position.y - 0.5, z + Math.sin(yaw) * 10); cam.updateMatrixWorld();
 const fr = new THREE.Frustum().setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse)), planes = fr.planes.map(p => [p.normal.x, p.normal.y, p.normal.z, p.constant]);
 /* the sun behind the camera, a little to the side */
 const e = (elev * Math.PI) / 180, a = yaw + Math.PI - 0.3, d = [Math.cos(a) * Math.cos(e), Math.sin(e), Math.sin(a) * Math.cos(e)], cx = x + Math.cos(yaw) * 35, cz = z + Math.sin(yaw) * 35, c = [cx, S.M(cx, cz), cz], half = 60;
 /* the trees of the nine chunks round the camera, a buffer per shape */
 const by = new Map(); for (let q = -1; q <= 1; q++) for (let p = -1; p <= 1; p++) { const r = chunk(i + p, j + q); r.counts.forEach((n, s) => n && (by.get(s) ?? by.set(s, []).get(s)).push(...r.data.subarray(r.start[s] * 4, (r.start[s] + n) * 4))); }
 const shapes = [...by].map(([s, d]) => ({ s, b: Float32Array.from(d), end: d.length / 4, h: Hs(s) })), id = t => t[0] * 1e6 + t[1], ids = l => new Set(l.map(id)), opt = { x, z, R: 85, near: 30, planes, max: MAX, maxCast: CMAX, sun: { d, c, half: half + 8 } };
 const r0 = pickNear(shapes, { ...opt, sun: null }), r = pickNear(shapes, opt), q = pickNear(shapes.map(s => ({ ...s, light: true })), opt), inL = ids(r.list), in0 = ids(r0.list), inC = ids(q.casters);
 const inView = (X, Y, Z) => planes.every(p => p[0] * X + p[1] * Y + p[2] * Z + p[3] >= 0);
 for (const { s: sh, b, end, h } of shapes) for (let t = 0; t < end; t++) {
  if (!b[t * 4 + 3]) continue;
  const X = b[t * 4], Y = b[t * 4 + 1], Z = b[t * 4 + 2]; if (Math.hypot(X - x, Z - z) > 85) continue;
  let lands = false; for (let k = 1; k <= 8 && !lands; k++) for (let s = 0.5, y0 = Y + (h(b[t * 4 + 3]) * k) / 8; s < 170; s += 1) { const PX = X - d[0] * s, PY = y0 - d[1] * s, PZ = Z - d[2] * s; if (PY > S.top(PX, PZ, 1.2)) continue; const rx = PX - c[0], ry = PY - c[1], rz = PZ - c[2], q = rx * d[0] + ry * d[1] + rz * d[2], u = [rx - d[0] * q, ry - d[1] * q, rz - d[2] * q], hx = Math.hypot(d[0], d[2]); lands = inView(PX, PY, PZ) && Math.abs((u[0] * d[2] - u[2] * d[0]) / hx) < half && Math.hypot(...u) < half * 1.2; break; }
  if (!lands) continue;
  const n = id([sh, t]); tested++; if (!in0.has(n)) oldMiss++; if (!inL.has(n)) r.list.length < MAX ? miss++ : full++; if (!inC.has(n)) lightMiss++;
 }
 const tri = l => l.reduce((n, t) => n + TRI[variantOf(t[0])]?.[t[3] ? 2 : t[2] < 196 ? 0 : t[2] < 2025 ? 1 : 2], 0), T1 = tri(r.list), T2 = q.casters.length * MAX_TRI, M = v => (v / 1e6).toFixed(2) + ' M';
 console.log(`stand ${i},${j} sun ${elev} deg: ${r.seen} trees in view; real meshes as casters: ${r.list.length} trees, ${M(T1)} triangles a shadow redraw; light casters: ${q.casters.length} trees, ${M(T2)} (${(T1 / T2).toFixed(1)} times fewer), ${q.casters.filter(t => !in0.has(id(t))).length} of them not in the drawn list`);
 ok(q.casters.length < CMAX && q.list.length === r0.list.length && T2 < T1 / 4, 'the light casters: under their cap, no real mesh out of view, less than a quarter of the triangles');
 ok(r.list.length <= MAX && r.seen === r0.seen && r.list.slice(0, r.seen).every((t, n) => !t[3] && id(t) === id(r0.list[n])), 'the trees in view are the same as before and the cap holds');
}
ok(tested > 0 && oldMiss > 0 && miss === 0, `real meshes: of ${tested} trees whose shadow lands in the picture ${miss} are missing where the list has room (${oldMiss} without the search for casters), ${full} because 700 are in view`);
ok(lightMiss === 0, `light casters: ${lightMiss} of them are missing, also with 700 trees in view`);
{ /* the cap: trees in view first */
 const n = 900, b = new Float32Array(n * 4); for (let t = 0; t < n; t++) b.set([10 + (t % 30), 0, (t < 650 ? 0 : -60) + ((t / 30) | 0) * 0.1, 512 * 500], t * 4);
 const planes = [[0, 0, 1, 10], ...Array(5).fill([0, 0, 0, 1])], r = pickNear([{ s: 0, b, end: n, h: H }], { x: 0, z: 0, R: 85, near: 5, planes: [[0, 0, 1, -48 + 10], ...planes.slice(1)], sun: { d: [0, 0.3, -0.954], c: [10, 0, 0], half: 68 }, max: MAX });
 ok(r.list.length === MAX && r.seen === 650 && r.list.slice(0, 650).every(t => !t[3]) && r.cut2 === null, `650 in view and 250 behind: ${r.seen} in view, ${r.list.length} in all`);
}
{ /* the wiring: the light casters are on a layer of their own, out of the path tracer's scene, and freed with their template */
 const { readFileSync } = await import('node:fs'), F = readFileSync(new URL('../../src/macro/forest.js', import.meta.url), 'utf8'), C = readFileSync(new URL('../../src/macro/shadowCast.js', import.meta.url), 'utf8'), U = F.slice(F.indexOf('function castUpdate'), F.indexOf('function nearUpdate'));
 ok(/layers\.set\(CAST_LAYER\)/.test(U) && /shadow\.camera\.layers\.enable\(CAST_LAYER\)/.test(U) && /userData\.noTrace = true/.test(U), 'the casters: only the sun\'s shadow camera sees them, the path tracer never does');
 ok(/addEventListener\('dispose', e\.off\)/.test(C) && /keepCasters\(used\)/.test(F) && /im\.castShadow = !LC\[s\]/.test(F), 'freed with the template; the real meshes stop casting only where a caster stands in');
}
console.log(bad ? bad + ' failures' : 'macro near ok');
process.exit(bad ? 1 : 0);
