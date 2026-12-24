/* node tools/graph/macro-rocktiles-look.mjs [outdir] : a small CPU renderer (z-buffer, vertex colours, one light from the side at 30 degrees above the wall plane; NOT Live: no material, no shadows, no fog).
   Rows: camera C2 (7 m), C10 (38 m) and G3 (45 m); left the chunks alone (the selection of before), right chunks + rock tiles. 28 mm lens (46 degrees vertical). Pictures in outdir (default: the scratchpad). */
import fs from 'node:fs';
globalThis.NOREL = !!process.env.NOREL; /* debug: no relief, the smooth base only */
import zlib from 'node:zlib';
import { macroGrid, N, HALF, CELL } from '../../src/macro/height.js';
import { sampler, pickWindow } from '../../src/macro/sample.js';
import { selectChunks, NV, NC, chunkIndex } from '../../src/macro/chunkgrid.js';
import { fillMacro } from '../../src/macro/chunkFill.js';
import { setRockPhoto } from '../../src/macro/rockPhoto.js';
import { TILE, CAP, tileInfo, buildTile, tilesWanted, makeTileBook } from '../../src/macro/rockTiles.js';
/* the tiles are coloured with the cliff photo's albedo (the g channel of rock_cliff_pack_2k.jpg, 1024 x 1024 raw from the scratchpad: python extract in the report), triplanar at 14 m with the shader's planes (uv = P.zy, P.xz, P.xy / 14), weights |n|^4 of the vertex normal, flipY, repeat */
const ALB = process.argv[3] ? fs.readFileSync(process.argv[3]) : null, AN = 1024;
const alb = (u, v) => { const c = u * AN - 0.5, r = (1 - v) * AN - 0.5, c0 = Math.floor(c), r0 = Math.floor(r), fc = c - c0, fr = r - r0, m = AN - 1, a = c0 & m, b = (c0 + 1) & m, p = r0 & m, q = (r0 + 1) & m, t = (ALB[p * AN + a] * (1 - fc) + ALB[p * AN + b] * fc) * (1 - fr) + (ALB[q * AN + a] * (1 - fc) + ALB[q * AN + b] * fc) * fr; return Math.pow(t / 255, 2.2); }; /* sRGB texel to linear, as the shader reads it */
const albAt = (x, y, z, nx, ny, nz) => { const a = Math.abs(nx) ** 4, b = Math.abs(ny) ** 4, c = Math.abs(nz) ** 4, s = a + b + c; return (a * alb(z / 14, y / 14) + b * alb(x / 14, z / 14) + c * alb(x / 14, y / 14)) / s; };
const out = process.argv[2] || 'C:/Users/Thijmen/AppData/Local/Temp/claude/s/823168553918/scratchpad/rocktiles';
fs.mkdirSync(out, { recursive: true });
/* the old selection (before): the thresholds of 9b88257 */
const srcP = new URL('../../src/macro/chunkgrid.js', import.meta.url), old = fs.readFileSync(srcP, 'utf8').replace("n.l >= 7 ? 1.1 :", "n.l >= 7 ? 0.35 :").replace("n.l >= 6 ? 0.58 :", "n.l >= 6 ? 0.45 :").replace("from './field.js'", "from '../../src/macro/field.js'");
const oldP = new URL('./_cg_old.mjs', import.meta.url); fs.writeFileSync(oldP, old);
const { selectChunks: selectOld } = await import(oldP.href); fs.unlinkSync(oldP);
const g = macroGrid({ seed: 1, size: 10000, mtnH: 1500, mtnScale: 1, erosion: 0.6 }), pw = pickWindow(g), L0 = sampler(g, pw).alt(0, 0), wx = pw.wx, wz = pw.wz, S = sampler(g, { wx, wz, L0 }), world = { wx, wz, L0 };
const E = { S, grid: g, world, lyr: { treeline: 1000, snowline: 1150, cover: 0.6, L0, expo: () => 0.5, scree: S.scree } };
setRockPhoto(new Uint8Array(fs.readFileSync('assets/textures/rock_cliff_height_512.bin')));
const IDX = chunkIndex();
const chunkCache = new Map();
const chunkMesh = c => { let m = chunkCache.get(c.k); if (!m) { const o = { pos: new Float32Array(NV * 3), nor: new Float32Array(NV * 3), col: new Float32Array(NV * 3), uv: new Float32Array(NV * 2) }; fillMacro(E, c, o); chunkCache.set(c.k, m = { ...o, idx: IDX, nv: NV }); } return m; };
const tileCache = new Map(), infoCache = new Map();
const rockAt = (i, j) => { const k = i + ':' + j; let v = infoCache.get(k); if (v === undefined) infoCache.set(k, v = tileInfo(E, i, j)); return v; };
const tileOf = t => { let r = tileCache.get(t.key); if (r === undefined) tileCache.set(t.key, r = buildTile(E, t.i, t.j, t.tier)); return r; };
function scene(cam, tiles) {
 const dir = { x: cam.dx, z: cam.dz }, meshes = [], gy = S.M(cam.x, cam.z), sel = (tiles ? selectChunks : selectOld)(-wx, -wz, cam.x, cam.y, cam.z, 300, gy);
 for (const c of sel) if (c.d < 400) meshes.push({ m: chunkMesh(c), tint: 0 });
 let nt = 0, tris = 0;
 if (tiles) {
  const book = makeTileBook(), w = tilesWanted(cam.x, cam.y, cam.z, dir.x, dir.z, (x, z) => S.M(x, z), rockAt, null);
  book.retarget(w); let t; while ((t = book.next())) { book.send(t); const r = tileOf(t); book.add({ i: t.i, j: t.j, tier: t.tier, nt: r ? r.nt : 0 }); if (r && book.live.has(t.key)) meshes.push({ m: r, tint: 1 }); }
  nt = book.live.size; tris = book.tris();
 }
 return { meshes, nt, tris };
}
const W = 540, H = 360, FOV = 2 * Math.atan(12 / 28); /* 28 mm on a 36 x 24 mm frame: 46 degrees vertical */
function render(sc, cam) {
 const zb = new Float32Array(W * H).fill(1e9), img = new Float32Array(W * H * 3), f = (H / 2) / Math.tan(FOV / 2);
 /* camera basis: forward to the target, right, up */
 let fx = cam.tx - cam.x, fy = cam.ty - cam.y, fz = cam.tz - cam.z; const fl = Math.hypot(fx, fy, fz); fx /= fl; fy /= fl; fz /= fl;
 let rx = fz, rz = -fx; const rl = Math.hypot(rx, rz); rx /= rl; rz /= rl;
 const R = [rx, 0, rz], F = [fx, fy, fz], Uv = [R[1] * F[2] - R[2] * F[1], R[2] * F[0] - R[0] * F[2], R[0] * F[1] - R[1] * F[0]];
 /* the light: from the side of the wall in view, 30 degrees above the wall plane */
 let nx = 0, ny = 0, nz = 0, nn = 0;
 for (const { m, tint } of sc.meshes) if (tint) for (let v = 0; v < m.nv; v += 7) { const dx = m.pos[v * 3] - cam.x, dy = m.pos[v * 3 + 1] - cam.y, dz = m.pos[v * 3 + 2] - cam.z; if (dx * dx + dy * dy + dz * dz < 900 && dx * F[0] + dy * F[1] + dz * F[2] > 0) { nx += m.nor[v * 3]; ny += m.nor[v * 3 + 1]; nz += m.nor[v * 3 + 2]; nn++; } }
 if (!nn) for (const { m } of sc.meshes) for (let v = 0; v < m.nv; v += 9) { const dx = m.pos[v * 3] - cam.x, dy = m.pos[v * 3 + 1] - cam.y, dz = m.pos[v * 3 + 2] - cam.z; if (dx * dx + dy * dy + dz * dz < 900) { nx += m.nor[v * 3]; ny += m.nor[v * 3 + 1]; nz += m.nor[v * 3 + 2]; nn++; } }
 let nl = Math.hypot(nx, ny, nz) || 1; nx /= nl; ny /= nl; nz /= nl;
 let tx = ny * 0 - nz * 1, ty = nz * 0 - nx * 0, tz = nx * 1 - ny * 0; /* up x n */ let tl = Math.hypot(tx, ty, tz) || 1; tx /= tl; ty /= tl; tz /= tl;
 const c30 = Math.cos(Math.PI / 6), s30 = Math.sin(Math.PI / 6), sun = [c30 * tx + s30 * nx, c30 * ty + s30 * ny, c30 * tz + s30 * nz];
 for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const t = y / H; img.set([0.45 + 0.2 * t, 0.58 + 0.15 * t, 0.78 + 0.1 * t], (y * W + x) * 3); }
 const proj = (px, py, pz) => { const dx = px - cam.x, dy = py - cam.y, dz = pz - cam.z, rz_ = dx * F[0] + dy * F[1] + dz * F[2]; return [W / 2 + (f * (dx * R[0] + dy * R[1] + dz * R[2])) / rz_, H / 2 - (f * (dx * Uv[0] + dy * Uv[1] + dz * Uv[2])) / rz_, rz_]; };
 for (const { m, tint } of sc.meshes) {
  const P = new Float32Array(m.nv * 3); for (let v = 0; v < m.nv; v++) { const p = proj(m.pos[v * 3], m.pos[v * 3 + 1], m.pos[v * 3 + 2]); P[v * 3] = p[0]; P[v * 3 + 1] = p[1]; P[v * 3 + 2] = p[2]; }
  for (let k = 0; k < m.idx.length; k += 3) {
   const a = m.idx[k], b = m.idx[k + 1], c = m.idx[k + 2], za = P[a * 3 + 2], zb_ = P[b * 3 + 2], zc = P[c * 3 + 2];
   if (za < 0.15 || zb_ < 0.15 || zc < 0.15) continue;
   const ax = P[a * 3], ay = P[a * 3 + 1], bx = P[b * 3], by = P[b * 3 + 1], cx = P[c * 3], cy2 = P[c * 3 + 1];
   const x0 = Math.max(0, Math.floor(Math.min(ax, bx, cx))), x1 = Math.min(W - 1, Math.ceil(Math.max(ax, bx, cx))), y0 = Math.max(0, Math.floor(Math.min(ay, by, cy2))), y1 = Math.min(H - 1, Math.ceil(Math.max(ay, by, cy2)));
   if (x1 < x0 || y1 < y0 || (x1 - x0) * (y1 - y0) > 4e5) continue;
   const den = (by - cy2) * (ax - cx) + (cx - bx) * (ay - cy2);
   if (Math.abs(den) < 1e-9) continue;
   for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
    const l1 = ((by - cy2) * (x + 0.5 - cx) + (cx - bx) * (y + 0.5 - cy2)) / den, l2 = ((cy2 - ay) * (x + 0.5 - cx) + (ax - cx) * (y + 0.5 - cy2)) / den, l3 = 1 - l1 - l2;
    if (l1 < 0 || l2 < 0 || l3 < 0) continue;
    const z = l1 * za + l2 * zb_ + l3 * zc, pi = y * W + x;
    if (z >= zb[pi]) continue;
    zb[pi] = z;
    const n = [0, 1, 2].map(i => l1 * m.nor[a * 3 + i] + l2 * m.nor[b * 3 + i] + l3 * m.nor[c * 3 + i]), nl2 = Math.hypot(...n) || 1, d = Math.max(0, (n[0] * sun[0] + n[1] * sun[1] + n[2] * sun[2]) / nl2), sh = 0.12 + 0.95 * d;
    const ab = tint && ALB ? Math.max(0.2, Math.min(2.4, albAt(l1 * m.pos[a * 3] + l2 * m.pos[b * 3] + l3 * m.pos[c * 3], l1 * m.pos[a * 3 + 1] + l2 * m.pos[b * 3 + 1] + l3 * m.pos[c * 3 + 1], l1 * m.pos[a * 3 + 2] + l2 * m.pos[b * 3 + 2] + l3 * m.pos[c * 3 + 2], n[0] / nl2, n[1] / nl2, n[2] / nl2) / 0.2773)) : 1;
    for (let i = 0; i < 3; i++) img[pi * 3 + i] = (l1 * m.col[a * 3 + i] + l2 * m.col[b * 3 + i] + l3 * m.col[c * 3 + i]) * 1.6 * sh * ab;
   }
  }
 }
 return img;
}
const png = (img, w, h) => { const raw = Buffer.alloc((w * 3 + 1) * h); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) for (let i = 0; i < 3; i++) raw[y * (w * 3 + 1) + 1 + x * 3 + i] = Math.max(0, Math.min(255, Math.round(255 * Math.pow(Math.max(0, img[(y * w + x) * 3 + i]), 1 / 2.2)))); const crc = (b => { let c, t = []; for (let n = 0; n < 256; n++) { c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } let r = 0xffffffff; for (const v of b) r = t[(r ^ v) & 255] ^ (r >>> 8); return (r ^ 0xffffffff) >>> 0; }); const ch = (t, d) => { const l = Buffer.alloc(4); l.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(t), d]), c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([l, td, c]); }; const ih = Buffer.alloc(13); ih.writeUInt32BE(w, 0); ih.writeUInt32BE(h, 4); ih[8] = 8; ih[9] = 2; return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), ch('IHDR', ih), ch('IDAT', zlib.deflateSync(raw)), ch('IEND', Buffer.alloc(0))]); };
const side = (a, b) => { const o = new Float32Array(W * 2 * H * 3); for (let y = 0; y < H; y++) { o.set(a.subarray(y * W * 3, (y + 1) * W * 3), y * W * 6); o.set(b.subarray(y * W * 3, (y + 1) * W * 3), y * W * 6 + W * 3); } return o; };
const topY = (x, z) => S.top(x, z, 1.2), cams = [['C2', -3504.46, 3208.05, 7.2, -3505.83, 3209.49, 0.08], ['C10', -3501.4, 3201.24, 38.34, -3508.21, 3208.42, 4.63], ['G3', -534.67, -4434.28, 44.82, -542.07, -4426.96, 7.97], ['C', -3500, 3200, 40, -4380, 4160, 0]];
const rows = [], only = process.env.CAM; /* CAM=C10 or CAM=name,x,z,up,lx,lz,lup: one camera only */
if (only && only.includes(',')) cams.length = 0, cams.push(only.split(',').map((v, i) => (i ? +v : v)));
for (const [name, x, z, up, lx, lz, lup] of cams) {
 if (only && !only.includes(',') && name !== only) continue;
 const dl = Math.hypot(lx - x, lz - z), cam = { x, y: topY(x, z) + up, z, tx: lx, ty: topY(lx, lz) + lup, tz: lz, dx: (lx - x) / dl, dz: (lz - z) / dl };
 const a = scene(cam, false), b = scene(cam, true);
 console.log(`camera ${name}: before ${a.meshes.length} chunks; after ${b.nt} tiles (${b.tris} triangles) over ${b.meshes.length - b.nt} chunks`);
 const ia = render(a, cam), ib = render(b, cam); rows.push(side(ia, ib));
 fs.writeFileSync(out + '/' + name + '.png', png(side(ia, ib), W * 2, H));
}
const all = new Float32Array(W * 2 * H * 3 * rows.length); rows.forEach((r, i) => all.set(r, i * r.length));
fs.writeFileSync(out + '/rocktiles_' + (only ? only.split(',')[0] + '_' : 'C2_C10_G3_C') + (process.env.TAG || '') + '.png', png(all, W * 2, H * rows.length));
console.log('pictures in', out);
