/*
 * barkTex.js - the bark photo's height field for the trunk relief (curves.js tube), from the data file gen/barkhf.json (no image decode, so the tree workers and Node have it too).
 *   hfOf(name) -> (u, v) => 0..1   bilinear, periodic in u and v (tile units: one tile = one photo = bark.json tile metres), mean .5; null for a bark without a height field
 */
import HF from '../../gen/barkhf.json' with { type: 'json' };

const S = {};
export function hfOf(name) {
 const e = HF[name];
 if (!e || typeof e !== 'object') return null;
 if (S[name]) return S[name];
 const { w, h } = e;
 const bin = atob(e.d);
 const d = new Uint8Array(bin.length);
 for (let i = 0; i < d.length; i++) d[i] = bin.charCodeAt(i);
 const g = (x, y) => d[(((y % h) + h) % h) * w + (((x % w) + w) % w)];
 return (S[name] = (U, V) => {
  /* image row 0 is the top = v 1 (the texture's flipY), as barkrelief.js barkH */
  const fx = (((U % 1) + 1) % 1) * w - 0.5;
  const fy = (1 - (((V % 1) + 1) % 1)) * h - 0.5;
  const x0 = Math.floor(fx);
  const y0 = Math.floor(fy);
  const tx = fx - x0;
  const ty = fy - y0;
  return ((g(x0, y0) * (1 - tx) + g(x0 + 1, y0) * tx) * (1 - ty) + (g(x0, y0 + 1) * (1 - tx) + g(x0 + 1, y0 + 1) * tx) * ty) / 255;
 });
}
