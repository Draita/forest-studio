/* node tools/graph/macro-canopy-look.mjs [outDir] [tag]: the far canopy before (per-vertex bake: canopyAt on a 75 m lattice, bilinear, flat crown colour) and after (the 8 m world map of canopy.js canopyJob + the
   shader's ragged edges, crown gaps and darkening, mirrored here in JS with value / cell noise) from above (4 x 4 km, 4 m a pixel) and obliquely (camera scene (-500, -3800), 1500 m up, looking at (-500, 0), 24 mm
   on 36 mm, 900 x 600). Same world as macro-farforest-look. Prints the job time, the map's bytes and the sampler count change. Pictures canopy_<tag>_<top|obl>_<before|after>.png in outDir (default: system temp). */
import fs from 'fs';
import os from 'os';
import path from 'path';
import zlib from 'zlib';
import { macroGrid } from '../../src/macro/height.js';
import { sampler, pickWindow } from '../../src/macro/sample.js';
import { canopyAt, canopyJob, canopyRows, CM, CROWNS } from '../../src/macro/canopy.js';
import { BELT } from '../../src/macro/trees.js';
if (process.env.NOBELT) BELT.on = false;
import LOD from '../../src/macro/presets/lod.json' with { type: 'json' };
const out = process.argv[2] || path.join(os.tmpdir(), 'macro-canopy'), tag = process.argv[3] || 'now';
fs.mkdirSync(out, { recursive: true });
const seed = 1, TL = 1000, g = macroGrid({ seed, size: 10000, mtnH: 1500, mtnScale: 1, erosion: 0.6 }), pw = pickWindow(g), L0 = sampler(g, pw).alt(0, 0), S = sampler(g, { wx: pw.wx, wz: pw.wz, L0 });
const world = { seed, cover: 0.6, treeline: TL, snowline: 1150, windDir: 0, wx: pw.wx, wz: pw.wz, fill: false, L0 };
const CL = LOD.canopyLook, FAR = LOD.canopy;
const ss = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const mix = (a, b, t) => a + (b - a) * t;
// ---- the map
const data = new Uint8Array(CM.N * CM.N * 4);
const t0 = performance.now(), job = canopyJob(data);
let first = 0;
for (const [st, j0, j1] of job.q) { job.put(st, j0, canopyRows(world, S, st, j0, j1)); first ||= performance.now() - t0; }
const jobMs = performance.now() - t0;
console.log(`canopy map ${CM.N} x ${CM.N} x 4 = ${(data.length / 1e6).toFixed(2)} MB (+ mips ${(data.length * 1.333 / 1e6).toFixed(2)} MB), ${jobMs.toFixed(0)} ms in all (${first.toFixed(0)} ms to the coarse 40 m picture)`);
const mapAt = (x, z) => { // bilinear, scene coords -> macro
 const u = (x + world.wx + CM.HALF) / CM.CELL - 0.5, v = (z + world.wz + CM.HALF) / CM.CELL - 0.5, i = Math.min(CM.N - 2, Math.max(0, Math.floor(u))), j = Math.min(CM.N - 2, Math.max(0, Math.floor(v))), fx = Math.min(1, Math.max(0, u - i)), fz = Math.min(1, Math.max(0, v - j)), r = [0, 0, 0];
 for (let k = 0; k < 3; k++) { const a = c => data[((j + (c >> 1)) * CM.N + i + (c & 1)) * 4 + 1 + k] / 255; r[k] = mix(mix(a(0), a(1), fx), mix(a(2), a(3), fx), fz); }
 return r;
};
// ---- the old per-vertex bake: canopyAt on a 75 m lattice (chunk cells of 37-150 m), bilinear
const lat = new Map(), LC = 75;
const latAt = (i, j) => { const k = i + ',' + j; let c = lat.get(k); if (!c) lat.set(k, (c = canopyAt(world, S, i * LC, j * LC))); return c; };
const oldAt = (x, z) => { const u = x / LC, v = z / LC, i = Math.floor(u), j = Math.floor(v), fx = u - i, fz = v - j, q = (a, b) => latAt(i + a, j + b), f = k => mix(mix(q(0, 0)[k], q(1, 0)[k], fx), mix(q(0, 1)[k], q(1, 1)[k], fx), fz); return [f('cover'), f('con'), f('snag')]; };
// ---- the shader, mirrored: value noise (smooth), cell noise (worley distance)
const h2 = (a, b) => { let h = Math.imul(a | 0, 374761393) ^ Math.imul(b | 0, 668265263); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
const vnoise = (x, z) => { const i = Math.floor(x), j = Math.floor(z), fx = x - i, fz = z - j, ux = fx * fx * (3 - 2 * fx), uz = fz * fz * (3 - 2 * fz); return (mix(mix(h2(i, j), h2(i + 1, j), ux), mix(h2(i, j + 1), h2(i + 1, j + 1), ux), uz) - 0.5) * 1.6; };
const worley = (x, z) => { const i = Math.floor(x), j = Math.floor(z); let d = 9; for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) { const px = i + a + h2(i + a, j + b), pz = j + b + h2(i + a + 977, j + b + 31); d = Math.min(d, Math.hypot(px - x, pz - z)); } return d; };
const lin = ([a, b, c]) => [a, b, c];
const SN = [0.8, 0.84, 0.9], dry = (c, k) => c.map((v, i) => (Math.max(0, v - SN[i] * CL.snowOut) / (1 - CL.snowOut)) * k * (1 - CL.snow) + SN[i] * CL.snow);
const crownCol = (con, snag, d) => { if (!d) return [0, 1, 2].map(i => mix(mix(CROWNS.brd[i], CROWNS.con[i], con), CROWNS.sng[i], snag)); const b = dry(CROWNS.brd, CL.brdK), c = dry(CROWNS.con, 1), s = dry(CROWNS.sng, 1); return [0, 1, 2].map(i => mix(mix(b[i], c[i], con), s[i], snag)); };
/* canopy colour factor and cover at scene (x, z) seen from distance d: mode 'old' | 'new' */
function canopy(mode, x, z, d) {
 const far = ss(FAR[0], FAR[1], d);
 if (mode === 'old') { const [c, con, sn] = oldAt(x, z); return { cov: c * far, col: crownCol(con, sn) }; }
 const [c, con, sn] = mapAt(x, z), X = x + world.wx, Z = z + world.wz;
 const nb = vnoise(X / 38, Z / 38) * 0.7 + vnoise(X / 11 + 5, Z / 11) * 0.3, thr = nb * CL.edge[1] + 0.5, cEff = ss(thr - CL.edge[0], thr + CL.edge[0], c);
 const gapS = Math.min(1, ss(0.12, 0.7, worley(X / CL.crown, Z / CL.crown)) + (1 - c) * 0.35);
 const gapM = mix((CL.gap[0] + CL.gap[1]) / 2, mix(CL.gap[1], CL.gap[0], gapS), 1 - ss(CL.gapFade[0], CL.gapFade[1], d));
 const dk = mix(1, CL.dark, ss(CL.darkFrom[0], CL.darkFrom[1], d));
 const sk = 1 + vnoise(X / CL.stand[1] + 9.3, Z / CL.stand[1]) * (CL.stand[0] / 0.7), bk = ss(CL.brown[2], CL.brown[2] + 0.25, vnoise(X / CL.brown[1] + 5.7, Z / CL.brown[1]) + 0.5) * CL.brown[0], bm = [1.35, 1, 0.62];
 return { cov: cEff * far, col: crownCol(con, sn, true).map((v, i) => v * gapM * dk * sk * mix(1, bm[i], bk)) };
}
const lightOf = (x, z) => { const e = 6, dx = (S.M(x + e, z) - S.M(x - e, z)) / (2 * e), dz = (S.M(x, z + e) - S.M(x, z - e)) / (2 * e), nn = Math.hypot(dx, 1, dz); return Math.max(0, (-dx * 0.55 - dz * 0.3 + 0.78) / nn); };
const ground = (x, z, sh) => { const rk = S.rock(x, z), sn = [0.88, 0.91, 0.97], rc = [0.2, 0.19, 0.18]; return [0, 1, 2].map(i => mix(sn[i], rc[i], ss(0.35, 0.8, rk)) * (0.25 + 0.75 * sh)); };
const px = (mode, x, z, d) => { const sh = Math.min(1.1, lightOf(x, z) * 1.15), gc = ground(x, z, sh), c = canopy(mode, x, z, d), lit = 0.3 + 0.8 * sh; return gc.map((v, i) => mix(v, c.col[i], c.cov) * lit); };
const tone = v => Math.round(255 * Math.min(1, Math.max(0, v)) ** (1 / 2.2));
const crc = (() => { const t = []; for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return b => { let c = 0xffffffff; for (const x of b) c = t[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }; })();
const ch = (t, d) => { const b = Buffer.concat([Buffer.from(t), d]), l = Buffer.alloc(4), c = Buffer.alloc(4); l.writeUInt32BE(d.length); c.writeUInt32BE(crc(b)); return Buffer.concat([l, b, c]); };
const png = (f, w, h, img) => { const raw = Buffer.alloc((w * 3 + 1) * h); for (let y = 0; y < h; y++) Buffer.from(img.buffer, y * w * 3, w * 3).copy(raw, y * (w * 3 + 1) + 1); const ih = Buffer.alloc(13); ih.writeUInt32BE(w, 0); ih.writeUInt32BE(h, 4); ih[8] = 8; ih[9] = 2; fs.writeFileSync(f, Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), ch('IHDR', ih), ch('IDAT', zlib.deflateSync(raw)), ch('IEND', Buffer.alloc(0))])); };
const cam = [-500, -3800], camY = S.M(-500, -3800) + 1500;
for (const mode of ['old', 'new']) {
 const nm = mode === 'old' ? 'before' : 'after';
 // top: x -2500..1500, z -2000..2000, 4 m a pixel, the distance from the camera is the oblique camera's
 const W = 1000, img = new Uint8Array(W * W * 3), t1 = performance.now();
 for (let j = 0; j < W; j++) for (let i = 0; i < W; i++) { const x = -2500 + i * 4, z = -2000 + j * 4, c = px(mode, x, z, Math.hypot(x - cam[0], z - cam[1])); img.set(c.map(tone), (j * W + i) * 3); }
 png(path.join(out, `canopy_${tag}_top_${nm}.png`), W, W, img);
 // oblique: 900 x 600, hfov 2 atan(18 / 24)
 const IW = 900, IH = 600, im2 = new Uint8Array(IW * IH * 3), f = 24 / 36 * IW, ty = S.M(-500, 0), fw = [0, 0, 1], dir0 = [0, ty - camY, 3800], dl = Math.hypot(...dir0), fwd = dir0.map(v => v / dl), rt = [1, 0, 0], up = [fwd[1] * rt[2] * 0 - 0, 0, 0];
 // camera basis: forward fwd, right (1, 0, 0), up = right x forward... up = (0, fwd.z, -fwd.y)
 const upv = [0, fwd[2], -fwd[1]];
 for (let j = 0; j < IH; j++) for (let i = 0; i < IW; i++) {
  const u = (i - IW / 2) / f, v = -(j - IH / 2) / f, d = [fwd[0] + rt[0] * u + upv[0] * v, fwd[1] + rt[1] * u + upv[1] * v, fwd[2] + rt[2] * u + upv[2] * v], dn = Math.hypot(...d), dd = d.map(q => q / dn);
  let tt = 20, hit = false, col = null;
  for (; tt < 14000; tt += Math.max(8, tt * 0.004)) { const x = cam[0] + dd[0] * tt, z = cam[1] + dd[2] * tt, y = camY + dd[1] * tt; if (Math.abs(x + world.wx) > 4990 || Math.abs(z + world.wz) > 4990) break; if (y < S.M(x, z)) { hit = true; col = px(mode, x, z, tt); break; } }
  const sky = [0.55, 0.62, 0.75], haze = hit ? Math.min(1, tt / 30000) : 1;
  im2.set((hit ? col.map((q, k) => mix(q, sky[k], haze * 0.5)) : sky).map(tone), (j * IW + i) * 3);
 }
 png(path.join(out, `canopy_${tag}_obl_${nm}.png`), IW, IH, im2);
 console.log(`${nm}: pictures in ${((performance.now() - t1) / 1000).toFixed(0)} s`);
}
