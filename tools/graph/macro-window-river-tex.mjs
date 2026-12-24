/* node tools/graph/macro-window-river-tex.mjs <out.png> [station0 metres] [length m]: the main window river's water-strip colour map as built (rvTex), the stretch from station0 over length metres, enlarged 4 x.
   Canvas stub: createImageData / putImageData keep the pixels. Prints the texel size along and across the flow. */
import './_docstub.mjs';
const mk = () => { const c = { width: 0, height: 0, data: null, getContext() { return { createImageData: (w, h) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) }), putImageData(d) { c.data = d.data; } }; } }; return c; };
const old = globalThis.document.createElement; globalThis.document.createElement = t => (t === 'canvas' ? mk() : old(t));
const { e1 } = await import('./_e1build.mjs');
import zlib from 'zlib'; import fs from 'fs';
const [, , out, s0 = 300, len = 40] = process.argv, r = e1(), m = r.group.children.find((x, i) => i > 0 && x.material.map?.image?.data), tx = m.material.map.image;
const W = tx.width, Hh = tx.height, L = r.GT.lens()[0], D = tx.data; if (!D) throw new Error('no pixels');
const TL = r.GT.lens()[0] > 80 && Hh >= 700 ? 80 : L, ps = TL / Hh, rows = Math.round(+len / ps), j0 = Math.max(0, Math.round((1 - ((+s0 % TL) + +len) / TL) * Hh)), S = 4, OW = W * S, OH = rows * S, px = Buffer.alloc(OW * OH * 3);
console.log(`texture ${W} x ${Hh} over ${TL} m: ${(ps * 100).toFixed(1)} cm along, ${(18 / W * 100).toFixed(1)} cm across (half width ~9 m)`);
for (let y = 0; y < OH; y++) for (let x = 0; x < OW; x++) { const j = j0 + rows - 1 - Math.floor(y / S), i = Math.floor(x / S), o = (j * W + i) * 4, k = (y * OW + x) * 3; px[k] = D[o]; px[k + 1] = D[o + 1]; px[k + 2] = D[o + 2]; }
const crc = b => { let c, t = crc.t || (crc.t = Array.from({ length: 256 }, (_, n) => { c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; })); c = 0xffffffff; for (const x of b) c = t[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const chk = (ty, d) => { const b = Buffer.alloc(12 + d.length); b.writeUInt32BE(d.length, 0); b.write(ty, 4); d.copy(b, 8); b.writeUInt32BE(crc(b.subarray(4, 8 + d.length)), 8 + d.length); return b; };
const raw = Buffer.alloc((OW * 3 + 1) * OH); for (let y = 0; y < OH; y++) px.copy(raw, y * (OW * 3 + 1) + 1, y * OW * 3, (y + 1) * OW * 3);
const ih = Buffer.alloc(13); ih.writeUInt32BE(OW, 0); ih.writeUInt32BE(OH, 4); ih[8] = 8; ih[9] = 2;
fs.writeFileSync(out, Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chk('IHDR', ih), chk('IDAT', zlib.deflateSync(raw)), chk('IEND', Buffer.alloc(0))])); console.log('ok');
