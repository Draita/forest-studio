// ---------- film: the art grade over the canvas (tone curve, lift, toning, halation, vignette, paper and grain), the OIDN denoiser hookup, grain refresh, and compose (the saved frame with the look baked in) ----------
import { cvs } from './lib/dom.js';
import * as THREE from 'three/webgpu';
import { OIDNDenoiser } from 'gpt/webgpu/denoise/OIDNDenoiser.js';
import { initUNetFromURL } from 'oidn-webgpu';
import { createNoise2D } from 'simplex-noise';
import { mul } from './lib/util.js';
import { S, clampS, grainMin } from './state.js';
import { BW, LENS } from './art.js';
import { $, fail, yieldNow } from './ui/boot.js';
import { canvas } from './view.js';
import { mode, lq, grainC, pt, saveFile } from './main.js';

/* the art grade shows in Render, in Live, and in the plain editor when 'Show while editing' is on */
const artOn = () => mode === 'render' || (lq && mode === 'edit') || S.art.inEditor;

// mono keeps ~12% chroma: warm reeds and blue-grey ice still read through a b&w grade. With a colour filter (BW below) the b&w is a full channel mix instead, no chroma kept
const filt = (blur = true, k = 1) => {
 const a = S.art;
 return `${BW[a.filter] ? 'url(#fsBW)' : `grayscale(${a.mono * 0.88})`} sepia(${a.sepia}) url(#fsGrade)${blur && a.soft && mode === 'render' ? ` blur(${a.soft * k}px)` : ''}`; /* k: output px per CSS px (compose), as the on-screen filter blurs in CSS px */
};
// contrast + brightness as one tone curve (an SVG table, display units): CSS contrast()/brightness() clipped snow above ~.95 and crushed the darks to 0;
// here the overflow past a shoulder (.75) / under a toe (.1) is rolled off into [0, 1] (slope 1 at the knee), so whites keep their gradations and blacks their detail.
// fsCA: lateral chromatic aberration on the preview canvas (red scaled up, blue down about the centre, as in compose) through a displacement map of x/y ramps
const fsvg = document.body.appendChild(document.createElementNS('http://www.w3.org/2000/svg', 'svg')),
 caMap = cvs(256);
{
 const x = caMap.getContext('2d'),
  d = x.createImageData(256, 256);
 for (let i = 0; i < 65536; i++) d.data.set([i % 256, i >> 8, 0, 255], i * 4);
 x.putImageData(d, 0, 0);
}
fsvg.setAttribute('style', 'position:absolute;width:0;height:0;pointer-events:none');
fsvg.setAttribute('aria-hidden', 'true');
const cm = (v, o) => `<feColorMatrix in="SourceGraphic" values="${v} 0 0 0 1 0" result="${o}"/>`,
 dm = (i, o) => `<feDisplacementMap in="${i}" in2="m" xChannelSelector="R" yChannelSelector="G" result="${o}"/>`;
fsvg.innerHTML = `<filter id="fsBW" color-interpolation-filters="sRGB"><feColorMatrix type="matrix" values="1 0 0 0 0 0 1 0 0 0 0 0 1 0 0 0 0 0 1 0"/></filter><filter id="fsGrade" color-interpolation-filters="sRGB"><feComponentTransfer><feFuncR type="table"/><feFuncG type="table"/><feFuncB type="table"/></feComponentTransfer></filter>
<filter id="fsCA" x="0" y="0" width="1" height="1" color-interpolation-filters="sRGB"><feImage href="${caMap.toDataURL()}" preserveAspectRatio="none" result="m"/>${cm('1 0 0 0 0 0 0 0 0 0 0 0 0 0 0', 'cr')}${cm('0 0 0 0 0 0 1 0 0 0 0 0 0 0 0', 'cg')}${cm('0 0 0 0 0 0 0 0 0 0 0 0 1 0 0', 'cb')}${dm('cr', 'r')}${dm('cb', 'b')}
<feComposite in="r" in2="cg" operator="arithmetic" k2="1" k3="1" result="rg"/><feComposite in="b" in2="cb" operator="over" result="b2"/><feComposite in="rg" in2="b2" operator="arithmetic" k2="1" k3="1"/></filter>`; /* b over the unshifted cb: blue sampled outward past the edge was transparent, a yellow/purple edge strip */
// b&w through a lens filter: grey = r·wr + g·wg + b·wb (a red filter darkens blue sky and lifts warm tones; green lifts foliage; the weights in art.json bw). The matrix blends identity -> that grey by mono
export { BW };
const bwMix = a => {
 const w = BW[a.filter];
 if (!w) return;
 const m = a.mono,
  v = [0, 1, 2].flatMap(i => [...[0, 1, 2].map(j => (1 - m) * (i === j) + m * w[j]), 0, 0]);
 fsvg.querySelector('#fsBW feColorMatrix').setAttribute('values', [...v, 0, 0, 0, 1, 0].join(' '));
};
const gradeCurve = a => {
 /* p: the tone contrast turns about (a fog scene lives in .55-.85, so a .5 pivot only pushed it all up into white) */
 const c = a.contrast,
  b = a.bright,
  p = a.pivot ?? 0.5,
  hc = a.hiCon ?? c /* contrast above the pivot (snow, fog): a fog scene wants dark trunks but even snow, where c alone doubled every gentle swell into bright and grey bands */,
  hi = ((1 - p) * hc + p) * b,
  lo = (p - p * c) * b,
  K = 0.75,
  k0 = 0.1;
 const f = u =>
  u > K && hi > 1
   ? K + (u - K) / (1 + ((u - K) * (hi - 1)) / ((1 - K) * (hi - K)))
   : u < k0 && lo < 0
     ? k0 - (k0 - u) / (1 + ((k0 - u) * -lo) / (k0 * (k0 - lo)))
     : Math.min(1, Math.max(0, u));
 const v = Array.from({ length: 65 }, (_, i) => f(((i / 64 - p) * (i / 64 > p ? hc : c) + p) * b).toFixed(4)).join(' ');
 fsvg.querySelectorAll('#fsGrade feComponentTransfer > *').forEach(e => e.setAttribute('tableValues', v));
};
// lift colour: screen-blending a cool colour raises the shadows toward blue (overcast skylight) and leaves the highlights alone.
// lift = black level in display (sRGB) units: .03 -> 3% (as linear it was decoded to ~19% grey, so nothing in a render could go darker than mid-grey)
const liftRGB = a => {
 const c = new THREE.Color(a.liftTint ?? '#ffffff').getRGB({}, THREE.SRGBColorSpace);
 return `rgb(${[c.r, c.g, c.b].map(v => v * a.lift * 255).join()})`;
};
// film + lens: a faint lens (halation on bright fog, soft corners) on every look but those with lens 0 (art.json lens: 'Clean'); the vignette slider strengthens it. Grain can go to 0 on every look (grainMin)
const film = a => {
 const L = LENS[a.preset],
  l = L?.lens === 0 ? 0 : 0.6 + a.vignette;
 return { g: a.grain, l, h: 0.16 * l * (L?.halation ?? 1) };
}; // h = halation strength, scaled per look (art.json lens: half on the overcast look, no bright sources to bloom)
// halation: only near-white tones (above ~.97 display, after the grade: fog glare, a sun) blurred wide and barely warm, screen-blended at low strength. out = small canvas, stretched by CSS or compose
// brightness(b) contrast(C) maps .97 -> 0 and 1 -> 1: C = (1 + .97) / (1 - .97), b = .5 + .5 / C (the old .6 / 5 started at .67, so all snow got a warm veil)
function lensMap(src, w, h, out = document.createElement('canvas')) {
 out.width = Math.max(1, (w / 6) | 0);
 out.height = Math.max(1, (h / 6) | 0);
 const x = out.getContext('2d');
 x.filter = `${filt(false)} brightness(.5076) contrast(65.7) blur(${Math.max(1, out.width / 90)}px)`;
 x.drawImage(src, 0, 0, out.width, out.height);
 x.filter = 'none';
 x.globalCompositeOperation = 'multiply';
 x.fillStyle = '#fff6ef';
 x.fillRect(0, 0, out.width, out.height);
 x.globalCompositeOperation = 'source-over';
 return out;
}
// cos^4 lens falloff as gradient stops (r = 0 centre .. 1 corner), strength set by the layer opacity
export const VIG = Array.from({ length: 33 }, (_, i) => [i / 32, Math.round(255 * Math.cos(Math.atan((i / 32) * 1.1)) ** 4)]); // 33 stops: no visible kinks between linear gradient segments
/* the vignette as pixels (the VIG falloff, cos^4 of the field angle) with a random +-.5 level dither: a canvas radial gradient was banded in 8 bit and drawn in GPU tiles, a staggered ~32 px block pattern with rings across smooth fog skies */
/* soft: the corner-softening mask instead (alpha ramps 0 at .55 of the half diagonal to 1 at the corner, as the old gradient stops) */
const vMs = {};
const vigMap = (w, h, soft = false) => {
 const o = vMs[+soft];
 if (o?.width === w && o?.height === h) return o;
 const vM = (vMs[+soft] = document.createElement('canvas'));
 vM.width = w;
 vM.height = h;
 const y = vM.getContext('2d'),
  id = y.createImageData(w, h),
  R = Math.hypot(w, h) / 2,
  r = mul(w * 31 + h);
 for (let j = 0; j < h; j++)
  for (let i = 0; i < w; i++) {
   const d = Math.hypot(i + 0.5 - w / 2, j + 0.5 - h / 2) / R,
    v = 255 * Math.cos(Math.atan(d * 1.1)) ** 4 + r() - 0.5,
    k = (j * w + i) * 4;
   id.data[k] = id.data[k + 1] = id.data[k + 2] = soft ? 0 : v;
   id.data[k + 3] = soft ? 255 * Math.min(1, Math.max(0, (d - 0.55) / 0.45)) + r() - 0.5 : 255;
  }
 y.putImageData(id, 0, 0);
 return vM;
};
// vignette opacity: the slider times the lens: wider angle (cos^4 falls faster) and wider aperture (optical vignetting) darken the corners more; 1 at 50 mm f/5.6
export const vigA = () => S.art.vignette * Math.min(1.8, Math.max(0.5, (50 / S.cam.focal) ** 0.4 * (5.6 / S.cam.fStop) ** 0.3));
// toning = a white-balance gain, not a 'color' blend (that replaced the hue, so blue shadows went warm too): the tint scaled to max channel 1, multiplied at 2x the amount
const toneHex = a => {
  const c = new THREE.Color(a.tint),
   m = Math.max(c.r, c.g, c.b) || 1;
  return '#' + c.multiplyScalar(1 / m).getHexString();
 },
 toneA = a => Math.min(1, a.tintAmt * 2);
export function applyArt() {
 clampS('art');
 grainC?.min(grainMin());
 const a = S.art,
  on = artOn();
 gradeCurve(a);
 bwMix(a);
 $('frame').classList.toggle('art', on);
 canvas.style.filter = on ? filt() + (a.ca ? ' url(#fsCA)' : '') : '';
 const k = (a.ca ?? 0) * 1e-3 * (canvas.clientWidth || 1000);
 fsvg.querySelectorAll('#fsCA feDisplacementMap').forEach((e, i) => e.setAttribute('scale', i ? k : -k)); // red sampled inward (scaled up), blue outward
 $('lift').style.background = liftRGB(a);
 gT = -1e9;
 Object.assign($('tone').style, { background: toneHex(a), opacity: toneA(a), mixBlendMode: 'multiply' });
 const F = film(a);
 $('paper').style.opacity = a.paper;
 $('grain').style.opacity = on ? F.g : 0;
 $('vig').style.opacity = vigA();
 $('bloom').style.opacity = on ? F.h : 0;
 $('soft').style.opacity = Math.min(1, F.l);
}

// paper + grain textures, generated once
const paper = document.createElement('canvas'),
 grain = document.createElement('canvas');
{
 paper.width = paper.height = 1024;
 const x = paper.getContext('2d'),
  r = mul(5),
  id = x.createImageData(1024, 1024),
  lo = createNoise2D(r);
 for (let i = 0; i < 1024 * 1024; i++) {
  if (!(i & 16383)) await yieldNow(); /* 64 slices: no long task while the engine loads behind home */
  const px = i % 1024,
   py = (i / 1024) | 0,
   v = 236 + lo(px / 160, py / 160) * 7 + lo(px / 30, py / 30) * 3 + (r() - 0.5) * 14;
  id.data.set([v + 4, v + 1, v - 6, 255], i * 4);
 }
 x.putImageData(id, 0, 0);
 for (let i = 0; i < 2600; i++) {
  x.strokeStyle = `rgba(${r() < 0.5 ? '90,80,60' : '255,255,250'},${0.05 + r() * 0.08})`;
  x.lineWidth = 0.6 + r();
  x.beginPath();
  const px = r() * 1024,
   py = r() * 1024,
   a = r() * 6.3,
   l = 4 + r() * 22;
  x.moveTo(px, py);
  x.quadraticCurveTo(px + (Math.cos(a + 1) * l) / 2, py + (Math.sin(a + 1) * l) / 2, px + Math.cos(a) * l, py + Math.sin(a) * l);
  x.stroke();
 }
 grain.width = grain.height = 256;
 const g = grain.getContext('2d'),
  gd = g.createImageData(256, 256);
 for (let i = 0; i < 65536; i++) {
  const v = 128 + (r() + r() + r() - 1.5) * 120;
  gd.data.set([v, v, v, 255], i * 4);
 }
 g.putImageData(gd, 0, 0);
 paper.toBlob(b => ($('paper').style.backgroundImage = `url(${URL.createObjectURL(b)})`), 'image/jpeg', 0.9); /* encoded off the main thread */
}

const OIDNW = 'https://cdn.jsdelivr.net/npm/oidn-weights@2.3.0-1/';
let denoiser = null;
// film grain, encoded for a hard-light blend (layer above .5 screens, below .5 multiplies): each pixel's change dd = T(l)·n is divided by what hard light does at that tone (2B down, 2(1-B) up),
// so the result is B + dd at full opacity and B + a·dd at opacity a: additive grain whose strength follows the tone, strongest in shadows and low mids (film/sensor), fading over bright fog and snow.
// the same map on 50% grey is the exported film layer (Photoshop Hard Light over the clean image). texture: fine 1 px grains everywhere plus soft 2-3 px clumps in the darks that give way to finer grain in the lights.
// sensor-like: the noise is soft (demosaic, ~1.3 px blur), its strength follows sqrt(signal) with a read-noise floor and none on clipped white, and the shadows carry a little chroma noise
// f = CSS filter for the tone read (the preview reads the raw canvas, so it applies the grade)
// white noise (std .5 like r()+r()+r()-1.5) blurred by a 7-tap gaussian, sigma 1.3 px, rescaled back to std .5
function softNoise(w, h, r) {
 const kr = [-3, -2, -1, 0, 1, 2, 3].map(t => Math.exp(-(t * t) / (2 * 1.3 * 1.3)));
 const ks = kr.reduce((a, b) => a + b, 0);
 const k = kr.map(v => v / ks);
 const sc = 1 / Math.hypot(...k);
 const a = Float32Array.from({ length: w * h }, () => r() + r() + r() - 1.5);
 const b = new Float32Array(w * h);
 for (let j = 0; j < h; j++)
  for (let i = 0; i < w; i++) {
   let t = 0;
   for (let q = -3; q <= 3; q++) t += k[q + 3] * a[j * w + Math.min(w - 1, Math.max(0, i + q))];
   b[j * w + i] = t;
  }
 for (let j = 0; j < h; j++)
  for (let i = 0; i < w; i++) {
   let t = 0;
   for (let q = -3; q <= 3; q++) t += k[q + 3] * b[Math.min(h - 1, Math.max(0, j + q)) * w + i];
   a[j * w + i] = t * sc;
  }
 return a;
}
/* the noise fields depend only on the size (fixed seed): built once per size, they were three blurs of the whole frame every 1.5 s (a ~600 ms stall in Live) */
/* several sizes kept: Live's moving frames toggle between full size and the governor's scales on every move start / stop */
const gN = new Map();
const grainNoise = (w, h) => {
 const key = w + '|' + h;
 const hit = gN.get(key);
 if (hit) return gN.delete(key), gN.set(key, hit), hit; /* most recently used last */
 const r = mul(w * 7919 + h),
  cw = (w >> 1) + 2;
 const n = { w, h, cw, co: Float32Array.from({ length: cw * ((h >> 1) + 2) }, () => r() + r() + r() - 1.5), nl: softNoise(w, h, r), nr: softNoise(w, h, r), nb: softNoise(w, h, r) };
 if (gN.size >= 6) gN.delete(gN.keys().next().value); /* editor size, Live full size and the governor's three moving scales: with two kept, each Live on / off and scale change rebuilt the fields (115 ms) */
 gN.set(key, n);
 return n;
};
/* per-tone factors of the grain below, tabulated over 1024 tones */
const GL = (() => {
 const n = 1024,
  t = { m: new Float32Array(n), nm: new Float32Array(n), T: new Float32Array(n), ch: new Float32Array(n), dn: new Float32Array(n), up: new Float32Array(n) };
 for (let i = 0; i < n; i++) {
  const l = i / (n - 1);
  t.m[i] = 0.6 * (1 - l) ** 1.5;
  t.nm[i] = 1 / (0.5 * Math.hypot(1 - t.m[i], t.m[i]));
  t.T[i] = 0.2 * ((0.25 + 1.6 * Math.sqrt(l)) * (1 - l) ** 1.5 + 0.03 * (1 - l));
  t.ch[i] = 0.45 * (1 - l) ** 3;
  t.dn[i] = 1 / (2 * Math.max(l, 0.004));
  t.up[i] = 1 / (2 * Math.max(1 - l, 0.004));
 }
 return t;
})();
/* a grain change e at tone li, encoded for the hard-light blend */
const hardL = (e, li) => 255 * Math.min(1, Math.max(0, 0.5 + e * (e < 0 ? GL.dn[li] : GL.up[li])));
function grainMap(src, w, h, out = document.createElement('canvas'), f = 'none') {
 out.width = w;
 out.height = h;
 const x = out.getContext('2d', { willReadFrequently: true });
 x.filter = f;
 x.drawImage(src, 0, 0, w, h);
 x.filter = 'none';
 const id = x.getImageData(0, 0, w, h),
  d = id.data,
  { cw, co, nl, nr, nb } = grainNoise(w, h);
 for (let j = 0; j < h; j++)
  for (let i = 0; i < w; i++) {
   const o = (j * w + i) * 4,
    l = (d[o] * 0.2126 + d[o + 1] * 0.7152 + d[o + 2] * 0.0722) / 255,
    li = (l * 1023 + 0.5) | 0,
    u = i / 2,
    v = j / 2,
    iu = u | 0,
    iv = v | 0,
    fu = u - iu,
    fv = v - iv,
    q = iv * cw + iu;
   const c = (co[q] * (1 - fu) + co[q + 1] * fu) * (1 - fv) + (co[q + cw] * (1 - fu) + co[q + cw + 1] * fu) * fv, // clumps: bilinear half-res noise (std .5 x .75)
    m = GL.m[li]; // clump weight: shadows .6, highlights 0
   const n = ((1 - m) * nl[j * w + i] + m * 1.33 * c) * GL.nm[li],
    T = d[o + 3] && GL.T[li], // shot noise ~ sqrt(signal) over a read-noise floor, rolled off to nothing at white; none where the canvas read back empty (tracer still building)
    dd = T * n,
    ch = T * GL.ch[li], // chroma noise: shadows only, luma-neutral (r and b move, g compensates)
    cr = ch * nr[j * w + i] * 2,
    cb = ch * nb[j * w + i] * 2,
    eg = dd - (0.2126 * cr + 0.0722 * cb) / 0.7152;
   d[o] = hardL(dd + cr, li);
   d[o + 1] = hardL(eg, li);
   d[o + 2] = hardL(dd + cb, li);
   d[o + 3] = 255;
  }
 x.putImageData(id, 0, 0);
 return out;
}
// grain + halation are rebuilt from the shown frame every 1.5 s, so they sit on top of the denoised image (luminance-only grain, 1 grain ≈ 1 px up to 2400 px)
let gT = -1e9;
let pT = 0;
export const grainTick = t => {
 const F = film(S.art),
  slow = t - pT > 45; /* frames longer than 45 ms: a jump's chunk builds are running, the 50 ms grain rebuild would add to them */
 pT = t;
 if (!(F.g || F.l) || !artOn() || t - gT < (slow ? 6000 : 1500)) return;
 gT = t;
 const k = Math.min(1, 2400 / Math.max(canvas.width, canvas.height));
 if (F.g) grainMap(canvas, (canvas.width * k) | 0, (canvas.height * k) | 0, $('grain'), filt(false));
 if (F.l) lensMap(canvas, canvas.width, canvas.height, $('bloom'));
};
export function setDenoise() {
 if (!pt) return;
 if (S.render.denoise && !denoiser) {
  denoiser = new OIDNDenoiser({ initUNetFromURL, auxWeightsUrl: OIDNW + 'rt_hdr_alb_nrm.tza', colorWeightsUrl: OIDNW + 'rt_hdr.tza' });
  denoiser.addEventListener('error', e => fail('AI denoise failed: ' + (e.error?.message ?? e.message ?? 'unknown error')));
 }
 pt.setDenoiser(S.render.denoise ? denoiser : null);
}
// split: save only the film layer, grain on 50% grey for a Hard Light layer on top. Exact: grain is the last step, and hard light at opacity a = hard light of lerp(grey, layer, a).
// halation (warm, screen-blended before the later steps), soft corners and vignette are not neutral or not last, so they stay in the clean image
/* +-1 level triangular dither over a 2D canvas (in place) */
const dither = (x, w, h, seed) => {
 const d = x.getImageData(0, 0, w, h),
  p = d.data,
  r = mul(seed);
 for (let i = 0; i < p.length; i += 4) {
  const n = r() - r();
  p[i] += n;
  p[i + 1] += n;
  p[i + 2] += n;
 }
 x.putImageData(d, 0, 0);
};
export function compose(src, ret, split) {
 const ex = mode === 'render' && S.render.outW,
  w = ex ? S.render.outW : src.width,
  h = ex ? S.render.outH : src.height,
  c = document.createElement('canvas'),
  x = c.getContext('2d'),
  A = S.art,
  art = artOn();
 c.width = w;
 c.height = h;
 if (art) {
  /* the frame is dithered before the tone curve as well: an averaged (Good / Final) frame has no noise left, and the look's contrast (2 on Fog minimal) doubled its 8-bit steps into bands across the fog sky */
  const t = document.createElement('canvas');
  t.width = w;
  t.height = h;
  t.getContext('2d').drawImage(src, 0, 0, w, h);
  dither(t.getContext('2d'), w, h, w * 97 + h);
  src = t;
  x.filter = filt(true, w / (canvas.clientWidth || w));
 }
 x.drawImage(src, 0, 0, w, h);
 x.filter = 'none';
 if (art) {
  const L = (op, a, f) => {
   x.globalCompositeOperation = op;
   x.globalAlpha = a;
   f();
  };
  if (A.ca) {
   const k = A.ca * 1e-3,
    ch = (sc, m) => {
     const t = document.createElement('canvas');
     t.width = w;
     t.height = h;
     const y = t.getContext('2d');
     y.drawImage(c, 0, 0, w, h); /* unscaled underlay: the shrunk blue copy left a transparent border that multiply turned pure #00f, a blue/purple frame-edge fringe */
     y.drawImage(c, (w - w * sc) / 2, (h - h * sc) / 2, w * sc, h * sc);
     y.globalCompositeOperation = 'multiply';
     y.fillStyle = m;
     y.fillRect(0, 0, w, h);
     return t;
    },
    R_ = ch(1 + k, '#f00'),
    G_ = ch(1, '#0f0'),
    B_ = ch(1 - k, '#00f');
   x.globalCompositeOperation = 'copy';
   x.drawImage(R_, 0, 0);
   x.globalCompositeOperation = 'lighter';
   x.drawImage(G_, 0, 0);
   x.drawImage(B_, 0, 0);
  }
  const F = film(A);
  if (F.l) {
   L('screen', F.h, () => x.drawImage(lensMap(src, w, h), 0, 0, w, h)); // halation, then corners softened: a blurred copy masked by a radial ramp (as #soft)
   const t = document.createElement('canvas'),
    y = t.getContext('2d'),
    b = (1.2 * w) / (canvas.clientWidth || w);
   t.width = w;
   t.height = h;
   y.filter = `blur(${b}px)`;
   y.drawImage(c, 0, 0);
   y.filter = 'none';
   y.globalCompositeOperation = 'destination-in';
   y.drawImage(vigMap(w, h, true), 0, 0);
   L('source-over', Math.min(1, F.l), () => x.drawImage(t, 0, 0));
  }
  L('screen', 1, () => {
   x.fillStyle = liftRGB(A);
   x.fillRect(0, 0, w, h);
  });
  L('multiply', toneA(A), () => {
   x.fillStyle = toneHex(A);
   x.fillRect(0, 0, w, h);
  });
  L('multiply', A.paper, () => x.drawImage(paper, 0, 0, w, h));
  L('multiply', vigA(), () => x.drawImage(vigMap(w, h), 0, 0));
  if (F.g && !split) L('hard-light', F.g, () => x.drawImage(grainMap(c, w, h), 0, 0));
  L('source-over', 1, () => 0);
  if (!split) {
   /* last: +-1 level triangular dither. Every layer above is blended in 8 bit, and the rounding of the low-opacity ones (vignette, lift, tone) leaves one-level contour rings across a smooth fog sky; a level of noise hides them as film grain would */
   dither(x, w, h, w * 131 + h);
  }
 }
 if (ret) return c;
 const nm = `forest-studio-${new Date().toISOString().slice(0, 19).replace(/:/g, '-')}`,
  sv = (c, n) => c.toBlob(b => saveFile(nm + n + '.png', b), 'image/png');
 if (!split) return sv(c, '');
 const g = document.createElement('canvas'),
  y = g.getContext('2d'),
  a = art ? film(A).g : 0;
 g.width = w;
 g.height = h;
 y.fillStyle = '#808080';
 y.fillRect(0, 0, w, h);
 y.globalAlpha = a;
 if (a) y.drawImage(grainMap(c, w, h), 0, 0);
 sv(g, '-film-hardlight');
}
