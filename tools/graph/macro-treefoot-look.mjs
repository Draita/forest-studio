/* node tools/graph/macro-treefoot-look.mjs [outDir]: the foot of a grown pine's trunk (a template of the macro forest) in the snow at 8, 20 and 40 m, on flat ground and on a 25 degree slope, without and with the snow line of
   src/macro/treeFoot.js (lineJS, the JS mirror of the shader) (the ring in the ground is not built). Software raster, camera 2.5 m up, focal 24 mm on a 36 mm frame at 1280 px, true pixel size, 150 x 130 px crops; one sun (30 degrees up) and a
   sky light. Picture: treefoot.png. Same file with FOOT_OFF=1 draws only the old look. */
import fs from 'fs';
import os from 'os';
import path from 'path';
import zlib from 'zlib';
import { register } from 'node:module';
import { pathToFileURL } from 'node:url';
const ctx = () => new Proxy(function () {}, { get: (t, k) => (k === 'createLinearGradient' || k === 'createRadialGradient' ? () => ({ addColorStop() {} }) : k === 'getImageData' ? (x, y, w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }) : ctx()), set: () => true, apply: () => ctx() });
const el = () => { const L = {}; return { getContext: ctx, style: {}, width: 0, height: 0, addEventListener: (k, f) => (L[k] = f), removeEventListener() {}, set src(v) { setTimeout(() => L.error?.(new Error('no images'))) } }; };
globalThis.document = { createElement: el, createElementNS: el }; globalThis.location = { protocol: 'http:' }; globalThis.window = globalThis;
register('./legacyHook.mjs', import.meta.url);
const { loadNodes, rootDir } = await import('./loadNodes.mjs');
await loadNodes();
const imp = p => import(pathToFileURL(path.join(rootDir, p)).href);
const { groupVariant } = await imp('src/graph/sinks/groupGeo.js'), { footData, lineJS, WIND, SNOWC } = await imp('src/macro/treeFoot.js');
const F = JSON.parse(fs.readFileSync(path.join(rootDir, 'src/gen/treeForms.json'), 'utf8'));
const out = process.argv[2] || path.join(os.tmpdir(), 'treefoot');
fs.mkdirSync(out, { recursive: true });
const host = { needleTex: () => ({}), frostTex: () => ({}), twigTex: () => ({ map: {} }) };
const gp = { ...F.stand.gp, silhouette: { ...F.stand.gp.silhouette, ...F.stand.byVariant?.[1]?.silhouette } };
const vt = groupVariant({ preset: 'Pine Large', snow: 0, twigs: 1, branches: 1, leaves: true, scale: 1, gp }, 1 + 17, 0, null, host);
const P = vt.b.attributes.position.array, N = vt.b.attributes.normal?.array, I = vt.b.index.array;
let ymin = 1e9; for (let i = 1; i < P.length; i += 3) ymin = Math.min(ymin, P[i]);
const W = 150, H = 130, FPX = (24 / 36) * 1280, CAMY = 2.5, SUN = (() => { const e = 30 * Math.PI / 180, a = 0.9; return [Math.cos(e) * Math.sin(a), Math.sin(e), Math.cos(e) * Math.cos(a)]; })();
const BARK = [0.2, 0.17, 0.15], SNOW = SNOWC, lin = v => 255 * Math.min(1, Math.max(0, v)) ** (1 / 2.2);
function render(D, slopeDeg, mode) {
 const tan = Math.tan(slopeDeg * Math.PI / 180), sl = Math.hypot(tan, 0), G = (x, z) => tan * x, // the ground rises towards +x (uphill to the right)
  sink = 0.35 + 0.65 * Math.min(1.3, sl), oy = G(0, D) - sink - ymin, ft = footData(G, 0, oy, D, 1, 0), gn = (() => { const n = [-tan, 1, 0], l = Math.hypot(...n); return n.map(v => v / l); })();
 const img = new Float32Array(W * H * 3), zb = new Float32Array(W * H).fill(1e9), cy = H * 0.72 - (FPX * CAMY) / D; // the horizon, so that the foot sits at 72 % of the crop
 const shade = (n, c, sky) => { const d = Math.max(0, n[0] * SUN[0] + n[1] * SUN[1] + n[2] * SUN[2]); return c.map(v => v * (d * 1.0 + sky)); };
 // ground by ray
 for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
  const dx = (x - W / 2) / FPX, dy = (cy - y) / FPX, t = (G(0, 0) - CAMY) / (dy - tan * dx || 1e-9); // plane y = tan x: CAMY + t dy = tan (t dx)
  let col, zz = 1e9;
  if (t > 0) {
   zz = t; const gx = t * dx, gz = t, ds = Math.hypot(gx, gz - D);
   col = shade(gn, SNOW, 0.35);
  } else col = [0.55, 0.6, 0.7];
  img.set(col, (y * W + x) * 3); zb[y * W + x] = zz;
 }
 // trunk triangles under 4 m
 for (let k = 0; k < I.length; k += 3) {
  const ia = [I[k], I[k + 1], I[k + 2]];
  if (ia.every(i => P[i * 3 + 1] - ymin > 4)) continue;
  const V = ia.map(i => { const X = P[i * 3], Y = P[i * 3 + 1] - ymin + oy + ymin * 0 + 0, Z = P[i * 3 + 2] + D; return { X, Y: P[i * 3 + 1] - ymin + oy, Z, x: W / 2 + FPX * X / Z, y: cy - FPX * (P[i * 3 + 1] - ymin + oy - CAMY) / Z, n: N ? [N[i * 3], N[i * 3 + 1], N[i * 3 + 2]] : null, ly: P[i * 3 + 1], lx: P[i * 3], lz: P[i * 3 + 2] }; });
  const [a, b, c] = V, A = (b.x - a.x) * (c.y - a.y) - (c.x - a.x) * (b.y - a.y);
  if (Math.abs(A) < 1e-9) continue;
  for (let y = Math.max(0, Math.floor(Math.min(a.y, b.y, c.y))); y <= Math.min(H - 1, Math.ceil(Math.max(a.y, b.y, c.y))); y++) for (let x = Math.max(0, Math.floor(Math.min(a.x, b.x, c.x))); x <= Math.min(W - 1, Math.ceil(Math.max(a.x, b.x, c.x))); x++) {
   const w1 = ((x + 0.5 - a.x) * (c.y - a.y) - (c.x - a.x) * (y + 0.5 - a.y)) / A, w2 = ((b.x - a.x) * (y + 0.5 - a.y) - (x + 0.5 - a.x) * (b.y - a.y)) / A, w0 = 1 - w1 - w2;
   if (w0 < 0 || w1 < 0 || w2 < 0) continue;
   const Z = w0 * a.Z + w1 * b.Z + w2 * c.Z, X = w0 * a.X + w1 * b.X + w2 * c.X, Y = w0 * a.Y + w1 * b.Y + w2 * c.Y;
   if (Z >= zb[y * W + x] || Y < G(X, Z)) continue; // behind, or below the ground
   const lx = w0 * a.lx + w1 * b.lx + w2 * c.lx, ly = w0 * a.ly + w1 * b.ly + w2 * c.ly, lz = w0 * a.lz + w1 * b.lz + w2 * c.lz;
   let n = a.n ? [0, 1, 2].map(j => w0 * a.n[j] + w1 * b.n[j] + w2 * c.n[j]) : [lx, 0, lz]; const nl = Math.hypot(...n) || 1; n = n.map(v => v / nl);
   let col = shade(n, BARK, 0.35);
   if (mode) {
    const h = (ly - ymin) - ((ft[0] - ymin * 0) + ft[1] * lx + ft[2] * lz) * 1 + (ymin - ymin), rl = Math.hypot(lx, lz) || 1, up = (lx / rl * ft[1] + lz / rl * ft[2]) / (Math.hypot(ft[1], ft[2]) || 1),
     hh = ly - (ft[0] + ft[1] * lx + ft[2] * lz), s = lineJS(hh, Math.atan2(lz, lx), n[0] * Math.cos(WIND) + n[2] * Math.sin(WIND), up, Math.hypot(ft[1], ft[2]), 1.7);
    const sn = shade(n, SNOW, 0.35); col = col.map((v, j) => v * (1 - s) + sn[j] * s);
   }
   img.set(col, (y * W + x) * 3); zb[y * W + x] = Z;
  }
 }
 return img;
}
const ROWS = [[0, 'flat'], [25, '25 deg']], DS = [8, 20, 40], modes = [0, 1], tile = [];
const cw = W + 4, ch = H + 4, PW = cw * DS.length, PH = ch * ROWS.length * 2, px = Buffer.alloc(PW * PH * 3, 30);
ROWS.forEach(([s], r) => modes.forEach(m => DS.forEach((D, c) => {
 if (process.env.FOOT_OFF && m) return;
 const im = render(D, s, m), oy = (r * 2 + m) * ch, ox = c * cw;
 for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) for (let j = 0; j < 3; j++) px[((oy + y) * PW + ox + x) * 3 + j] = lin(im[(y * W + x) * 3 + j] * 1.1);
})));
const crc = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return b => { let c = ~0; for (const v of b) c = t[(c ^ v) & 255] ^ (c >>> 8); return ~c >>> 0; }; })();
const chunk = (t, d) => { const b = Buffer.alloc(12 + d.length); b.writeUInt32BE(d.length, 0); b.write(t, 4); d.copy(b, 8); b.writeUInt32BE(crc(b.subarray(4, 8 + d.length)), 8 + d.length); return b; };
const raw = Buffer.alloc((PW * 3 + 1) * PH); for (let y = 0; y < PH; y++) px.copy(raw, y * (PW * 3 + 1) + 1, y * PW * 3, (y + 1) * PW * 3);
const ih = Buffer.alloc(13); ih.writeUInt32BE(PW, 0); ih.writeUInt32BE(PH, 4); ih[8] = 8; ih[9] = 2;
fs.writeFileSync(path.join(out, 'treefoot.png'), Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ih), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]));
console.log('written', path.join(out, 'treefoot.png'), 'rows: flat old, flat new, slope old, slope new; columns 8, 20, 40 m');
