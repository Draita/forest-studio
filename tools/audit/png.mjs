/* minimal dependency-free PNG reader (8-bit, non-interlaced, any colour type -> RGB) and RGB writer; used by graph-render-diff.mjs */
import zlib from 'node:zlib';

const crcT = Array.from({ length: 256 }, (_, n) => {
 let c = n;
 for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
 return c >>> 0;
});
const crc = b => {
 let c = 0xffffffff;
 for (const x of b) c = crcT[(c ^ x) & 255] ^ (c >>> 8);
 return (c ^ 0xffffffff) >>> 0;
};
export function readPng(buf) {
 if (buf.readUInt32BE(0) !== 0x89504e47) throw new Error('not a PNG');
 let w = 0;
 let h = 0;
 let depth = 8;
 let type = 6;
 let plte = null;
 const idat = [];
 for (let p = 8; p < buf.length; ) {
  const len = buf.readUInt32BE(p);
  const name = buf.toString('latin1', p + 4, p + 8);
  const d = buf.subarray(p + 8, p + 8 + len);
  if (name === 'IHDR') {
   w = d.readUInt32BE(0);
   h = d.readUInt32BE(4);
   depth = d[8];
   type = d[9];
   if (d[12]) throw new Error('interlaced PNG not supported');
  } else if (name === 'PLTE') plte = d;
  else if (name === 'IDAT') idat.push(d);
  p += 12 + len;
 }
 if (depth !== 8) throw new Error('only 8-bit PNG supported');
 const ch = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[type];
 const raw = zlib.inflateSync(Buffer.concat(idat));
 const stride = w * ch;
 const px = Buffer.alloc(h * stride);
 for (let y = 0; y < h; y++) {
  const f = raw[y * (stride + 1)];
  const src = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
  for (let i = 0; i < stride; i++) {
   const a = i >= ch ? px[y * stride + i - ch] : 0;
   const b = y ? px[(y - 1) * stride + i] : 0;
   const c = i >= ch && y ? px[(y - 1) * stride + i - ch] : 0;
   let v = src[i];
   if (f === 1) v += a;
   else if (f === 2) v += b;
   else if (f === 3) v += (a + b) >> 1;
   else if (f === 4) {
    const pp = a + b - c;
    const pa = Math.abs(pp - a);
    const pb = Math.abs(pp - b);
    const pc = Math.abs(pp - c);
    v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
   }
   px[y * stride + i] = v & 255;
  }
 }
 const rgb = Buffer.alloc(w * h * 3);
 for (let i = 0; i < w * h; i++) {
  if (type === 3) for (let k = 0; k < 3; k++) rgb[i * 3 + k] = plte[px[i] * 3 + k];
  else if (type === 0 || type === 4) rgb.fill(px[i * ch], i * 3, i * 3 + 3);
  else for (let k = 0; k < 3; k++) rgb[i * 3 + k] = px[i * ch + k];
 }
 return { w, h, rgb };
}
export function writePng(w, h, rgb) {
 const raw = Buffer.alloc(h * (w * 3 + 1));
 for (let y = 0; y < h; y++) rgb.copy(raw, y * (w * 3 + 1) + 1, y * w * 3, (y + 1) * w * 3);
 const chunk = (n, d) => {
  const b = Buffer.alloc(12 + d.length);
  b.writeUInt32BE(d.length, 0);
  b.write(n, 4, 'latin1');
  d.copy(b, 8);
  b.writeUInt32BE(crc(b.subarray(4, 8 + d.length)), 8 + d.length);
  return b;
 };
 const ih = Buffer.alloc(13);
 ih.writeUInt32BE(w, 0);
 ih.writeUInt32BE(h, 4);
 ih[8] = 8;
 ih[9] = 2;
 return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ih), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

