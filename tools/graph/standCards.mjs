/* The far stands (src/macro/farStandsCore.js) on the processor, for the pictures and checks of the 10 km map (aerialGround.mjs splat): the tiles, the plan and the place of every card are the app's own code (cardNodes over tslcpu.mjs); the picture on a card
   is a stand-in for the app's atlas, which is composed from the baked impostors on the graphics card: here each tree is a cone of ragged tiers in the measured widths of its shape (crowns.json) with a little snow. With w.real the atlas is the app's own: groupTrees over the real pines, baked on the processor (pineBake.mjs, realFrame), and drawPine draws the single conifers from the same bakes. No GPU, no browser. */
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import v8 from 'node:v8';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import { tsl, input, compile } from './tslcpu.mjs';
import { mul } from '../../src/lib/util.js';
import { ELEV } from '../../src/macro/farStandsCore.js';

/* the frames of the 8 x 8 hemisphere (forest.js hemiDir) that a group's trees are taken from at each elevation of the atlas (farStands.js compose `near`): [i, j, direction] */
export const HG = 8;
export const elevFrames = () => ELEV.map(e => { const l = [...Array(HG * HG)].map((_, k) => { const i = k % HG, j = (k / HG) | 0, a = (i / (HG - 1)) * 2 - 1, b = (j / (HG - 1)) * 2 - 1, x = (a + b) / 2, z = (a - b) / 2, d = [x, 1 - Math.abs(x) - Math.abs(z), z], n = Math.hypot(...d); return [i, j, d.map(v => v / n)]; }), off = f => Math.abs(Math.asin(f[2][1]) - e * Math.PI / 180); l.sort((a, b) => off(a) - off(b)); return l.filter((f, _, q) => off(f) < off(q[0]) + 0.06); });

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
const halves = l => { while (l.at(-1).W > 4 && l.at(-1).H > 4) { const p = l.at(-1), w = p.W >> 1, h = p.H >> 1, d = new Float32Array(w * h * 4); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) for (let k = 0; k < 4; k++) d[(y * w + x) * 4 + k] = (p.px[(2 * y * p.W + 2 * x) * 4 + k] + p.px[(2 * y * p.W + 2 * x + 1) * 4 + k] + p.px[((2 * y + 1) * p.W + 2 * x) * 4 + k] + p.px[((2 * y + 1) * p.W + 2 * x + 1) * 4 + k]) / 4; l.push({ W: w, H: h, px: d }); } return l; };

/* ---- the real thing: the pines the app bakes (pineBake.mjs, a few seconds, kept in the temp folder under its sources' hash) */
const PINE = ['Pine Medium', '0.45'];
/* the share of the bakes' cover that is left in a Live picture: fitted on the far slopes of two photographs of the first version (bare trees on the cards). The needles of this bake close better than the app's do on the screen */
/* what a card is darker on the graphics card than here, against single trees equal here: dense stands in the photographs of the first closed groups (0.040 on the screen against 0.066; 1.5 before the tone curve) */
const CARD = 1 / 1.5;
const THIN = +(process.env.THIN ?? 0.4);
let baked = null;
export function pines() {
 if (baked) return baked;
 const here = p => fileURLToPath(new URL(p, import.meta.url)), h = crypto.createHash('sha1');
 for (const f of ['./pineBake.mjs', './needleReal.mjs', '../../src/macro/pineSnow.js', '../../src/gen/trees.js', '../../src/graph/sinks/groupGeo.js']) h.update(fs.readFileSync(here(f)));
 const f = path.join(os.tmpdir(), 'fs-pinebake-' + h.digest('hex').slice(0, 12) + PINE.join('-').replace(/\W/g, '') + '.bin');
 if (!fs.existsSync(f)) execFileSync(process.execPath, [here('./pineBake.mjs'), f, ...PINE], { stdio: ['ignore', 'ignore', 'inherit'] });
 baked = v8.deserialize(fs.readFileSync(f)).map(b => {
  const fr = {}, m = [0, 0, 0, 0];
  for (const [k, [c, n]] of Object.entries(b.frames)) { const up = q => { const o = new Float32Array(q.length), r = b.cw * 4; for (let y = 0; y < b.ch; y++) o.set(q.subarray(y * r, y * r + r), (b.ch - 1 - y) * r); return halves([{ W: b.cw, H: b.ch, px: o }]); }; fr[k] = [up(c), up(n)]; for (let i = 0; i < c.length; i++) m[i % 4] += c[i]; }
  return { kd: 0, mean: m.slice(0, 3).map(v => v / m[3]), fr, U: { hc: { value: b.h }, Rw: { value: b.hw }, R: { value: b.hh }, yc: { value: b.yc } } };
 });
 return baked;
}
/* forest.js pick: the first pine for shape 0 and what falls back to it, the sixth lightest for shape 1 */
export const pineOf = s => pines()[s === 1 || s === 18 ? 1 : 0];
/* one frame of the app's atlas: farStands.js compose and treeMat. n: the normals instead. old: as the first version had it (the bare trees, their alpha x 1.5) */
export function realFrame(F, v, e, n = 0, old = false) {
 const W = F.FRAME.w * PPM, H = F.FRAME.h * PPM, px = new Float32Array(W * H * 4), o = [0, 0, 0, 0];
 for (const t of F.groupTrees(v, e, { bake: pineOf, near: elevFrames()[e], HG })) {
  const B = t.bake;
  for (let q = 0; q < t.idx.length; q += 3) {
   const I = [t.idx[q], t.idx[q + 1], t.idx[q + 2]], m = t.mass[I[0]]; if (old && m) continue;
   const X = I.map(i => t.pos[i * 2] * PPM), Y = I.map(i => t.pos[i * 2 + 1] * PPM), den = (Y[1] - Y[2]) * (X[0] - X[2]) + (X[2] - X[1]) * (Y[0] - Y[2]); if (Math.abs(den) < 1e-9) continue;
   const [i, j] = m ? [0, 0] : [Math.min(...I.map(k => t.uv[k * 2])), Math.min(...I.map(k => t.uv[k * 2 + 1]))].map(a => Math.round(a * HG)), L = m ? null : B.fr[i + ',' + j][n], lod = m ? 0 : Math.max(0, Math.log2((L[0].H / (2 * B.U.R.value)) * (B.U.hc.value) / (Math.max(...Y) - Math.min(...Y)) * (2 * B.U.R.value) / B.U.hc.value)), l0 = Math.min(Math.floor(lod), 3), lt = Math.min(1, lod - l0);
   for (let y = Math.max(0, Math.floor(Math.min(...Y))); y <= Math.min(H - 1, Math.max(...Y)); y++) for (let x = Math.max(0, Math.floor(Math.min(...X))); x <= Math.min(W - 1, Math.max(...X)); x++) {
    const a = ((Y[1] - Y[2]) * (x + 0.5 - X[2]) + (X[2] - X[1]) * (y + 0.5 - Y[2])) / den, b = ((Y[2] - Y[0]) * (x + 0.5 - X[2]) + (X[0] - X[2]) * (y + 0.5 - Y[2])) / den, c = 1 - a - b; if (a < 0 || b < 0 || c < 0) continue;
    const at = (A, k, s) => a * A[I[0] * s + k] + b * A[I[1] * s + k] + c * A[I[2] * s + k], k = (y * W + x) * 4; let tint = at(t.tint, 0, 1), al = 1;
    if (m) for (let q = 0; q < 3; q++) o[q] = n ? at(t.nrm, q, 3) : B.mean[q] * F.MASS_HUE[q];
    else { o.fill(0); const u = at(t.uv, 0, 2) * HG - i, w = j + 1 - at(t.uv, 1, 2) * HG; read(L[l0], u, w, o, 1 - lt); if (lt) read(L[l0 + 1], u, w, o, lt); al = o[3]; if (al < 1e-3) continue; for (let q = 0; q < 3; q++) o[q] /= al; al = Math.min(1, al * 1.5) * THIN; if (old) tint = 0.8 + 0.3 * w; }
    for (let q = 0; q < 3; q++) px[k + q] = px[k + q] * (1 - al) + o[q] * (n ? 1 : tint) * al;
    px[k + 3] = px[k + 3] * (1 - al) + al;
   }
  }
 }
 return halves([{ W, H, px }]);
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
 const n = list.reduce((a, [, m]) => a + m, 0), data = new Float32Array(n * 4), out = { n, data, pos: new Float32Array(n * 9), show: new Float32Array(n), f: new Float32Array(n), v: new Uint8Array(n), tone: new Float32Array(n), box: new Float32Array(n * 4) /* the atlas' u at the left and right edge, its height at the lower and upper */, dist: new Float32Array(n) };
 let at = 0; for (const [t, m] of list) (data.set(t.data.subarray(0, m * 4), at * 4), (at += m));
 for (let s = 0; s < n; s += B) for (const [k, q] of [[0, 0], [1, 0], [0, 1]].entries()) {
  const I = [0, 1, 2, 3].map(() => new Float64Array(3 * B)), C = c.o.map(v => new Float64Array(3 * B).fill(v)), Q = q.map(v => new Float64Array(3 * B).fill(v));
  for (let i = 0; i < 3 * B; i++) for (let a = 0; a < 4; a++) I[a][i] = data[Math.min(n - 1, s + (i % B)) * 4 + a];
  const r = run({ i: I, c: C, q: Q }, B);
  for (let i = 0; i < Math.min(B, n - s); i++) { for (let a = 0; a < 3; a++) out.pos[(s + i) * 9 + k * 3 + a] = r.pos[a][i]; if (k < 2) out.box[(s + i) * 4 + k] = r.u[0][i]; if (k !== 1) out.box[(s + i) * 4 + 2 + (k >> 1)] = r.t[0][i]; if (k) continue; for (const a of ['show', 'f', 'v', 'tone', 'dist']) out[a][s + i] = r[a][0][i]; }
 }
 return out;
}
/* draws them far to near into b (aerialGround.mjs splat) */
export function drawCards(w, F, c, b, lit) {
 const old = w.real === 'old', atlas = (w.atlas ??= F.ELEV.map((e, i) => F.GROUPS.map((g, v) => (w.real ? realFrame(F, v, i, 0, old) : frame(F, g, e, s => w.crowns[s].w))))), sharp = w.real && !old ? F.SD.edge : 1, L = cards(w, F, c, F.planStands(tilesOf(w, F), { x: c.o[0], y: c.o[1], z: c.o[2] }, planesOf(c))), ord = [...Array(L.n).keys()].filter(i => L.show[i] > 0).sort((p, q) => L.dist[q] - L.dist[p]), o = [0, 0, 0, 0];
 let nt = 0, area = 0;
 for (const i of ord) {
  const P = [0, 1, 2].map(k => c.proj([L.pos[i * 9 + k * 3], L.pos[i * 9 + k * 3 + 1], L.pos[i * 9 + k * 3 + 2]])), [p, q, r] = P; if (p[2] < 50) continue;
  /* the quad on the screen (its perspective is nil at this distance): the inverse of (u, v) -> pixel */
  const ax = q[0] - p[0], ay = q[1] - p[1], bx = r[0] - p[0], by = r[1] - p[1], det = ax * by - ay * bx, xs = [p[0], q[0], r[0], q[0] + bx], ys = [p[1], q[1], r[1], q[1] + by], X0 = Math.max(b.x0, Math.floor(Math.min(...xs))), X1 = Math.min(b.x0 + b.cw - 1, Math.ceil(Math.max(...xs))), Y0 = Math.max(b.y0, Math.floor(Math.min(...ys))), Y1 = Math.min(b.y0 + b.ch - 1, Math.ceil(Math.max(...ys)));
  if (X0 > X1 || Y0 > Y1 || Math.abs(det) < 1e-6) continue;
  nt++;
  area += Math.abs(det);
  const f0 = Math.min(1, Math.floor(L.f[i])), ft = L.f[i] - f0, A = [atlas[f0][L.v[i]], atlas[f0 + 1][L.v[i]]], lod = Math.min(A[0].length - 1, Math.max(0, Math.log2(Math.abs(L.box[i * 4 + 1] - L.box[i * 4]) * F.FRAME.w * PPM / Math.hypot(ax, ay)) - (w.real && !old ? 0.5 : 0))), l0 = Math.floor(lod), l1 = Math.min(A[0].length - 1, l0 + 1), lt = lod - l0, far = w.real && !old ? F.farTone(L.dist[i]).map(q => q * CARD) : [1, 1, 1], tone = F.SD.lift * (1 + F.SD.swing * (2 * L.tone[i] - 1));
  for (let y = Y0; y <= Y1; y++) for (let x = X0; x <= X1; x++) {
   const k = (y - b.y0) * b.cw + x - b.x0; if (b.dep[k] < p[2] * 0.995) continue;
   const dx = x + 0.5 - p[0], dy = y + 0.5 - p[1]; let u = (dx * by - dy * bx) / det, v = (ax * dy - ay * dx) / det; if (u < 0 || v < 0 || u > 1 || v > 1) continue; u = L.box[i * 4] + u * (L.box[i * 4 + 1] - L.box[i * 4]); v = L.box[i * 4 + 2] + v * (L.box[i * 4 + 3] - L.box[i * 4 + 2]);
   o[0] = o[1] = o[2] = o[3] = 0;
   for (const [a, g] of [[A[0], 1 - ft], [A[1], ft]]) if (g > 0.01) { read(a[l0], u, v, o, g * (1 - lt)); if (lt) read(a[l1], u, v, o, g * lt); }
   if (sharp !== 1 && o[3] > 1e-3) { const a = Math.min(1, Math.max(0, (o[3] - 0.5) * sharp + 0.5)) / o[3]; for (let q = 0; q < 4; q++) o[q] *= a; } /* farStands.js opacityNode */
   const s = L.show[i]; for (let q = 0; q < 3; q++) b.img[k * 3 + q] = b.img[k * 3 + q] * (1 - o[3] * s) + o[q] * s * tone * far[q] * lit;
   if (b.sky && b.dep[k] > 1e8) { b.sky[k * 2] = 1 - (1 - b.sky[k * 2]) * (1 - o[3] * s); b.sky[k * 2 + 1] = p[2]; } /* against the sky: how much, how far (the air in front of it) */
   if (b.own) b.own[k] = 1 - (1 - b.own[k]) * (1 - o[3] * s);
  }
 }
 b.cards = L.n;
 b.area = area / c.W / c.H; /* the quads' area in screens */
 return nt;
}
/* a single conifer as forest.js impMatFor draws it (kd 0), from the real bake: foot and top of its trunk on the screen (a, p), h m high, the view's elevation el, fade 0..1 */
export function drawPine(w, b, s, a, p, h, yaw, el, dist, fade, lit) {
 const B = pineOf(s), k = h / B.U.hc.value, near = elevFrames(), e = Math.asin(Math.min(1, el)) * 180 / Math.PI, row = near[e < 12 ? 0 : e < 40 ? 1 : 2], [i, j] = row[Math.floor(yaw * row.length) % row.length], L = B.fr[i + ',' + j][0], ce = Math.max(0.2, Math.sqrt(1 - el * el)), px = (a[1] - p[1]) / h / ce, X = B.U.Rw.value * k * px, Y = B.U.R.value * k * px, cx = a[0], cy = a[1] - B.U.yc.value * k * px * ce;
 const lod = Math.min(3, Math.max(0, Math.log2(L[0].H / (2 * Y)) - 0.5)), l0 = Math.min(L.length - 2, Math.floor(lod)), lt = lod - l0, t = Math.min(1, Math.max(0, (dist - 100) / 300)), lift = 1.15 + 0.35 * t * t * (3 - 2 * t), o = [0, 0, 0, 0];
 for (let y = Math.max(b.y0, Math.floor(cy - Y)); y <= Math.min(b.y0 + b.ch - 1, cy + Y); y++) for (let x = Math.max(b.x0, Math.floor(cx - X)); x <= Math.min(b.x0 + b.cw - 1, cx + X); x++) {
  const u = (x + 0.5 - cx) / X / 2 + 0.5, v = 0.5 - (y + 0.5 - cy) / Y / 2; if (u < 0 || v < 0 || u > 1 || v > 1) continue;
  const n = (y - b.y0) * b.cw + x - b.x0; if (b.dep[n] < a[2] * 0.98) continue;
  o.fill(0); read(L[l0], u, v, o, 1 - lt); if (lt) read(L[l0 + 1], u, v, o, lt); if (o[3] < 1e-3) continue;
  const c = Math.min(1, o[3] * lift) * Math.min(1, THIN * 1.7) * fade; for (let q = 0; q < 3; q++) b.img[n * 3 + q] = b.img[n * 3 + q] * (1 - c) + (o[q] / o[3]) * lit * c;
  if (b.sky && b.dep[n] > 1e8) { b.sky[n * 2] = 1 - (1 - b.sky[n * 2]) * (1 - c); b.sky[n * 2 + 1] = a[2]; }
 }
}
/* level ground under one even wood (cover, one for all or one a texel, and conifer share as bytes), for the checks of the pattern itself: a world drawCards and splat take, its ground at height 0 */
export const flatWorld = (w, F, cov, con) => { const map = new Uint8Array(w.map.length); for (let i = 0; i < map.length; i += 4) (map[i] = 255), (map[i + 1] = cov[i >> 2] ?? cov), (map[i + 2] = con); return { ...w, tiles: undefined, map, edge: null, W: { ...w.W, fill: true }, S: { M: () => 0, top: () => 0, alt: () => 0, rock: () => 0, slope: () => 0, water: () => 999 } }; };
