/*
 * car-shape-check - headless: the modern parked car (gen/carModel.js, data gen/carKit.json) per body type and snow state.
 * Asserts the triangle budget, no NaN, bounding box vs real dimensions (+-5%), tumblehome (roof width / body width), ground clearance, and that the snow caps sit on the roof / bonnet / boot.
 *   FOREST_THREE=<node_modules/three> node tools/graph/car-shape-check.mjs [--dump <dir>]   (--dump writes side / front / top silhouettes as PGM)
 */
import { register } from 'node:module';
import { writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
register('./floorLoader.mjs', import.meta.url);
const THREE = await import('three');
const { default: KIT } = await import('../../src/gen/carKit.json', { with: { type: 'json' } });
const { makeCar } = await import('../../src/gen/carModel.js');
const { mergeGeometries } = await import('three/addons/utils/BufferGeometryUtils.js');
/* the streetProps helpers (put / newG / fin / box / ball), same as gen/streetProps.js */
const lin = c => c.map(x => x ** 2.2);
const KEEP = ['position', 'normal', 'uv', 'color'];
const put = (G, k, g, { p = [0, 0, 0], ry = 0, rx = 0, rz = 0, s = [1, 1, 1], c = [1, 1, 1] } = {}) => {
 for (const a in g.attributes) if (!KEEP.includes(a)) g.deleteAttribute(a);
 if (g.index) g = g.toNonIndexed();
 if (!g.attributes.normal) g.computeVertexNormals();
 g.scale(...s);
 if (rx) g.rotateX(rx);
 if (rz) g.rotateZ(rz);
 if (ry) g.rotateY(ry);
 g.translate(...p);
 const n = g.attributes.position.count;
 g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
 g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n * 2), 2));
 (G.parts[k] ??= []).push(g);
 return g;
};
const fin = G => {
 for (const k in G.parts) G.g[k] = mergeGeometries(G.parts[k]);
 return G;
};
const newG = (r = 1) => ({ g: {}, parts: {}, r });
const box = (w, h, d) => new THREE.BoxGeometry(w, h, d).translate(0, h / 2, 0);
const ball = (r, ws = 10, hs = 8) => new THREE.SphereGeometry(r, ws, hs);
const H = { THREE, put, newG, fin, box, ball };

/* targets (m): L x W x H of the whole car, sill height, roof / body width limit */
const TARGET = { hatch: [4.1, 1.78, 1.47], sedan: [4.7, 1.82, 1.45], suv: [4.6, 1.88, 1.68], van: [4.9, 1.95, 1.95] };
const BUDGET = 1100;
const dump = process.argv.includes('--dump') ? process.argv[process.argv.indexOf('--dump') + 1] : null;
let bad = 0;
const ok = (c, m) => {
 if (!c) {
  bad++;
  console.error('FAIL ' + m);
 } else console.log('ok   ' + m);
};
const tris = g => (g.index ? g.index.count : g.attributes.position.count) / 3;
const verts = g => {
 const P = g.attributes.position;
 return Array.from({ length: P.count }, (_, i) => [P.getX(i), P.getY(i), P.getZ(i)]);
};
const rays = new THREE.Raycaster();
const results = [];
const roofLen = {};
for (const body of Object.keys(TARGET)) {
 const vi = KIT.combos.findIndex(c => c[0] === body);
 for (const state of [null, 'capped', 'dusted']) {
  const G = makeCar(KIT, vi, H, state);
  const label = `${body}/${state ?? 'plain'}`;
  const all = Object.values(G.g);
  const n = all.reduce((a, g) => a + tris(g), 0);
  const nan = all.some(g => Array.from(g.attributes.position.array).some(x => !Number.isFinite(x)));
  results.push([label, n]);
  ok(n <= (state ? BUDGET : 1830), `${label}: ${n} triangles (budget ${state ? BUDGET : 1830})`);
  ok(!nan, `${label}: no NaN`);
  /* the car itself = everything but the windrow / snow caps (plain ground lump at y < 0.05 is the windrow) */
  const bodyKeys = Object.keys(G.g).filter(k => k !== 'rsnow');
  const bb = new THREE.Box3();
  for (const k of bodyKeys) for (const v of verts(G.g[k])) if (!(k === 'plain' && v[1] < 0.06 && Math.abs(v[0]) > KIT.bodies[body].W / 2 + 0.02)) bb.expandByPoint(new THREE.Vector3(...v));
  if (state === 'dusted') continue;
  const sz = bb.getSize(new THREE.Vector3());
  const [tl, tw, th] = TARGET[body];
  ok(Math.abs(sz.z - tl) / tl <= 0.05 && Math.abs(sz.x - tw) / tw <= 0.05 && Math.abs(sz.y - th) / th <= 0.05, `${label}: bbox ${sz.z.toFixed(2)} x ${sz.x.toFixed(2)} x ${sz.y.toFixed(2)} vs ${tl} x ${tw} x ${th}`);
  if (state) continue;
  /* tumblehome: glass width at the roof vs the body width at the beltline */
  const gl = verts(G.g.carglass);
  const roofY = Math.max(...gl.map(v => v[1]));
  const roofW = Math.max(...gl.filter(v => v[1] > roofY - 0.02).map(v => Math.abs(v[0]))) * 2;
  const bodyW = Math.max(...verts(G.g.carpaint).filter(v => v[1] < 1).map(v => Math.abs(v[0]))) * 2;
  ok(roofW / bodyW <= 0.85, `${label}: tumblehome ${(roofW / bodyW).toFixed(2)} (roof ${roofW.toFixed(2)} / body ${bodyW.toFixed(2)})`);
  /* flat roof: the top glass vertices (within 3 cm of the max height) span >= 0.6 m along the car, not a ridge */
  const cabV = [...gl, ...verts(G.g.carpaint).filter(v => v[1] > 1)];
  const hMax = Math.max(...cabV.map(v => v[1]));
  const zs = cabV.filter(v => v[1] > hMax - 0.03).map(v => v[2]);
  const roofL = Math.max(...zs) - Math.min(...zs);
  roofLen[body] = roofL;
  ok(roofL >= 0.6, `${label}: flat roof ${roofL.toFixed(2)} m long`);
  /* sill: lowest body-paint vertex clear of the ground */
  const sill = Math.min(...verts(G.g.carpaint).map(v => v[1]));
  const want = body === 'suv' ? [0.2, 0.26] : body === 'van' ? [0.2, 0.26] : [0.14, 0.22];
  ok(sill >= want[0] && sill <= want[1], `${label}: sill ${sill.toFixed(3)} m`);
 }
}
/* snow caps sit on the roof / bonnet / boot: ray down x = 0 onto the painted + glass surface, each cap's lowest point within 2 cm above it (or buried), top above it */
for (const body of Object.keys(TARGET)) {
 const vi = KIT.combos.findIndex(c => c[0] === body);
 for (const state of ['capped', 'dusted']) {
  const G = makeCar(KIT, vi, H, state);
  const surf = new THREE.Group();
  for (const k of ['carpaint', 'carglass']) surf.add(new THREE.Mesh(G.g[k], new THREE.MeshBasicMaterial({ side: THREE.DoubleSide })));
  surf.updateMatrixWorld(true);
  const ts = G.g.rsnow;
  /* split the merged snow into its balls by index connectivity (non-indexed: runs of equal vertex counts per ball) */
  const P = ts.attributes.position;
  const B = KIT.bodies[body];
  const D = KIT.states.detail;
  const vpb = (D.snow[0] + 1) * (D.snow[1] + 1);
  const trisPerBall = (D.snow[0] * (D.snow[1] - 1) * 2) ;
  const caps = B.snow.boot ? ['roof', 'hood', 'boot'] : ['roof', 'hood'];
  const balls = [];
  let i = 0;
  while (i < P.count) {
   /* a ball is trisPerBall*3 non-indexed vertices; the windscreen patch uses 8x5 */
   const cnt = balls.length < caps.length ? trisPerBall * 3 : (8 * (5 - 1) * 2) * 3;
   balls.push([i, Math.min(P.count, i + cnt)]);
   i += cnt;
  }
  balls.slice(0, caps.length).forEach(([a, b], bi) => {
   let ymin = 1e9, ymax = -1e9, zc = 0;
   for (let j = a; j < b; j++) {
    ymin = Math.min(ymin, P.getY(j));
    ymax = Math.max(ymax, P.getY(j));
    zc += P.getZ(j) / (b - a);
   }
   rays.set(new THREE.Vector3(0, 3, zc), new THREE.Vector3(0, -1, 0));
   const hit = rays.intersectObject(surf, true)[0];
   const sy = hit ? hit.point.y : NaN;
   const name = caps[bi];
   ok(Number.isFinite(sy) && ymin - sy <= 0.02 && ymax > sy, `${body}/${state} ${name} cap: surface ${sy.toFixed(3)}, cap ${ymin.toFixed(3)}..${ymax.toFixed(3)}`);
  });
 }
}
/* silhouettes: rasterise the triangles (painted, glass, tyres, snow) to a 8 px / 0.05 m grid */
const raster = (G, ax, ay, w0, h0, res = 120) => {
 const w = Math.ceil(w0 * res) / res;
 const h = Math.ceil(h0 * res) / res;
 const img = new Uint8Array(Math.round(w * res) * Math.round(h * res)).fill(255);
 const sx = x => Math.round((x - ax[1]) * res);
 const sy = y => Math.round(h * res) - 1 - Math.round((y - ay[1]) * res);
 const val = { carpaint: 150, carglass: 60, plain: 20, carmetal: 200, rsnow: 235, carhead: 100, cartail: 100 };
 for (const [k, g] of Object.entries(G.g)) {
  const P = g.attributes.position;
  const I = g.index;
  const n = I ? I.count : P.count;
  const pt = j => [P.getX(I ? I.getX(j) : j), P.getY(I ? I.getX(j) : j), P.getZ(I ? I.getX(j) : j)];
  for (let t = 0; t < n; t += 3) {
   const q = [pt(t), pt(t + 1), pt(t + 2)].map(v => [sx(v[ax[0]]), sy(v[ay[0]])]);
   const x0 = Math.max(0, Math.min(...q.map(a => a[0])));
   const x1 = Math.min(Math.round(w * res) - 1, Math.max(...q.map(a => a[0])));
   const y0 = Math.max(0, Math.min(...q.map(a => a[1])));
   const y1 = Math.min(Math.round(h * res) - 1, Math.max(...q.map(a => a[1])));
   const e = (a, b, p) => (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]);
   for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
    const p = [x, y];
    const a = e(q[0], q[1], p), b = e(q[1], q[2], p), c = e(q[2], q[0], p);
    if ((a >= 0 && b >= 0 && c >= 0) || (a <= 0 && b <= 0 && c <= 0)) img[y * Math.round(w * res) + x] = Math.min(img[y * Math.round(w * res) + x], val[k] ?? 128);
   }
  }
 }
 return { img, W: Math.round(w * res), H: Math.round(h * res) };
};
if (dump) {
 mkdirSync(dump, { recursive: true });
 for (const body of Object.keys(TARGET)) {
  const G = makeCar(KIT, KIT.combos.findIndex(c => c[0] === body), H, null);
  const [L, W, Hh] = TARGET[body];
  const views = { side: [[2, -L / 2 - 0.1], [1, -0.05], L + 0.2, Hh + 0.2], front: [[0, -W / 2 - 0.1], [1, -0.05], W + 0.2, Hh + 0.2], top: [[0, -W / 2 - 0.1], [2, -L / 2 - 0.1], W + 0.2, L + 0.2] };
  for (const [name, [ax, ay, w, h]] of Object.entries(views)) {
   const r = raster(G, ax, ay, w, h);
   writeFileSync(join(dump, `${body}-${name}.pgm`), Buffer.concat([Buffer.from(`P5 ${r.W} ${r.H} 255\n`), Buffer.from(r.img)]));
  }
  const r = raster(makeCar(KIT, KIT.combos.findIndex(c => c[0] === body), H, 'capped'), [2, -L / 2 - 0.1], [1, -0.05], L + 0.2, Hh + 0.3);
  writeFileSync(join(dump, `${body}-capped.pgm`), Buffer.concat([Buffer.from(`P5 ${r.W} ${r.H} 255\n`), Buffer.from(r.img)]));
 }
}
console.log('roof length: ' + Object.entries(roofLen).map(r => r[0] + '=' + r[1].toFixed(2)).join(' '));
console.log('triangles: ' + results.map(r => r.join('=')).join(' '));
process.exit(bad ? 1 : 0);
