/* The far stands (src/macro/farStandsCore.js) on the processor, for the pictures and checks of the 10 km map (aerialGround.mjs splat): the tiles, the plan and the place of every card are the app's own code (cardNodes over tslcpu.mjs); the picture on a card
   is a stand-in for the app's atlas, which is composed from the baked impostors on the graphics card: here each tree is a cone of ragged tiers in the measured widths of its shape (crowns.json) with a little snow. No GPU, no browser. */
import * as THREE from 'three';
import { tsl, input, compile } from './tslcpu.mjs';
import { mul } from '../../src/lib/util.js';

/* the atlas: per elevation and group a frame of fw x fh texels, premultiplied r g b a, with its halved levels */
const PPM = 5;
function frame(F, group, elev, widths) {
 const W = F.FRAME.w * PPM, H = F.FRAME.h * PPM, kind = new Uint8Array(W * H), px = new Float32Array(W * H * 4), e = elev * Math.PI / 180, ce = Math.cos(e), se = Math.sin(e);
 group.forEach((t, n) => {
  const w = widths(t.s), broad = t.s >= 3 && t.s < 15, r = mul(977 * n + t.s), cx = (t.x / F.FRAME.w + 0.5) * W, back = 0.78 + 0.22 * (t.z / F.SD.deep + 1) / 2, base = broad ? [0.14, 0.13, 0.12] : [0.040, 0.050, 0.046], tone = 0.85 + 0.3 * r(), y0 = (F.FRAME.y + t.dy * ce - t.z * se) * PPM;
  const nT = 9 + (r() * 5 | 0), ph = r();
  /* a disc per half texel of height, bottom to top: a higher one covers a lower one, as it does from above */
  for (let q = 0; q < 2 * t.h * PPM; q++) {
   const v = (q + 0.5) / (2 * t.h * PPM), a = v * 10 - 0.5, i = Math.max(0, Math.min(9, Math.floor(a))), g = Math.min(1, Math.max(0, a - i)), tier = (v * nT + ph) % 1, rad = (w[i] * (1 - g) + (w[i + 1] ?? 0) * g) * (broad ? 1 : 0.72 + 0.5 * (1 - tier)) * t.h * PPM, y = y0 + v * t.h * ce * PPM, ry = Math.max(0.5, rad * se);
   for (let x = Math.floor(cx - rad); x <= cx + rad; x++) {
    const u = (x + 0.5 - cx) / Math.max(rad, 0.5); if (Math.abs(u) > 1 || x < 0 || x >= W) continue;
    const h = Math.sqrt(1 - u * u) * ry, jag = ((Math.imul(x * 7 + n * 131, 2654435761) >>> 0) / 4294967296 - 0.5) * 1.6 * (broad ? 0 : 1);
    for (let yy = Math.floor(y - h + jag); yy <= y + h + jag; yy++) {
     if (yy < 0 || yy >= H) continue;
     if (((Math.imul(x * 3 + yy * 977 + n * 13, 2246822519) >>> 0) / 4294967296) > (broad ? 0.45 : 0.9)) continue; /* the light a crown lets through (aerialGround.mjs splat) */
     const o = (yy * W + x) * 4, snow = !broad && tier < 0.3 && ((Math.imul((x >> 1) + (yy >> 1) * 613 + n * 7, 3266489917) >>> 0) / 4294967296) < 0.22, shade = back * tone * (0.7 + 0.45 * v) * (1 - 0.22 * u);
     for (let k = 0; k < 3; k++) px[o + k] = snow ? 0.42 * back : base[k] * shade;
     px[o + 3] = 1;
     kind[yy * W + x] = broad ? 2 : 1;
    }
   }
  }
 });
 /* the frame's mean is the drawn colour of its trees, as the single trees have it (aerialGround.mjs) */
 let is = 0, want = 0;
 for (let i = 0; i < W * H; i++) if (kind[i]) (is += px[i * 4] + px[i * 4 + 1] + px[i * 4 + 2]), (want += kind[i] > 1 ? 0.39 : 0.17);
 for (let i = 0; i < W * H * 4; i++) if (i % 4 < 3) px[i] *= want / is;
 const lv = [{ W, H, px }];
 while (lv.at(-1).W > 4 && lv.at(-1).H > 4) { const p = lv.at(-1), w = p.W >> 1, h = p.H >> 1, d = new Float32Array(w * h * 4); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) for (let k = 0; k < 4; k++) d[(y * w + x) * 4 + k] = (p.px[(2 * y * p.W + 2 * x) * 4 + k] + p.px[(2 * y * p.W + 2 * x + 1) * 4 + k] + p.px[((2 * y + 1) * p.W + 2 * x) * 4 + k] + p.px[((2 * y + 1) * p.W + 2 * x + 1) * 4 + k]) / 4; lv.push({ W: w, H: h, px: d }); }
 return lv;
}
/* bilinear in one level; u, v from the lower left */
const read = (l, u, v, o, k0) => { const x = Math.min(l.W - 1.001, Math.max(0, u * l.W - 0.5)), y = Math.min(l.H - 1.001, Math.max(0, v * l.H - 0.5)), i = x | 0, j = y | 0, a = x - i, b = y - j, q = (j * l.W + i) * 4, d = l.W * 4; for (let k = 0; k < 4; k++) o[k] += k0 * ((l.px[q + k] * (1 - a) + l.px[q + 4 + k] * a) * (1 - b) + (l.px[q + d + k] * (1 - a) + l.px[q + d + 4 + k] * a) * b); };

/* the tiles of a world (kept in w.tiles) */
export const tilesOf = (w, F) => (w.tiles ??= F.tileOrder(0, 0, w.wx, w.wz).map(([ix, iz]) => F.buildTile(w.W, w.S, w.edge, F.coverSlice(w.map, ix, iz), ix, iz)));
/* the view's planes, as THREE.Frustum gives them */
export function planesOf(c) {
 const cam = new THREE.PerspectiveCamera(2 * Math.atan(c.tanV) * 180 / Math.PI, c.W / c.H, 0.1, 20000), [x, y, z] = c.o, d = c.ray(c.W / 2, c.H / 2);
 cam.position.set(x, y, z); cam.lookAt(x + d[0], y + d[1], z + d[2]); cam.updateMatrixWorld();
 return new THREE.Frustum().setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse)).planes.map(p => [p.normal.x, p.normal.y, p.normal.z, p.constant]);
}
/* the cards of a view through the app's own vertex nodes: per card the four corners and what the pixels need */
const B = 512, prog = new Map();
export function cards(w, F, c, list) {
 let run = prog.get(F);
 if (!run) { const inst = input('i', 4), N = F.cardNodes(tsl, inst, input('c', 3), input('q', 2)); prog.set(F, run = compile({ pos: N.pos, show: N.show, f: N.f, v: N.v, tone: N.tone, u: N.u, t: N.t, dist: N.dist })); }
 const n = list.reduce((a, [, m]) => a + m, 0), data = new Float32Array(n * 4), out = { n, data, pos: new Float32Array(n * 9), show: new Float32Array(n), f: new Float32Array(n), v: new Uint8Array(n), tone: new Float32Array(n), mir: new Uint8Array(n), lo: new Float32Array(n), dist: new Float32Array(n) };
 let at = 0; for (const [t, m] of list) (data.set(t.data.subarray(0, m * 4), at * 4), (at += m));
 for (let s = 0; s < n; s += B) for (const [k, q] of [[0, 0], [1, 0], [0, 1]].entries()) {
  const I = [0, 1, 2, 3].map(() => new Float64Array(3 * B)), C = c.o.map(v => new Float64Array(3 * B).fill(v)), Q = q.map(v => new Float64Array(3 * B).fill(v));
  for (let i = 0; i < 3 * B; i++) for (let a = 0; a < 4; a++) I[a][i] = data[Math.min(n - 1, s + (i % B)) * 4 + a];
  const r = run({ i: I, c: C, q: Q }, B);
  for (let i = 0; i < Math.min(B, n - s); i++) { for (let a = 0; a < 3; a++) out.pos[(s + i) * 9 + k * 3 + a] = r.pos[a][i]; if (k) continue; for (const a of ['show', 'f', 'v', 'tone', 'dist']) out[a][s + i] = r[a][0][i]; out.mir[s + i] = r.u[0][i] > 0.5 ? 1 : 0; out.lo[s + i] = r.t[0][i]; }
 }
 return out;
}
/* draws them far to near into b (aerialGround.mjs splat) */
export function drawCards(w, F, c, b, lit) {
 const atlas = (w.atlas ??= F.ELEV.map(e => F.GROUPS.map(g => frame(F, g, e, s => w.crowns[s].w)))), L = cards(w, F, c, F.planStands(tilesOf(w, F), { x: c.o[0], y: c.o[1], z: c.o[2] }, planesOf(c))), ord = [...Array(L.n).keys()].filter(i => L.show[i] > 0).sort((p, q) => L.dist[q] - L.dist[p]), o = [0, 0, 0, 0];
 let nt = 0, area = 0;
 for (const i of ord) {
  const P = [0, 1, 2].map(k => c.proj([L.pos[i * 9 + k * 3], L.pos[i * 9 + k * 3 + 1], L.pos[i * 9 + k * 3 + 2]])), [p, q, r] = P; if (p[2] < 50) continue;
  /* the quad on the screen (its perspective is nil at this distance): the inverse of (u, v) -> pixel */
  const ax = q[0] - p[0], ay = q[1] - p[1], bx = r[0] - p[0], by = r[1] - p[1], det = ax * by - ay * bx, xs = [p[0], q[0], r[0], q[0] + bx], ys = [p[1], q[1], r[1], q[1] + by], X0 = Math.max(b.x0, Math.floor(Math.min(...xs))), X1 = Math.min(b.x0 + b.cw - 1, Math.ceil(Math.max(...xs))), Y0 = Math.max(b.y0, Math.floor(Math.min(...ys))), Y1 = Math.min(b.y0 + b.ch - 1, Math.ceil(Math.max(...ys)));
  if (X0 > X1 || Y0 > Y1 || Math.abs(det) < 1e-6) continue;
  nt++;
  area += Math.abs(det);
  const f0 = Math.min(1, Math.floor(L.f[i])), ft = L.f[i] - f0, A = [atlas[f0][L.v[i]], atlas[f0 + 1][L.v[i]]], lod = Math.min(A[0].length - 1, Math.max(0, Math.log2(F.FRAME.w * PPM / Math.hypot(ax, ay)))), l0 = Math.floor(lod), l1 = Math.min(A[0].length - 1, l0 + 1), lt = lod - l0, tone = F.SD.lift * (1 + F.SD.swing * (2 * L.tone[i] - 1));
  for (let y = Y0; y <= Y1; y++) for (let x = X0; x <= X1; x++) {
   const k = (y - b.y0) * b.cw + x - b.x0; if (b.dep[k] < p[2] * 0.995) continue;
   const dx = x + 0.5 - p[0], dy = y + 0.5 - p[1]; let u = (dx * by - dy * bx) / det, v = (ax * dy - ay * dx) / det; if (u < 0 || v < 0 || u > 1 || v > 1) continue; if (L.mir[i]) u = 1 - u; v = L.lo[i] + v * (1 - L.lo[i]);
   o[0] = o[1] = o[2] = o[3] = 0;
   for (const [a, g] of [[A[0], 1 - ft], [A[1], ft]]) if (g > 0.01) { read(a[l0], u, v, o, g * (1 - lt)); if (lt) read(a[l1], u, v, o, g * lt); }
   const s = L.show[i]; for (let q = 0; q < 3; q++) b.img[k * 3 + q] = b.img[k * 3 + q] * (1 - o[3] * s) + o[q] * s * tone * lit;
   if (b.sky && b.dep[k] > 1e8) { b.sky[k * 2] = 1 - (1 - b.sky[k * 2]) * (1 - o[3] * s); b.sky[k * 2 + 1] = p[2]; } /* against the sky: how much, how far (the air in front of it) */
   if (b.own) b.own[k] = 1 - (1 - b.own[k]) * (1 - o[3] * s);
  }
 }
 b.cards = L.n;
 b.area = area / c.W / c.H; /* the quads' area in screens */
 return nt;
}
/* level ground under one even wood (cover, one for all or one a texel, and conifer share as bytes), for the checks of the pattern itself: a world drawCards and splat take, its ground at height 0 */
export const flatWorld = (w, F, cov, con) => { const map = new Uint8Array(w.map.length); for (let i = 0; i < map.length; i += 4) (map[i] = 255), (map[i + 1] = cov[i >> 2] ?? cov), (map[i + 2] = con); return { ...w, tiles: undefined, map, edge: null, W: { ...w.W, fill: true }, S: { M: () => 0, top: () => 0, alt: () => 0, rock: () => 0, slope: () => 0, water: () => 999 } }; };
