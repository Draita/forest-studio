/* node tools/graph/macro-rocktiles-look.mjs [outdir] : a small CPU renderer (z-buffer, one sun, vertex colours, NOT Live: no material, no shadows, no fog) of the macro ground from camera C (scene (-3500, 3200), looking towards -4380, 4160)
   at 2, 10 and 40 m above the ground: left the chunks alone (the selection of before: 1.2 m cells to 27 m), right chunks + rock tiles (the selection of now, the tiles the 400 000 triangle cap lets in). A last pair shows a rim of the rock area:
   the tile region lit in red. Pictures in outdir (default: the scratchpad). */
import fs from 'node:fs';
import zlib from 'node:zlib';
import { macroGrid, N, HALF, CELL } from '../../src/macro/height.js';
import { sampler, pickWindow } from '../../src/macro/sample.js';
import { selectChunks, NV, NC, chunkIndex } from '../../src/macro/chunkgrid.js';
import { fillMacro } from '../../src/macro/chunkFill.js';
import { TILE, CAP, tileInfo, buildTile, tilesWanted, makeTileBook } from '../../src/macro/rockTiles.js';
const out = process.argv[2] || 'C:/Users/Thijmen/AppData/Local/Temp/claude/s/823168553918/scratchpad/rocktiles';
fs.mkdirSync(out, { recursive: true });
/* the old selection (before): the thresholds of 9b88257 */
const srcP = new URL('../../src/macro/chunkgrid.js', import.meta.url), old = fs.readFileSync(srcP, 'utf8').replace("n.l >= 7 ? 1.1 :", "n.l >= 7 ? 0.35 :").replace("n.l >= 6 ? 0.58 :", "n.l >= 6 ? 0.45 :").replace("from './field.js'", "from '../../src/macro/field.js'");
const oldP = new URL('./_cg_old.mjs', import.meta.url); fs.writeFileSync(oldP, old);
const { selectChunks: selectOld } = await import(oldP.href); fs.unlinkSync(oldP);
const g = macroGrid({ seed: 1, size: 10000, mtnH: 1500, mtnScale: 1, erosion: 0.6 }), pw = pickWindow(g), L0 = sampler(g, pw).alt(0, 0), wx = pw.wx, wz = pw.wz, S = sampler(g, { wx, wz, L0 }), world = { wx, wz, L0 };
const E = { S, grid: g, world, lyr: { treeline: 1000, snowline: 1150, cover: 0.6, L0, expo: () => 0.5, scree: S.scree } };
const IDX = chunkIndex();
const chunkCache = new Map();
const chunkMesh = c => { let m = chunkCache.get(c.k); if (!m) { const o = { pos: new Float32Array(NV * 3), nor: new Float32Array(NV * 3), col: new Float32Array(NV * 3), uv: new Float32Array(NV * 2) }; fillMacro(E, c, o); chunkCache.set(c.k, m = { ...o, idx: IDX, nv: NV }); } return m; };
const tileCache = new Map(), infoCache = new Map();
const rockAt = (i, j) => { const k = i + ':' + j; let v = infoCache.get(k); if (v === undefined) infoCache.set(k, v = tileInfo(E, i, j)); return v; };
const tileOf = t => { let r = tileCache.get(t.key); if (r === undefined) tileCache.set(t.key, r = buildTile(E, t.i, t.j, t.tier)); return r; };
function scene(cam, dir, tiles) {
 const meshes = [], gy = S.M(cam.x, cam.z), sel = (tiles ? selectChunks : selectOld)(-wx, -wz, cam.x, cam.y, cam.z, 300, gy);
 for (const c of sel) if (c.d < 400) meshes.push({ m: chunkMesh(c), tint: 0 });
 let nt = 0, tris = 0;
 if (tiles) {
  const book = makeTileBook(), w = tilesWanted(cam.x, cam.y, cam.z, dir.x, dir.z, (x, z) => S.M(x, z), rockAt, null);
  book.retarget(w); let t; while ((t = book.next())) { book.send(t); const r = tileOf(t); book.add({ i: t.i, j: t.j, tier: t.tier, nt: r ? r.nt : 0 }); if (r && book.live.has(t.key)) meshes.push({ m: r, tint: 1 }); }
  nt = book.live.size; tris = book.tris();
 }
 return { meshes, nt, tris };
}
const W = 480, H = 300;
function render(sc, cam, dir, tintRim) {
 const zb = new Float32Array(W * H).fill(1e9), img = new Float32Array(W * H * 3), f = (H / 2) / Math.tan((50 * Math.PI) / 360); /* 50 degrees vertical */
 const yaw = Math.atan2(dir.x, dir.z), cy = Math.cos(yaw), sy = Math.sin(yaw), sun = (() => { const v = [0.55, 0.72, 0.42], l = Math.hypot(...v); return v.map(c => c / l); })();
 for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const t = y / H; img.set([0.45 + 0.2 * t, 0.58 + 0.15 * t, 0.78 + 0.1 * t], (y * W + x) * 3); }
 const proj = (px, py, pz) => { const dx = px - cam.x, dy = py - cam.y, dz = pz - cam.z, rx = dx * cy - dz * sy, rz = dx * sy + dz * cy; return [W / 2 + (f * rx) / rz, H / 2 - (f * dy) / rz, rz]; };
 for (const { m, tint } of sc.meshes) {
  const P = new Float32Array(m.nv * 3); for (let v = 0; v < m.nv; v++) { const p = proj(m.pos[v * 3], m.pos[v * 3 + 1], m.pos[v * 3 + 2]); P[v * 3] = p[0]; P[v * 3 + 1] = p[1]; P[v * 3 + 2] = p[2]; }
  for (let k = 0; k < m.idx.length; k += 3) {
   const a = m.idx[k], b = m.idx[k + 1], c = m.idx[k + 2], za = P[a * 3 + 2], zb_ = P[b * 3 + 2], zc = P[c * 3 + 2];
   if (za < 0.3 || zb_ < 0.3 || zc < 0.3) continue;
   const ax = P[a * 3], ay = P[a * 3 + 1], bx = P[b * 3], by = P[b * 3 + 1], cx = P[c * 3], cy2 = P[c * 3 + 1];
   const x0 = Math.max(0, Math.floor(Math.min(ax, bx, cx))), x1 = Math.min(W - 1, Math.ceil(Math.max(ax, bx, cx))), y0 = Math.max(0, Math.floor(Math.min(ay, by, cy2))), y1 = Math.min(H - 1, Math.ceil(Math.max(ay, by, cy2)));
   if (x1 < x0 || y1 < y0) continue;
   const den = (by - cy2) * (ax - cx) + (cx - bx) * (ay - cy2);
   if (Math.abs(den) < 1e-9) continue;
   for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
    const l1 = ((by - cy2) * (x + 0.5 - cx) + (cx - bx) * (y + 0.5 - cy2)) / den, l2 = ((cy2 - ay) * (x + 0.5 - cx) + (ax - cx) * (y + 0.5 - cy2)) / den, l3 = 1 - l1 - l2;
    if (l1 < 0 || l2 < 0 || l3 < 0) continue;
    const z = l1 * za + l2 * zb_ + l3 * zc, pi = y * W + x;
    if (z >= zb[pi]) continue;
    zb[pi] = z;
    const n = [0, 1, 2].map(i => l1 * m.nor[a * 3 + i] + l2 * m.nor[b * 3 + i] + l3 * m.nor[c * 3 + i]), nl = Math.hypot(...n) || 1, d = Math.max(0, (n[0] * sun[0] + n[1] * sun[1] + n[2] * sun[2]) / nl), sh = 0.22 + 0.78 * d;
    for (let i = 0; i < 3; i++) { let v = (l1 * m.col[a * 3 + i] + l2 * m.col[b * 3 + i] + l3 * m.col[c * 3 + i]) * 1.5 * sh; if (tintRim && tint) v = i === 0 ? v * 0.5 + 0.5 : v * 0.55; img[pi * 3 + i] = v; }
   }
  }
 }
 return img;
}
const png = (img, w, h) => { const raw = Buffer.alloc((w * 3 + 1) * h); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) for (let i = 0; i < 3; i++) raw[y * (w * 3 + 1) + 1 + x * 3 + i] = Math.max(0, Math.min(255, Math.round(255 * Math.pow(Math.max(0, img[(y * w + x) * 3 + i]), 1 / 2.2)))); const crc = (b => { let c, t = []; for (let n = 0; n < 256; n++) { c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } let r = 0xffffffff; for (const v of b) r = t[(r ^ v) & 255] ^ (r >>> 8); return (r ^ 0xffffffff) >>> 0; }); const ch = (t, d) => { const l = Buffer.alloc(4); l.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(t), d]), c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([l, td, c]); }; const ih = Buffer.alloc(13); ih.writeUInt32BE(w, 0); ih.writeUInt32BE(h, 4); ih[8] = 8; ih[9] = 2; return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), ch('IHDR', ih), ch('IDAT', zlib.deflateSync(raw)), ch('IEND', Buffer.alloc(0))]); };
const side = (a, b) => { const o = new Float32Array(W * 2 * H * 3); for (let y = 0; y < H; y++) { o.set(a.subarray(y * W * 3, (y + 1) * W * 3), y * W * 6); o.set(b.subarray(y * W * 3, (y + 1) * W * 3), y * W * 6 + W * 3); } return o; };
const CX = -3500, CZ = 3200, dl = Math.hypot(-880, 960), dir = { x: -880 / dl, z: 960 / dl };
const rows = [];
for (const up of [2, 10, 40]) {
 const cam = { x: CX, y: S.M(CX, CZ) + up, z: CZ };
 const a = scene(cam, dir, false), b = scene(cam, dir, true);
 console.log(`camera C ${up} m up: before ${a.meshes.length} chunks; after ${b.meshes.length - a.meshes.length >= 0 ? b.nt : 0} tiles (${b.tris} triangles) over ${b.meshes.length - b.nt} chunks`);
 rows.push(side(render(a, cam, dir, false), render(b, cam, dir, false)));
}
const all = new Float32Array(W * 2 * H * 3 * rows.length); rows.forEach((r, i) => all.set(r, i * r.length));
fs.writeFileSync(out + '/C_2_10_40.png', png(all, W * 2, H * rows.length));
/* a rim: a tile at the edge of the rock area, from 8 m up, the tile region in red on the right */
{
 let best = null;
 for (let j = -12; j <= 12 && !best; j++) for (let i = -12; i <= 12 && !best; i++) { const I = Math.floor(CX / TILE) + i, J = Math.floor(CZ / TILE) + j, f = rockAt(I, J); if (!f) continue; const t = buildTile(E, I, J, 0, true); if (t && t.g.some((v, k) => k < t.nreal && v === 0) && t.g.some((v, k) => k < t.nreal && v > 0.9)) best = t; }
 if (best) {
  const cx = (best.i + 0.5) * TILE, cz = (best.j + 0.5) * TILE, cam = { x: cx - 14, y: S.M(cx - 14, cz) + 8, z: cz - 14 }, d = { x: 0.707, z: 0.707 };
  const a = scene(cam, d, false), b = scene(cam, d, true);
  fs.writeFileSync(out + '/rim.png', png(side(render(b, cam, d, false), render(b, cam, d, true)), W * 2, H));
  console.log('rim view written (left: with tiles, right: tile region tinted red)');
 } else console.log('no rim tile found');
}
console.log('pictures in', out);
