// ---------- film: the art grade over the canvas (tone curve, lift, toning, halation, vignette, paper and grain), the OIDN denoiser hookup, grain refresh, and compose (the saved frame with the look baked in) ----------
import { cvs } from './lib/dom.js';
import * as THREE from 'three/webgpu';
import { OIDNDenoiser } from 'gpt/webgpu/denoise/OIDNDenoiser.js';
import { initUNetFromURL } from 'oidn-webgpu';
import { createNoise2D } from 'simplex-noise';
import { mul } from './lib/util.js';
import { S, clampS, grainMin } from './state.js';
import { $, fail } from './ui/boot.js';
import { canvas } from './view.js';
import { mode, grainC, pt, saveFile } from './main.js';

// mono keeps ~12% chroma: warm reeds and blue-grey ice still read through a b&w grade
const filt = (blur = true) => {
 const a = S.art;
 return `grayscale(${a.mono * 0.88}) sepia(${a.sepia}) url(#fsGrade)${blur && a.soft && mode === 'render' ? ` blur(${a.soft}px)` : ''}`;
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
fsvg.innerHTML = `<filter id="fsGrade" color-interpolation-filters="sRGB"><feComponentTransfer><feFuncR type="table"/><feFuncG type="table"/><feFuncB type="table"/></feComponentTransfer></filter>
<filter id="fsCA" x="0" y="0" width="1" height="1" color-interpolation-filters="sRGB"><feImage href="${caMap.toDataURL()}" preserveAspectRatio="none" result="m"/>${cm('1 0 0 0 0 0 0 0 0 0 0 0 0 0 0', 'cr')}${cm('0 0 0 0 0 0 1 0 0 0 0 0 0 0 0', 'cg')}${cm('0 0 0 0 0 0 0 0 0 0 0 0 1 0 0', 'cb')}${dm('cr', 'r')}${dm('cb', 'b')}
<feComposite in="r" in2="cg" operator="arithmetic" k2="1" k3="1" result="rg"/><feComposite in="b" in2="cb" operator="over" result="b2"/><feComposite in="rg" in2="b2" operator="arithmetic" k2="1" k3="1"/></filter>`; /* b over the unshifted cb: blue sampled outward past the edge was transparent, a yellow/purple edge strip */
const gradeCurve = a => {
 const c = a.contrast,
  b = a.bright,
  hi = (0.5 * c + 0.5) * b,
  lo = (0.5 - 0.5 * c) * b,
  K = 0.75,
  k0 = 0.1;
 const f = u =>
  u > K && hi > 1
   ? K + (u - K) / (1 + ((u - K) * (hi - 1)) / ((1 - K) * (hi - K)))
   : u < k0 && lo < 0
     ? k0 - (k0 - u) / (1 + ((k0 - u) * -lo) / (k0 * (k0 - lo)))
     : Math.min(1, Math.max(0, u));
 const v = Array.from({ length: 65 }, (_, i) => f(((i / 64 - 0.5) * c + 0.5) * b).toFixed(4)).join(' ');
 fsvg.querySelectorAll('#fsGrade feComponentTransfer > *').forEach(e => e.setAttribute('tableValues', v));
};
// lift colour: screen-blending a cool colour raises the shadows toward blue (overcast skylight) and leaves the highlights alone.
// lift = black level in display (sRGB) units: .03 -> 3% (as linear it was decoded to ~19% grey, so nothing in a render could go darker than mid-grey)
const liftRGB = a => {
 const c = new THREE.Color(a.liftTint ?? '#ffffff').getRGB({}, THREE.SRGBColorSpace);
 return `rgb(${[c.r, c.g, c.b].map(v => v * a.lift * 255).join()})`;
};
// film + lens: a faint lens (halation on bright fog, soft corners) on every look but 'Clean'; the vignette slider strengthens it. Grain can go to 0 on every look (grainMin)
const film = a => {
 const l = a.preset === 'Clean' ? 0 : 0.6 + a.vignette;
 return { g: a.grain, l, h: 0.16 * l * (a.preset === 'Overcast photo' ? 0.5 : 1) };
}; // h = halation strength, half on the overcast look (no bright sources to bloom)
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
export const VIG = Array.from({ length: 9 }, (_, i) => [i / 8, Math.round(255 * Math.cos(Math.atan((i / 8) * 1.1)) ** 4)]);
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
  on = mode === 'render' || a.inEditor;
 gradeCurve(a);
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
 $('paper').style.backgroundImage = `url(${paper.toDataURL('image/jpeg', 0.9)})`;
}

const OIDNW = 'https://cdn.jsdelivr.net/npm/oidn-weights@2.3.0-1/';
let denoiser = null;
function grainMap(src, w, h, out = document.createElement('canvas')) {
 const s = 4,
  sw = Math.max(1, (w / s) | 0),
  sh = Math.max(1, (h / s) | 0),
  lc = cvs(sw, sh),
  lx = lc.getContext('2d', { willReadFrequently: true });
 lx.drawImage(src, 0, 0, sw, sh);
 const L = lx.getImageData(0, 0, sw, sh).data;
 out.width = w;
 out.height = h;
 const x = out.getContext('2d'),
  id = x.createImageData(w, h),
  d = id.data,
  r = mul(w * 7919 + h),
  cw = (w >> 1) + 1,
  co = Float32Array.from({ length: cw * ((h >> 1) + 1) }, () => r() + r() - 1);
 for (let j = 0; j < h; j++)
  for (let i = 0; i < w; i++) {
   const q = (Math.min(sh - 1, (j / s) | 0) * sw + Math.min(sw - 1, (i / s) | 0)) * 4,
    l = (L[q] * 0.2126 + L[q + 1] * 0.7152 + L[q + 2] * 0.0722) / 255;
   const g = (r() + r() + r() - 1.5) * 0.9 + co[(j >> 1) * cw + (i >> 1)] * 0.12,
    v = 128 + g * 120 * (0.08 + 0.92 * Math.min(1, 3.5 * l * (1 - l) ** 1.5)),
    o = (j * w + i) * 4;
   d[o] = d[o + 1] = d[o + 2] = v;
   d[o + 3] = 255;
  }
 x.putImageData(id, 0, 0);
 return out;
}
// grain peaks in the mid-tones and nearly vanishes in bright fog and snow, as on real film (speckle over pale mist reads as render noise)
// grain + halation are rebuilt from the shown frame every 1.5 s, so they sit on top of the denoised image (luminance-only grain, 1 grain ≈ 1 px up to 2400 px)
let gT = -1e9;
export const grainTick = t => {
 const F = film(S.art);
 if (!(F.g || F.l) || !(mode === 'render' || S.art.inEditor) || t - gT < 1500) return;
 gT = t;
 const k = Math.min(1, 2400 / Math.max(canvas.width, canvas.height));
 if (F.g) grainMap(canvas, (canvas.width * k) | 0, (canvas.height * k) | 0, $('grain'));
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
export function compose(src, ret) {
 const ex = mode === 'render' && S.render.outW,
  w = ex ? S.render.outW : src.width,
  h = ex ? S.render.outH : src.height,
  c = document.createElement('canvas'),
  x = c.getContext('2d'),
  A = S.art,
  art = mode === 'render' || A.inEditor;
 c.width = w;
 c.height = h;
 if (art) x.filter = filt();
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
    b = (1.2 * w) / (canvas.clientWidth || w),
    gr = y.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, Math.hypot(w, h) / 2);
   t.width = w;
   t.height = h;
   y.filter = `blur(${b}px)`;
   y.drawImage(c, 0, 0);
   y.filter = 'none';
   gr.addColorStop(0.55, '#0000');
   gr.addColorStop(1, '#000');
   y.globalCompositeOperation = 'destination-in';
   y.fillStyle = gr;
   y.fillRect(0, 0, w, h);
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
  L('overlay', F.g, () => x.drawImage(grainMap(c, w, h), 0, 0));
  L('multiply', vigA(), () => {
   const g = x.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, Math.hypot(w, h) / 2);
   VIG.forEach(([t, v]) => g.addColorStop(t, `rgb(${v},${v},${v})`));
   x.fillStyle = g;
   x.fillRect(0, 0, w, h);
  });
 }
 if (ret) return c;
 c.toBlob(b => saveFile(`forest-studio-${new Date().toISOString().slice(0, 19).replace(/:/g, '-')}.png`, b), 'image/png');
}
