/* node tools/graph/macro-window-river-look.mjs <out.png> [camx camz camh tx tz focalmm]: a coloured software raster of the real window build (GT.build ribbon, ice strip, bed) over the 3 m ground,
   from the e1 camera by default (-15 440, 3 m up, looking at 60 456, focal 24, 900 x 600). Vertex colours as built; strips without colour are drawn water-blue; light = overcast. Node only. */
import './_docstub.mjs';
const mkc = () => { const c = { width: 0, height: 0, data: null, getContext() { return { createImageData: (w, h) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) }), putImageData(d) { c.data = d.data; } }; } }; return c; };
const oldEl = globalThis.document.createElement; globalThis.document.createElement = tg => (tg === 'canvas' ? mkc() : oldEl(tg));
const { e1 } = await import('./_e1build.mjs');
import zlib from 'zlib';
import fs from 'fs';
const [, , out, cx = -15, cz = 440, ch = 3, tx = 60, tz = 456, fmm = 24] = process.argv;
const r = e1(), H = (x, z) => r.t.H(x, z), W = 900, Hh = 600, px = Buffer.alloc(W * Hh * 3), zb = new Float32Array(W * Hh).fill(1e9);
for (let y = 0; y < Hh; y++) for (let x = 0; x < W; x++) { const k = (y * W + x) * 3, v = y / Hh; px[k] = 205 - 35 * v; px[k + 1] = 213 - 25 * v; px[k + 2] = 225 - 10 * v; }
const cam = [+cx, H(+cx, +cz) + +ch, +cz], tgt = [+tx, H(+tx, +tz), +tz];
let f = [tgt[0] - cam[0], tgt[1] - cam[1], tgt[2] - cam[2]], L = Math.hypot(...f); f = f.map(v => v / L);
let rr = [-f[2], 0, f[0]]; L = Math.hypot(...rr); rr = rr.map(v => v / L);
const up = [rr[1] * f[2] - rr[2] * f[1], rr[2] * f[0] - rr[0] * f[2], rr[0] * f[1] - rr[1] * f[0]], FP = W / 2 / (18 / +fmm);
const pr = (x, y, z) => { const dx = x - cam[0], dy = y - cam[1], dz = z - cam[2], zc = dx * f[0] + dy * f[1] + dz * f[2]; return [W / 2 + (dx * rr[0] + dy * rr[1] + dz * rr[2]) / zc * FP, Hh / 2 - (dx * up[0] + dy * up[1] + dz * up[2]) / zc * FP, zc]; };
const tri = (a, b, c, ca, cb, cc, uv, tx) => {
 const nx = (b[1] - a[1]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[1] - a[1]), ny = (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]), nz = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]), l = Math.hypot(nx, ny, nz) || 1;
 const Ny = Math.abs(ny) / l, lit = .55 + .45 * Ny + .12 * (nx / l) * -.5;
 const p = [a, b, c].map(q => pr(...q)); if (p.some(q => q[2] < .3)) return;
 const mnx = Math.max(0, Math.floor(Math.min(p[0][0], p[1][0], p[2][0]))), mxx = Math.min(W - 1, Math.ceil(Math.max(p[0][0], p[1][0], p[2][0]))), mny = Math.max(0, Math.floor(Math.min(p[0][1], p[1][1], p[2][1]))), mxy = Math.min(Hh - 1, Math.ceil(Math.max(p[0][1], p[1][1], p[2][1])));
 const d = (p[1][1] - p[2][1]) * (p[0][0] - p[2][0]) + (p[2][0] - p[1][0]) * (p[0][1] - p[2][1]); if (!d) return;
 for (let y = mny; y <= mxy; y++) for (let x = mnx; x <= mxx; x++) {
  const l0 = ((p[1][1] - p[2][1]) * (x + .5 - p[2][0]) + (p[2][0] - p[1][0]) * (y + .5 - p[2][1])) / d, l1 = ((p[2][1] - p[0][1]) * (x + .5 - p[2][0]) + (p[0][0] - p[2][0]) * (y + .5 - p[2][1])) / d, l2 = 1 - l0 - l1;
  if (l0 < 0 || l1 < 0 || l2 < 0) continue; const z = l0 * p[0][2] + l1 * p[1][2] + l2 * p[2][2], k = y * W + x; if (z >= zb[k]) continue; zb[k] = z;
  let cr = [l0 * ca[0] + l1 * cb[0] + l2 * cc[0], l0 * ca[1] + l1 * cb[1] + l2 * cc[1], l0 * ca[2] + l1 * cb[2] + l2 * cc[2]]; if (tx) { const u = l0 * uv[0][0] + l1 * uv[1][0] + l2 * uv[2][0], v = l0 * uv[0][1] + l1 * uv[1][1] + l2 * uv[2][1], iu = Math.min(tx.width - 1, Math.max(0, Math.floor(u * tx.width))), jv = ((tx.height - 1 - Math.floor(((v % 1) + 1) % 1 * tx.height)) % tx.height + tx.height) % tx.height, o = (jv * tx.width + iu) * 4; cr = [Math.pow(tx.data[o] / 255, 2.2), Math.pow(tx.data[o + 1] / 255, 2.2), Math.pow(tx.data[o + 2] / 255, 2.2)].map(x => Math.pow(x, 1 / 2.2) * 1); const fr = .04 + .96 * Math.pow(1 - Math.min(1, Math.abs(ny) / l), 5); /* sky-mirror: Schlick against the view-less up normal, a stand-in */ const sky = [.62, .7, .82]; cr = cr.map((x, q) => x * (1 - fr) + sky[q] * fr * (tx.dark ? 1 : .3)); } for (let q = 0; q < 3; q++) px[k * 3 + q] = Math.min(255, 255 * cr[q] * (tx ? 1.05 : lit));
 }
};
/* the 3 m ground: sunk vertices (the ribbon's sink list) 3 m down, snow white */
const N1 = 301, sk = new Set(r.GT.snk ?? []), g = (ix, iz) => { const p = iz * N1 + ix; return [r.pos[p * 3], r.pos[p * 3 + 1] - (sk.has(p) ? 3 : 0), r.pos[p * 3 + 2]]; }, WH = [.93, .94, .97];
for (let iz = 0; iz < N1 - 1; iz++) for (let ix = 0; ix < N1 - 1; ix++) { const a = g(ix, iz), dx = a[0] - cam[0], dz = a[2] - cam[2]; if (dx * f[0] + dz * f[2] < -6 || Math.hypot(dx, dz) > 260) continue; const b = g(ix + 1, iz), c = g(ix, iz + 1), d = g(ix + 1, iz + 1); tri(a, c, b, WH, WH, WH); tri(b, c, d, WH, WH, WH); }
r.group.children.forEach(m => {
 const P = m.geometry.attributes.position.array, UV = m.geometry.attributes.uv?.array, TX = !m.geometry.attributes.color && m.material.map?.image?.data ? m.material.map.image : null, C = m.geometry.attributes.color?.array, I = m.geometry.index?.array, ni = I ? I.length : P.length / 3, vc = i => C ? [C[i * 3], C[i * 3 + 1], C[i * 3 + 2]] : [.2, .32, .4];
 for (let k = 0; k < ni; k += 3) { const i = I ? I[k] : k, j = I ? I[k + 1] : k + 1, l = I ? I[k + 2] : k + 2; const a = [P[i * 3], P[i * 3 + 1], P[i * 3 + 2]], dx = a[0] - cam[0], dz = a[2] - cam[2]; if (dx * f[0] + dz * f[2] < -6 || Math.hypot(dx, dz) > 260) continue; tri(a, [P[j * 3], P[j * 3 + 1], P[j * 3 + 2]], [P[l * 3], P[l * 3 + 1], P[l * 3 + 2]], vc(i), vc(j), vc(l), TX ? [[UV[i * 2], UV[i * 2 + 1]], [UV[j * 2], UV[j * 2 + 1]], [UV[l * 2], UV[l * 2 + 1]]] : null, TX); }
});
const crc = b => { let c, t = crc.t || (crc.t = Array.from({ length: 256 }, (_, n) => { c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; })); c = 0xffffffff; for (const x of b) c = t[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const chk = (ty, d) => { const b = Buffer.alloc(12 + d.length); b.writeUInt32BE(d.length, 0); b.write(ty, 4); d.copy(b, 8); b.writeUInt32BE(crc(b.subarray(4, 8 + d.length)), 8 + d.length); return b; };
const raw = Buffer.alloc((W * 3 + 1) * Hh); for (let y = 0; y < Hh; y++) px.copy(raw, y * (W * 3 + 1) + 1, y * W * 3, (y + 1) * W * 3);
const ih = Buffer.alloc(13); ih.writeUInt32BE(W, 0); ih.writeUInt32BE(Hh, 4); ih[8] = 8; ih[9] = 2;
fs.writeFileSync(out, Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chk('IHDR', ih), chk('IDAT', zlib.deflateSync(raw)), chk('IEND', Buffer.alloc(0))])); console.log('ok');
