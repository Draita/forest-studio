/* node tools/graph/macro-treefoot-look.mjs [outDir]: the foot of a grown pine's trunk (a template of the macro forest) in the snow, old (the bare cut) and new (the snow line, the damp band, the ground's normal on the snow, and the contact
   shade of src/macro/treeFoot.js: lineJS, ringJS, the JS mirrors of the shaders). Software raster, camera 2.5 m up, focal 24 mm on a 36 mm frame at 1280 px, one sun (30 degrees up), a sky light.
   treefoot.png: true pixel size, rows flat / 25 degrees, old and new, columns 8, 20, 40 m. treefoot4x.png: the same feet four times enlarged (old | new). treefoot_group.png: five trunks at 15 m on uneven ground, old | new, true size and 3 times.
   Prints how far the ring's grid (5 x 5 vertices on the drawn ground) lies from the drawn ground on the uneven field (floating (+) or cutting (-), against the 3 cm offset). */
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
const { groupVariant } = await imp('src/graph/sinks/groupGeo.js'), { footData, lineJS, grainJS, ringJS, WIND, SNOWC, RING } = await imp('src/macro/treeFoot.js');
const F = JSON.parse(fs.readFileSync(path.join(rootDir, 'src/gen/treeForms.json'), 'utf8'));
const out = process.argv[2] || path.join(os.tmpdir(), 'treefoot');
fs.mkdirSync(out, { recursive: true });
const host = { needleTex: () => ({}), frostTex: () => ({}), twigTex: () => ({ map: {} }) };
const gp = { ...F.stand.gp, silhouette: { ...F.stand.gp.silhouette, ...F.stand.byVariant?.[1]?.silhouette } };
const vt = groupVariant({ preset: 'Pine Large', snow: 0, twigs: 1, branches: 1, leaves: true, scale: 1, gp }, 1 + 17, 0, null, host);
const P = vt.b.attributes.position.array, N = vt.b.attributes.normal?.array, I = vt.b.index.array;
let ymin = 1e9; for (let i = 1; i < P.length; i += 3) ymin = Math.min(ymin, P[i]);
const FPX = (24 / 36) * 1280, CAMY = 2.5, SUN = (() => { const e = 30 * Math.PI / 180, a = 0.9; return [Math.cos(e) * Math.sin(a), Math.sin(e), Math.cos(e) * Math.cos(a)]; })();
const BARK = [0.2, 0.17, 0.15], lin = v => 255 * Math.min(1, Math.max(0, v)) ** (1 / 2.2), norm = n => { const l = Math.hypot(...n) || 1; return n.map(v => v / l); };
const shade = (n, c, sky) => { const d = Math.max(0, n[0] * SUN[0] + n[1] * SUN[1] + n[2] * SUN[2]); return c.map(v => v * (d + sky)); };
const FLAT = (x, z) => 0, SLOPE = (x, z) => Math.tan(25 * Math.PI / 180) * x, UNEVEN = (x, z) => 0.1 * Math.sin(x * 1.1 + 0.4) * Math.cos(z * 0.8) + 0.06 * Math.sin(z * 2.3 + x * 0.7) + 0.012 * x;
/* trees: { x, z, sc, seed }; G the drawn ground; mode 0 old, 1 new. W x H pixels, the foot of the tree [0] at fy of the height */
function render(G, trees, D, W, H, mode, fy = 0.72) {
 D = D ?? 15;
 const img = new Float32Array(W * H * 3), zb = new Float32Array(W * H).fill(1e9), cy = H * fy - (FPX * CAMY) / D, gnorm = (x, z) => norm([-(G(x + 0.1, z) - G(x - 0.1, z)) / 0.2, 1, -(G(x, z + 0.1) - G(x, z - 0.1)) / 0.2]);
 const rings = trees.map(t => ({ ...t, R: RING.R * t.sc }));
 for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
  const dx = (x - W / 2) / FPX, dy = (cy - y) / FPX;
  let col = [0.55, 0.6, 0.7], zz = 1e9;
  for (let t = 1.5; t < 90; t += Math.max(0.02, t * 0.004)) {
   const X = t * dx, Y = CAMY + t * dy, Z = t;
   if (Y <= G(X, Z)) { // refine
    let lo = t - Math.max(0.02, t * 0.004), hi = t; for (let k = 0; k < 8; k++) { const m = (lo + hi) / 2; if (CAMY + m * dy <= G(m * dx, m)) hi = m; else lo = m; }
    const gx = hi * dx, gz = hi; col = shade(gnorm(gx, gz), [0.86, 0.88, 0.91], 0.35); zz = hi;
    if (mode) for (const r of rings) { const a = ringJS((gx - r.x) / r.R, (gz - r.z) / r.R, r.seed); if (a > 0) col = col.map((v, j) => v * (1 + (RING.dark[j] - 1) * a * Math.max(0, 1 - Math.max(0, (D - RING.near) / (RING.far - RING.near))))); }
    break;
   }
  }
  img.set(col, (y * W + x) * 3); zb[y * W + x] = zz;
 }
 for (const tr of trees) {
  const gc = G(tr.x, tr.z), sink = 0.35 + 0.65 * Math.min(1.3, Math.hypot((G(tr.x + 1.5, tr.z) - G(tr.x - 1.5, tr.z)) / 3, (G(tr.x, tr.z + 1.5) - G(tr.x, tr.z - 1.5)) / 3)), oy = gc - sink - tr.sc * ymin, ft = footData(G, tr.x, oy, tr.z, tr.sc, 0);
  const gn = gnorm(tr.x, tr.z);
  for (let k = 0; k < I.length; k += 3) {
   const ia = [I[k], I[k + 1], I[k + 2]];
   if (ia.every(i => P[i * 3 + 1] * tr.sc + oy - gc > 4)) continue;
   const V = ia.map(i => { const X = P[i * 3] * tr.sc + tr.x, Y = P[i * 3 + 1] * tr.sc + oy, Z = P[i * 3 + 2] * tr.sc + tr.z; return { X, Y, Z, x: W / 2 + FPX * X / Z, y: cy - FPX * (Y - CAMY) / Z, n: N ? [N[i * 3], N[i * 3 + 1], N[i * 3 + 2]] : null, lx: P[i * 3], ly: P[i * 3 + 1], lz: P[i * 3 + 2] }; });
   const [a, b, c] = V, A = (b.x - a.x) * (c.y - a.y) - (c.x - a.x) * (b.y - a.y);
   if (Math.abs(A) < 1e-9) continue;
   for (let y = Math.max(0, Math.floor(Math.min(a.y, b.y, c.y))); y <= Math.min(H - 1, Math.ceil(Math.max(a.y, b.y, c.y))); y++) for (let x = Math.max(0, Math.floor(Math.min(a.x, b.x, c.x))); x <= Math.min(W - 1, Math.ceil(Math.max(a.x, b.x, c.x))); x++) {
    const w1 = ((x + 0.5 - a.x) * (c.y - a.y) - (c.x - a.x) * (y + 0.5 - a.y)) / A, w2 = ((b.x - a.x) * (y + 0.5 - a.y) - (x + 0.5 - a.x) * (b.y - a.y)) / A, w0 = 1 - w1 - w2;
    if (w0 < 0 || w1 < 0 || w2 < 0) continue;
    const Z = w0 * a.Z + w1 * b.Z + w2 * c.Z, X = w0 * a.X + w1 * b.X + w2 * c.X, Y = w0 * a.Y + w1 * b.Y + w2 * c.Y;
    if (Z >= zb[y * W + x] || Y < G(X, Z)) continue;
    const lx = w0 * a.lx + w1 * b.lx + w2 * c.lx, ly = w0 * a.ly + w1 * b.ly + w2 * c.ly, lz = w0 * a.lz + w1 * b.lz + w2 * c.lz;
    let n = a.n ? [0, 1, 2].map(j => w0 * a.n[j] + w1 * b.n[j] + w2 * c.n[j]) : [lx, 0, lz]; n = norm(n);
    let col;
    if (mode) {
     const sl = Math.hypot(ft[1], ft[2]), rl = Math.hypot(lx, lz) || 1, up = (lx / rl * ft[1] + lz / rl * ft[2]) / (sl || 1), hh = (ly - (ft[0] + ft[1] * lx + ft[2] * lz)) * tr.sc,
      s = lineJS(hh, Math.atan2(lz, lx), n[0] * Math.cos(WIND) + n[2] * Math.sin(WIND), up, sl, tr.seed, grainJS(lx, ly, lz)), nn = norm(n.map((v, j) => v * (1 - s.snow) + gn[j] * s.snow)),
      bark = BARK.map(v => v * (1 - s.damp * (1 - s.snow) * 0.3)), fade = 1 - Math.min(1, Math.max(0, (D - RING.near) / (RING.far - RING.near))), cs = Math.min(1, Math.max(0, (hh - 0.05) / 0.55)), ds = (1 - cs * cs * (3 - 2 * cs)) * fade, snw = SNOWC.map((v, j) => v * (1 + (RING.dark[j] - 1) * ds)), cb = shade(nn, [0, 1, 2].map(j => bark[j] * (1 - s.snow) + snw[j] * s.snow), 0.35);
     col = cb;
    } else col = shade(n, BARK, 0.35);
    img.set(col, (y * W + x) * 3); zb[y * W + x] = Z;
   }
  }
 }
 return img;
}
const crc = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return b => { let c = ~0; for (const v of b) c = t[(c ^ v) & 255] ^ (c >>> 8); return ~c >>> 0; }; })();
const chunk = (t, d) => { const b = Buffer.alloc(12 + d.length); b.writeUInt32BE(d.length, 0); b.write(t, 4); d.copy(b, 8); b.writeUInt32BE(crc(b.subarray(4, 8 + d.length)), 8 + d.length); return b; };
function png(file, PW, PH, px) {
 const raw = Buffer.alloc((PW * 3 + 1) * PH); for (let y = 0; y < PH; y++) px.copy(raw, y * (PW * 3 + 1) + 1, y * PW * 3, (y + 1) * PW * 3);
 const ih = Buffer.alloc(13); ih.writeUInt32BE(PW, 0); ih.writeUInt32BE(PH, 4); ih[8] = 8; ih[9] = 2;
 fs.writeFileSync(path.join(out, file), Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ih), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]));
}
/* blits img (W x H floats) into px (PW wide) at (ox, oy), the window (sx, sy, sw, sh) of it enlarged k times */
function blit(px, PW, img, W, ox, oy, k = 1, sx = 0, sy = 0, sw = W, sh = img.length / 3 / W) {
 for (let y = 0; y < sh * k; y++) for (let x = 0; x < sw * k; x++) for (let j = 0; j < 3; j++) px[((oy + y) * PW + ox + x) * 3 + j] = lin(img[((sy + ((y / k) | 0)) * W + sx + ((x / k) | 0)) * 3 + j] * 1.1);
}
const CASES = [[FLAT, 'flat'], [SLOPE, '25 deg']], DS = [8, 20, 40], W = 150, H = 130, one = (G, D, mode) => render(G, [{ x: 0, z: D, sc: 1, seed: 1.7 }], D, W, H, mode);
const cw = W + 4, ch = H + 4, PW = cw * DS.length, PH = ch * 4, px1 = Buffer.alloc(PW * PH * 3, 30), KW = 64, KH = 56, k4 = 4, cw4 = KW * k4 * 2 + 8, ch4 = KH * k4 + 4, px4 = Buffer.alloc(cw4 * DS.length * ch4 * CASES.length * 3, 30);
CASES.forEach(([G], r) => DS.forEach((D, c) => {
 const a = one(G, D, 0), b = one(G, D, 1);
 blit(px1, PW, a, W, c * cw, (r * 2) * ch); blit(px1, PW, b, W, c * cw, (r * 2 + 1) * ch);
 const sx = Math.round(W / 2 - KW / 2), sy = Math.round(H * 0.72 - KH * 0.7);
 blit(px4, cw4 * DS.length, a, W, c * cw4, r * ch4, k4, sx, sy, KW, KH); blit(px4, cw4 * DS.length, b, W, c * cw4 + KW * k4 + 8, r * ch4, k4, sx, sy, KW, KH);
}));
png('treefoot.png', PW, PH, px1); png('treefoot4x.png', cw4 * DS.length, ch4 * CASES.length, px4);
// five trunks at 15 m on uneven ground
const GW = 300, GH = 150, trees = [[-2.6, 13.6, 0.85, 0.4], [-1.1, 15.8, 1.05, 2.1], [0.4, 14.2, 0.95, 4.0], [1.9, 16.5, 1.1, 5.3], [3.3, 14.9, 0.9, 1.2]].map(([x, z, sc, seed]) => ({ x, z, sc, seed }));
const ga = render(UNEVEN, trees, 15, GW, GH, 0, 0.62), gb = render(UNEVEN, trees, 15, GW, GH, 1, 0.62), pg = Buffer.alloc((GW * 2 + 6 + 0) * (GH * 3 + 4) * 3, 30), PWG = GW * 2 + 6;
blit(pg, PWG, ga, GW, 0, 0); blit(pg, PWG, gb, GW, GW + 6, 0);
// 3 x enlarged window of both, below
blit(pg, PWG, ga, GW, 0, GH + 4, 1, 0, 0, GW, GH); blit(pg, PWG, gb, GW, GW + 6, GH + 4, 1, 0, 0, GW, GH);
png('treefoot_group.png', PWG, GH * 3 + 4, pg);
{ // the ring's grid against the drawn ground on the uneven field
 let hi = -9, lo = 9;
 for (const t of trees) { const R = RING.R * t.sc, g = (u, v) => UNEVEN(t.x + (u * 2 - 1) * R, t.z + (v * 2 - 1) * R) + 0.04; for (let a = 0; a < 40; a++) for (let b = 0; b < 40; b++) { const u = a / 39, v = b / 39, i = Math.min(3, Math.floor(u * 4)), j = Math.min(3, Math.floor(v * 4)), fu = u * 4 - i, fv = v * 4 - j, q = (ii, jj) => g(ii / 4, jj / 4), m = (q(i, j) * (1 - fu) + q(i + 1, j) * fu) * (1 - fv) + (q(i, j + 1) * (1 - fu) + q(i + 1, j + 1) * fu) * fv, e = m - g(u, v); hi = Math.max(hi, e); lo = Math.min(lo, e); } }
 console.log(`ring grid minus drawn ground on the uneven field: ${(lo * 100).toFixed(1)} to +${(hi * 100).toFixed(1)} cm (offset 4 cm; polygon offset covers about 1 cm)`);
}
console.log('written', out);
