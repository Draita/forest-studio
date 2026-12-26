/* node tools/graph/macro-photo-look.mjs <scene.json> <out.png> [--x0 --y0 --x1 --y1 (crop of the 1200 x 800 picture)] [--zoom 1] [--fine] [--pick x,y ...] : the 10 km ground as Live draws it (selectChunks' own quadtree and
   fillMacro's meshes, the camera of a scene file), rasterised on the processor: no graphics card, no browser. White snow, dark rock (slope), sun and sky light by the vertex normals. --fine: every chunk one 5 m mesh instead, so a
   fault of the coarse mesh and one of the height itself can be told apart. --pick prints the world place, the height and the chunk size behind a pixel. */
import './_docstub.mjs';
import fs from 'node:fs';
import zlib from 'node:zlib';
import { macroGrid } from '../../src/macro/height.js';
import { sampler, pickWindow } from '../../src/macro/sample.js';
import { selectChunks, NC, NV, ROOT } from '../../src/macro/chunkgrid.js';
import { fillMacro } from '../../src/macro/chunkFill.js';
import { steepMap } from '../../src/macro/steepMap.js';
import { NF, FCELL } from '../../src/macro/fine.js';
export function setup(world) {
 const g = macroGrid({ seed: 1, size: 10000, mtnH: 1500, mtnScale: 1, erosion: 0.6, ...world }), w = pickWindow(g), S = sampler(g, w), lyr = { treeline: world.treeline ?? 1000, snowline: world.snowline ?? 1150, cover: .6, L0: w.L0, expo: () => 1, scree: S.scree };
 return { g, w, S, E: { S, grid: g, world: w, lyr } };
}
export function png(file, w, h, rgb) {
 const crc = b => { let c = ~0; for (const x of b) { c ^= x; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; } return ~c >>> 0; }, ch = (t, d) => { const b = Buffer.concat([Buffer.from(t), d]), l = Buffer.alloc(4), c = Buffer.alloc(4); l.writeUInt32BE(d.length); c.writeUInt32BE(crc(b)); return Buffer.concat([l, b, c]); };
 const raw = Buffer.alloc((w * 3 + 1) * h); for (let y = 0; y < h; y++) Buffer.from(rgb.buffer, y * w * 3, w * 3).copy(raw, y * (w * 3 + 1) + 1);
 const ih = Buffer.alloc(13); ih.writeUInt32BE(w, 0); ih.writeUInt32BE(h, 4); ih[8] = 8; ih[9] = 2;
 fs.writeFileSync(file, Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), ch('IHDR', ih), ch('IDAT', zlib.deflateSync(raw)), ch('IEND', Buffer.alloc(0))]));
}
/* cam: [x, y, z, target x, y, z]; view: { x0, y0, x1, y1, zoom } of the 1200 x 800 picture, 35 mm */
export function raster({ S, E, g, w }, cam, view, { fine = false, shade = null } = {}) {
 const { x0, y0, x1, y1, zoom } = view, W = Math.round((x1 - x0) * zoom), H = Math.round((y1 - y0) * zoom), f = 1200 * 35 / 36 * zoom, ox = (600 - x0) * zoom, oy = (400 - y0) * zoom;
 const nz = v => { const l = Math.hypot(...v); return v.map(q => q / l); }, cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], F = nz([cam[3] - cam[0], cam[4] - cam[1], cam[5] - cam[2]]), R = nz(cross(F, [0, 1, 0])), U = cross(R, F);
 const sf = steepMap(g.hf, NF, FCELL, g.half)(-w.wx - ROOT / 2, -w.wz - ROOT / 2), Z = new Float32Array(W * H).fill(1e9), P3 = new Float32Array(W * H * 3), N3 = new Float32Array(W * H * 3), SZ = new Uint16Array(W * H);
 const sel = selectChunks(-w.wx, -w.wz, cam[0], cam[1], cam[2], 300, S.top(cam[0], cam[2]), null, sf), L = [];
 for (const c of sel) if (!fine || c.size <= 160) L.push(c); else { const m = c.size / 156.25; for (let j = 0; j < m; j++) for (let i = 0; i < m; i++) L.push({ x0: c.x0 + i * 156.25, z0: c.z0 + j * 156.25, size: 156.25 }); }
 const o = { pos: new Float32Array(NV * 3), nor: new Float32Array(NV * 3), col: new Float32Array(NV * 3), uv: new Float32Array(NV * 2) }, V = new Float64Array(NC * NC * 3);
 const inView = c => { let a = 1, b = 1, l = 1, r = 1; for (const [dx, dz] of [[0, 0], [1, 0], [0, 1], [1, 1], [.5, .5]]) { const X = c.x0 + dx * c.size - cam[0], Zz = c.z0 + dz * c.size - cam[2], d = X * F[0] + Zz * F[2] + c.size, s = (X * R[0] + Zz * R[2]); if (d > 0) a = 0; const e = c.size * 1.5; if (s + e > (-ox / f) * Math.max(1, d)) l = 0; if (s - e < ((W - ox) / f) * Math.max(1, d)) r = 0; } return !(a || l || r); };
 for (const c of L) { if (!inView(c)) continue; fillMacro(E, c, o, true); const { pos, nor } = o;
  for (let v = 0; v < NC * NC; v++) { const X = pos[v * 3] - cam[0], Y = pos[v * 3 + 1] - cam[1], Q = pos[v * 3 + 2] - cam[2], d = X * F[0] + Y * F[1] + Q * F[2]; V[v * 3] = ox + f * (X * R[0] + Y * R[1] + Q * R[2]) / d; V[v * 3 + 1] = oy - f * (X * U[0] + Y * U[1] + Q * U[2]) / d; V[v * 3 + 2] = d; }
  const tri = (a, b, e) => { const da = V[a * 3 + 2], db = V[b * 3 + 2], de = V[e * 3 + 2]; if (da < 1 || db < 1 || de < 1) return; const ax = V[a * 3], ay = V[a * 3 + 1], bx = V[b * 3], by = V[b * 3 + 1], ex = V[e * 3], ey = V[e * 3 + 1], A = (bx - ax) * (ey - ay) - (ex - ax) * (by - ay); if (!A) return;
   const X0 = Math.max(0, Math.ceil(Math.min(ax, bx, ex) - .5)), X1 = Math.min(W - 1, Math.floor(Math.max(ax, bx, ex) - .5)), Y0 = Math.max(0, Math.ceil(Math.min(ay, by, ey) - .5)), Y1 = Math.min(H - 1, Math.floor(Math.max(ay, by, ey) - .5));
   for (let y = Y0; y <= Y1; y++) for (let x = X0; x <= X1; x++) { const px = x + .5, py = y + .5, u = ((px - ax) * (ey - ay) - (ex - ax) * (py - ay)) / A, t = ((bx - ax) * (py - ay) - (px - ax) * (by - ay)) / A, s = 1 - u - t; if (u < -1e-6 || t < -1e-6 || s < -1e-6) continue; const iz = s / da + u / db + t / de, z = 1 / iz, q = y * W + x; if (z >= Z[q]) continue; Z[q] = z; SZ[q] = c.size;
    for (let k = 0; k < 3; k++) { P3[q * 3 + k] = z * (s * pos[a * 3 + k] / da + u * pos[b * 3 + k] / db + t * pos[e * 3 + k] / de); N3[q * 3 + k] = z * (s * nor[a * 3 + k] / da + u * nor[b * 3 + k] / db + t * nor[e * 3 + k] / de); } } };
  for (let j = 0; j < NC - 1; j++) for (let i = 0; i < NC - 1; i++) { const a = j * NC + i; tri(a, a + NC, a + 1); tri(a + 1, a + NC, a + NC + 1); } }
 return { W, H, Z, P3, N3, SZ };
}
const sm = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
export function paint(r, sun, extra) {
 const { W, H, Z, P3, N3 } = r, rgb = new Uint8Array(W * H * 3), A = sun.azim * Math.PI / 180, e = sun.elev * Math.PI / 180, L = [Math.sin(A) * Math.cos(e), Math.sin(e), -Math.cos(A) * Math.cos(e)];
 for (let q = 0; q < W * H; q++) { if (Z[q] > 1e8) { rgb.set([205, 206, 208], q * 3); continue; } let n = [N3[q * 3], N3[q * 3 + 1], N3[q * 3 + 2]]; const l = Math.hypot(...n); n = n.map(v => v / l); const rock = sm(.80, .68, n[1]), a = rock * .2 + (1 - rock) * .85, li = .35 * Math.max(0, n[0] * L[0] + n[1] * L[1] + n[2] * L[2]) + .5 + .2 * n[1], fog = 1 - Math.exp(-Z[q] / 9000), v = a * li * (extra ? extra(q, rock) : 1) * (1 - fog) + .62 * fog; const c = 255 * Math.min(1, v) ** (1 / 2.2); rgb.set([c, c, c * 1.01 > 255 ? 255 : c * 1.01], q * 3); }
 return rgb;
}
if (process.argv[1]?.replace(/\\/g, '/').endsWith('macro-photo-look.mjs')) {
 const a = process.argv, opt = (k, d) => (a.includes('--' + k) ? +a[a.indexOf('--' + k) + 1] : d), sc = JSON.parse(fs.readFileSync(a[2], 'utf8')), T = setup(sc.s.world), view = { x0: opt('x0', 0), y0: opt('y0', 0), x1: opt('x1', 1200), y1: opt('y1', 800), zoom: opt('zoom', 1) };
 const [cx, cy, cz, tx, ty, tz] = sc.cam, cam = [cx, cy + T.S.top(cx, cz), cz, tx, ty + T.S.top(tx, tz), tz]; /* as main.js placeCam: heights above the ground */
 const r = raster(T, cam, view, { fine: a.includes('--fine') }); png(a[3], r.W, r.H, paint(r, sc.s.sun));
 for (let i = 0; i < a.length; i++) if (a[i] === '--pick') { const [x, y] = a[i + 1].split(',').map(Number), q = Math.round((y - view.y0) * view.zoom) * r.W + Math.round((x - view.x0) * view.zoom); console.log(`pixel ${x},${y}: scene (${[0, 1, 2].map(k => r.P3[q * 3 + k].toFixed(1))}) world (${(r.P3[q * 3] + T.w.wx).toFixed(0)}, ${(r.P3[q * 3 + 2] + T.w.wz).toFixed(0)}) distance ${r.Z[q].toFixed(0)} m, chunk ${r.SZ[q]} m (cells ${(r.SZ[q] / 32).toFixed(1)} m)`); }
 console.log(JSON.stringify(T.w));
}
