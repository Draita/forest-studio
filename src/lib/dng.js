// Linear floating-point DNG (Adobe DNG 1.4 spec): one uncompressed LinearRaw RGB image in IFD0, 32-bit float samples,
// camera space = linear sRGB/Rec.709 under D65, so Camera Raw / Lightroom / Affinity open it as a raw photo.
// Raw converters clip at 1.0 (sensor saturation), so the data is scaled to peak at 1 and BaselineExposure lifts it back: same brightness, highlights recoverable
// rgb: Float32Array, w*h*3, rows top-down (scaled in place)
export function dng(w, h, rgb) {
 let mx = 1e-6;
 for (const v of rgb) if (v > mx && v < Infinity) mx = v; /* a half-float Inf would zero the image */
 for (let i = 0; i < rgb.length; i++) rgb[i] /= mx;
 const xyzToSrgb = [3.2406, -1.5372, -0.4986, -0.9689, 1.8758, 0.0415, 0.0557, -0.204, 1.057];
 const name = 'Forest Studio\0';
 const E = [
  [254, 4, [0]], /* NewSubFileType: main image */
  [256, 4, [w]],
  [257, 4, [h]],
  [258, 3, [32, 32, 32]],
  [259, 3, [1]], /* no compression */
  [262, 3, [34892]], /* LinearRaw */
  [271, 2, name],
  [273, 4, [0]], /* StripOffsets, patched below */
  [274, 3, [1]],
  [277, 3, [3]],
  [278, 4, [h]],
  [279, 4, [rgb.length * 4]],
  [284, 3, [1]],
  [339, 3, [3, 3, 3]], /* SampleFormat: IEEE float */
  [50706, 1, [1, 4, 0, 0]], /* DNGVersion */
  [50707, 1, [1, 4, 0, 0]],
  [50708, 2, name], /* UniqueCameraModel */
  [50721, 10, xyzToSrgb], /* ColorMatrix1: XYZ -> camera (linear sRGB) */
  [50728, 5, [1, 1, 1]], /* AsShotNeutral: equal RGB is white */
  [50730, 10, [Math.log2(mx)]], /* BaselineExposure: undo the scale to 1 */
  [50778, 3, [21]] /* CalibrationIlluminant1: D65 */
 ];
 const size = (t, v) => v.length * { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 10: 8 }[t];
 const ifd = 8;
 let extra = ifd + 2 + E.length * 12 + 4;
 const extraAt = E.map(([, t, v]) => {
  const s = size(t, v);
  if (s <= 4) return 0;
  const at = extra;
  extra += s + (s & 1);
  return at;
 });
 const pix = (extra + 3) & ~3;
 const buf = new ArrayBuffer(pix + rgb.length * 4);
 const dv = new DataView(buf);
 dv.setUint16(0, 0x4949);
 dv.setUint16(2, 42, true);
 dv.setUint32(4, ifd, true);
 dv.setUint16(ifd, E.length, true);
 E[7][2] = [pix];
 E.forEach(([tag, t, v], i) => {
  const e = ifd + 2 + i * 12;
  dv.setUint16(e, tag, true);
  dv.setUint16(e + 2, t, true);
  dv.setUint32(e + 4, v.length, true);
  let o = extraAt[i] || e + 8;
  for (const x of v) {
   if (t === 2) dv.setUint8(o++, x.charCodeAt(0));
   else if (t === 1) dv.setUint8(o++, x);
   else if (t === 3) (dv.setUint16(o, x, true), (o += 2));
   else if (t === 4) (dv.setUint32(o, x, true), (o += 4));
   else (dv.setInt32(o, Math.round(x * 10000), true), dv.setInt32(o + 4, 10000, true), (o += 8));
  }
  if (extraAt[i]) dv.setUint32(e + 8, extraAt[i], true);
 });
 new Float32Array(buf, pix).set(rgb);
 return buf;
}
