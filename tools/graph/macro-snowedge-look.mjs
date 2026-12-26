/* node tools/graph/macro-snowedge-look.mjs <scene.json> <out.png> [--x0 --y0 --x1 --y1 (crop of the 1200 x 800 picture)] [--zoom 1] [--ss 1 (samples a side of a pixel)] [--patch file.json] [--term name] [--tr] [--side]
   The near ground on the processor (no graphics card, no browser): the real meshes (selectChunks, fillMacro, the rock tiles and the chunks sunk under them) and the real shader source of chunks.js (aerialGround.mjs) with the rock and snow
   photos. Light: the open sky of a face in the mountain's shadow; --side writes a second picture (out.side.png) with a sun from the left. --patch: [[text, other text], ...] tried in chunks.js. --term a:lo:hi,b:lo:hi: the values of names inside groundNodes as grey, beside the picture (out.a.png). --tr: the colour and normal that
   Render bakes. Left out: shadows cast by the ground, the sky view, the bounced light, the snow's glow and sheen. */
import './_docstub.mjs';
import fs from 'node:fs';
import * as THREE from 'three';
import { setup, png } from './macro-photo-look.mjs';
import { world, agx } from './aerialGround.mjs';
import { compile, tsl } from './tslcpu.mjs';
import { selectChunks, NV, NC, ROOT, chunkIndex } from '../../src/macro/chunkgrid.js';
import { fillMacro } from '../../src/macro/chunkFill.js';
import { setRockPhoto } from '../../src/macro/rockPhoto.js';
import { tileInfo, buildTile, tilesWanted, tileWant, makeTileBook, chunkSink, tileG } from '../../src/macro/rockTiles.js';
import { steepMap } from '../../src/macro/steepMap.js';
import { NF, FCELL } from '../../src/macro/fine.js';
const a = process.argv, opt = (k, d) => (a.includes('--' + k) ? a[a.indexOf('--' + k) + 1] : d), num = (k, d) => +opt(k, d), root = new URL('../../', import.meta.url).pathname.replace(/^\/([A-Z]:)/, '$1');
const sc = JSON.parse(fs.readFileSync(a[2], 'utf8')), ss = num('ss', 1), view = { x0: num('x0', 0), y0: num('y0', 0), x1: num('x1', 1200), y1: num('y1', 800), zoom: num('zoom', 1) * ss }, focal = sc.s.cam?.focal ?? 35;
/* every triangle in the crop, the nearest one wins: place, normal and the triangle's own plane */
function geometry() {
 const T = setup(sc.s.world), { S, E, g, w } = T, [cx, cy, cz, tx, ty, tz] = sc.cam, cam = [cx, cy + S.top(cx, cz), cz], to = [tx, ty + S.top(tx, tz), tz], IDX = chunkIndex();
 setRockPhoto(new Uint8Array(fs.readFileSync('assets/textures/rock_cliff_height_512.bin')));
 const zm = view.zoom, W = Math.round((view.x1 - view.x0) * zm), H = Math.round((view.y1 - view.y0) * zm), f = 1200 * focal / 35 * zm, ox = (600 - view.x0) * zm, oy = (400 - view.y0) * zm;
 const unit = v => { const l = Math.hypot(...v); return v.map(q => q / l); }, cr = (p, q) => [p[1] * q[2] - p[2] * q[1], p[2] * q[0] - p[0] * q[2], p[0] * q[1] - p[1] * q[0]], F = unit(to.map((v, i) => v - cam[i])), R = unit(cr(F, [0, 1, 0])), U = cr(R, F);
 const Z = new Float32Array(W * H).fill(1e9), P3 = new Float64Array(W * H * 3), N3 = new Float32Array(W * H * 3), G3 = new Float32Array(W * H * 3);
 const infoC = new Map(), rockAt = (i, j) => { const k = i + ':' + j; if (!infoC.has(k)) infoC.set(k, tileInfo(E, i, j)); return infoC.get(k); }, hl = Math.hypot(F[0], F[2]);
 const want = tilesWanted(cam[0], cam[1], cam[2], F[0] / hl, F[2] / hl, (x, z) => S.M(x, z), rockAt, null), book = makeTileBook(), tiles = [];
 book.retarget(want); let t; while ((t = book.next())) { book.send(t); const r = buildTile(E, t.i, t.j, t.tier); book.add({ i: t.i, j: t.j, tier: t.tier, nt: r ? r.nt : 0 }); if (r && book.live.has(t.key)) tiles.push(r); }
 const L = new Set([...book.live.keys()].map(k => k.split(':').slice(0, 2).join(':'))), gC = new Map(), gOf = (i, j) => { const k = i + ':' + j; if (!gC.has(k)) gC.set(k, tileG(E, i, j)); return gC.get(k); };
 const draw = (pos, nor, idx, nv) => {
  const V = new Float64Array(nv * 3);
  for (let v = 0; v < nv; v++) { const X = pos[v * 3] - cam[0], Y = pos[v * 3 + 1] - cam[1], Q = pos[v * 3 + 2] - cam[2], d = X * F[0] + Y * F[1] + Q * F[2]; V[v * 3] = ox + f * (X * R[0] + Y * R[1] + Q * R[2]) / d; V[v * 3 + 1] = oy - f * (X * U[0] + Y * U[1] + Q * U[2]) / d; V[v * 3 + 2] = d; }
  for (let k = 0; k < idx.length; k += 3) {
   const A = idx[k], B = idx[k + 1], C = idx[k + 2], da = V[A * 3 + 2], db = V[B * 3 + 2], de = V[C * 3 + 2]; if (da < .3 || db < .3 || de < .3) continue;
   const ax = V[A * 3], ay = V[A * 3 + 1], bx = V[B * 3], by = V[B * 3 + 1], ex = V[C * 3], ey = V[C * 3 + 1], ar = (bx - ax) * (ey - ay) - (ex - ax) * (by - ay); if (ar >= 0) continue; /* the back of a face */
   const X0 = Math.max(0, Math.ceil(Math.min(ax, bx, ex) - .5)), X1 = Math.min(W - 1, Math.floor(Math.max(ax, bx, ex) - .5)), Y0 = Math.max(0, Math.ceil(Math.min(ay, by, ey) - .5)), Y1 = Math.min(H - 1, Math.floor(Math.max(ay, by, ey) - .5)); if (X1 < X0 || Y1 < Y0) continue;
   const p = q => [pos[q * 3], pos[q * 3 + 1], pos[q * 3 + 2]], pa = p(A), pb = p(B), pc = p(C), G = unit(cr(pb.map((v, i) => v - pa[i]), pc.map((v, i) => v - pa[i])));
   for (let y = Y0; y <= Y1; y++) for (let x = X0; x <= X1; x++) {
    const px = x + .5, py = y + .5, u = ((px - ax) * (ey - ay) - (ex - ax) * (py - ay)) / ar, q = ((bx - ax) * (py - ay) - (px - ax) * (by - ay)) / ar, s = 1 - u - q; if (u < -1e-6 || q < -1e-6 || s < -1e-6) continue;
    const z = 1 / (s / da + u / db + q / de), i = y * W + x; if (z >= Z[i]) continue; Z[i] = z;
    for (let c = 0; c < 3; c++) { P3[i * 3 + c] = z * (s * pa[c] / da + u * pb[c] / db + q * pc[c] / de); N3[i * 3 + c] = z * (s * nor[A * 3 + c] / da + u * nor[B * 3 + c] / db + q * nor[C * 3 + c] / de); G3[i * 3 + c] = G[c]; }
   }
  }
 };
 for (const r of tiles) draw(r.pos, r.nor, r.idx, r.nv);
 const sel = selectChunks(-w.wx, -w.wz, ...cam, 300, S.top(cam[0], cam[2]), tileWant(want), steepMap(g.hf, NF, FCELL, g.half)(-w.wx - ROOT / 2, -w.wz - ROOT / 2)), o = { pos: new Float32Array(NV * 3), nor: new Float32Array(NV * 3), col: new Float32Array(NV * 3), uv: new Float32Array(NV * 2) };
 for (const c of sel) {
  const X = c.x0 + c.size / 2 - cam[0], Q = c.z0 + c.size / 2 - cam[2], d = X * F[0] + Q * F[2]; if (d < -c.size || Math.abs(X * R[0] + Q * R[2]) > Math.max(0, d) * .9 + c.size * 1.5) continue;
  fillMacro(E, c, o, true); if (c.size <= 40) chunkSink(c, o.pos, Float32Array.from({ length: NV }, (_, v) => o.pos[v * 3 + 1]), -w.wx - ROOT / 2, -w.wz - ROOT / 2, NC, L, gOf);
  draw(o.pos, o.nor, IDX, NV);
 }
 return { W, H, Z, P3, N3, G3, cam, F, R, U, f, ox, oy };
}
const t0 = Date.now(), r = geometry(), { W, H, Z, P3, N3, G3, cam, F, R, U, f, ox, oy } = r;
const t1 = Date.now(), patch = opt('patch') ? JSON.parse(fs.readFileSync(opt('patch'), 'utf8')) : [], terms = (opt('term') ?? '').split(',').filter(Boolean).map(t => { const [n, lo, hi] = t.split(':'); return { n, lo: +(lo ?? 0), hi: +(hi ?? 1), img: new Float32Array(W * H * 3) }; }), tr = a.includes('--tr');
const w = await world(root, { scene: sc, photo: 'all', terms: terms.map(t => t.n), patch, view: { tanV: 400 / (1200 * focal / 35), h: 800 * view.zoom } }); w.camP.value.set(...cam);
let run = w.run;
if (tr) { const m = { color: { set() {} }, sheenColor: { r: 0, g: 0, b: 0 }, sheen: 0 }, tx = tsl.uniform(num('tx', .02)); w.ground(m, null, tsl.uniform(new THREE.Vector3(...cam)), tx, tsl.uniform(2 * 400 / (1200 * focal / 35) / (800 * view.zoom))); run = compile({ col: m.colorNode, nrm: m.bakeNormalView }); }
const t2 = Date.now(), list = []; for (let i = 0; i < W * H; i++) if (Z[i] < 1e8) list.push(i);
const B = 512, img = new Float32Array(W * H * 3), side = new Float32Array(W * H * 3), sd = a.includes('--side') ? (() => { const v = R.map((q, i) => -q * .75 - F[i] * .35 + (i === 1 ? .55 : 0)), l = Math.hypot(...v); return v.map(q => q / l); })() : null;
for (let s = 0; s < list.length; s += B) {
 const P = [0, 1, 2].map(() => new Float64Array(3 * B)), Q = [0, 1, 2].map(() => new Float64Array(3 * B));
 for (let i = 0; i < B; i++) {
  const q = list[Math.min(list.length - 1, s + i)], x = q % W, y = (q / W) | 0, G = [0, 1, 2].map(k => G3[q * 3 + k]), p = [0, 1, 2].map(k => P3[q * 3 + k]), l = Math.hypot(N3[q * 3], N3[q * 3 + 1], N3[q * 3 + 2]), dn = (p[0] - cam[0]) * G[0] + (p[1] - cam[1]) * G[1] + (p[2] - cam[2]) * G[2];
  for (let e = 0; e < 3; e++) {
   const u = (x + (e === 1) + .5 - ox) / f, v = (oy - (y + (e === 2) + .5)) / f, D = [0, 1, 2].map(k => F[k] + R[k] * u + U[k] * v), dd = D[0] * G[0] + D[1] * G[1] + D[2] * G[2], h = e ? Math.min(Z[q] * 1.2, Math.max(Z[q] * .8, dn / (dd || 1e-9))) : 0;
   for (let k = 0; k < 3; k++) { P[k][i + e * B] = e ? cam[k] + D[k] * h : p[k]; Q[k][i + e * B] = N3[q * 3 + k] / l; }
  }
 }
 const o = run({ p: P, nw: Q }, B);
 for (let i = 0; i < Math.min(B, list.length - s); i++) {
  const q = list[s + i]; for (const t of terms) { const v = o[t.n]; for (let k = 0; k < 3; k++) t.img[q * 3 + k] = (v[k] ?? v[0])[i]; }
  const n = [0, 1, 2].map(k => o.nrm[k][i]), sky = .26 * (.5 + .5 * n[1]) + .05 * Math.max(0, -(n[0] * F[0] + n[2] * F[2])), sun = sd ? .5 * Math.max(0, n[0] * sd[0] + n[1] * sd[1] + n[2] * sd[2]) : 0;
  for (let k = 0; k < 3; k++) { const c = (o.col[k] ?? o.col[0])[i], l = sky * [.93, 1, 1.1][k]; img[q * 3 + k] = c * l; side[q * 3 + k] = c * (l + sun * [1.06, 1, .9][k]); }
 }
}
const oW = Math.floor(W / ss), oH = Math.floor(H / ss);
const write = (file, img, ev, lo, hi) => {
 const rgb = new Uint8Array(oW * oH * 3);
 for (let y = 0; y < oH; y++) for (let x = 0; x < oW; x++) {
  const c = [0, 0, 0]; for (let j = 0; j < ss; j++) for (let i = 0; i < ss; i++) { const q = (y * ss + j) * W + x * ss + i; for (let k = 0; k < 3; k++) c[k] += (Z[q] > 1e8 ? .3 : img[q * 3 + k]) / ss / ss; }
  rgb.set(lo === undefined ? agx(c, ev).map(v => 255 * v ** (1 / 2.2)) : c.map(v => 255 * Math.min(1, Math.max(0, (v - lo) / (hi - lo)))), (y * oW + x) * 3);
 }
 png(file, oW, oH, rgb);
};
write(a[3], img, num('ev', 2.6)); if (sd) write(a[3].replace(/png$/, 'side.png'), side, num('evs', 1.3)); for (const t of terms) write(a[3].replace(/png$/, t.n + '.png'), t.img, 1, t.lo, t.hi);
console.log(a[3], oW + 'x' + oH, 'nodes', w.nodes, `geometry ${t1 - t0 | 0} ms, shader ${t2 - t1 | 0} ms, pixels ${Date.now() - t2} ms`);
