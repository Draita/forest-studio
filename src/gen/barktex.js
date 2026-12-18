import * as THREE from 'three/webgpu';
import { TWIG, SCAN, SCANA, RY, HGT } from './trees.js';
import { loadBark } from './barkrelief.js';
import { normTex, whiteBark, AS } from '../lib/tex.js';
import { sstep } from '../lib/util.js';
import { cvs } from '../lib/dom.js';
import { boot } from '../ui/boot.js';

const TWT = {};
export const twigTex = (sp, sn) =>
  TWIG[sp] &&
  (TWT[TWIG[sp].f ?? sp] ??= (() => {
   const n = TWIG[sp].f ?? sp.toLowerCase(),
    L = (f, srgb) => {
     const t = new THREE.TextureLoader().load(`${AS}textures/${n}_twigs_${f}.${f === '2k' ? 'webp' : 'jpg'}`);
     t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
     t.anisotropy = 8;
     return t;
    };
   return new THREE.MeshStandardMaterial({
    vertexColors: true,
    map: L('2k', 1),
    normalMap: L('nor_gl_2k'),
    alphaTest: 0.5,
    side: THREE.DoubleSide,
    roughness: 0.9
   });
  })());
export async function loadBarkTextures() {
 boot('Loading textures…');
await Promise.all(
 Object.keys(SCANA).map(async sp => {
  try {
   const im = await new THREE.ImageLoader().loadAsync(`${AS}textures/${SCAN[sp]}_armB_128.webp`),
    w = 128,
    h = 256,
    c = cvs(w, h),
    x = c.getContext('2d');
   x.drawImage(im, 0, 0, w, h);
   const d = x.getImageData(0, 0, w, h).data,
    ry = RY[sp] ?? 0.7;
   HGT[sp] = (u, v) => d[(((h - 1 - ((((v * ry) % 1) + 1) % 1) * h) | 0) * w + (((((u % 1) + 1) % 1) * w) | 0)) * 4 + 2] / 255;
  } catch (e) {
   console.warn('bark height', sp, e);
  }
 })
);
await Promise.all([[['Oak', 'Ash'], 'bark_brown_02_disp_1k.webp'], ['Pine', 'pine_bark_disp_1k.webp']].map(([sp, f, lum]) => loadBark(sp, `${AS}textures/${f}`, lum).catch(e => console.warn('bark relief', sp, e))));
}
export const BARK = {},
 barkTex = sp =>
  (BARK[sp] ??=
   sp === 'Aspen' || sp === 'Birch'
    ? whiteBark()
    : (() => {
       const [f, k, s, tint] = {
        Oak: [(n, u, v) => sstep(0.05, 0.4, Math.abs(n(8, 1.5))) * (0.7 + 0.3 * sstep(0.1, 0.4, Math.abs(n(4, 9)))) + 0.1 * n(40, 15), 7, 1.6, [1, 0.97, 0.93]],
        Aspen: [(n, u, v) => 0.55 + 0.12 * n(3, 2) + 0.06 * n(16, 6) - 0.55 * sstep(0.55, 0.8, n(5, 70)), 3, 0.7, [1, 1, 0.98]],
        Beech: [(n, u, v) => 0.58 + 0.1 * n(3, 2) + 0.05 * n(18, 7) - 0.2 * sstep(0.6, 0.8, n(4, 30)), 2, 0.5, [1, 1, 1.03]],
        Hornbeam: [(n, u, v) => 0.5 + 0.18 * n(12, 1.2) + 0.06 * n(36, 9), 3, 0.7, [1, 1, 1.02]],
        Pine: [(n, u, v) => 0.15 + 0.7 * sstep(0.15, 0.35, Math.abs(n(5, 2))) * sstep(0.1, 0.3, Math.abs(n(3, 6))) + 0.15 * n(40, 20), 6, 1.5, [1, 0.88, 0.8]]
       }[sp] ?? [(n, u, v) => 0.6 * (1 - Math.abs(n(9, 2))) ** 2 + 0.25 * Math.abs(n(22, 7)) + 0.15 * n(60, 18), 7, 1.5, [1, 1, 0.97]];
       // after Infinigen (Princeton, BSD-3) shader_bark: dark ramp (~.02 -> .22 linear, i.e. ~1:11) and a very sharp .627 -> .63 ramp on fine 16-detail noise: near-black fissures, cut deep into the height
       const fz = { Beech: 0.3, Hornbeam: 0.45, Aspen: 0.5 }[sp] ?? 1,
        CR = new Float32Array(512 * 512);
       let qi = 0;
       const N = 512,
        nt = normTex(
         N,
         (n, u, v) => {
          let a = 0,
           w = 1,
           W = 0;
          for (let o = 0; o < 4; o++, w *= 0.62) ((a += n(20 << o, 4 << o) * w), (W += w));
          const cr = (CR[qi++] = sstep(0.627, 0.63, 0.5 + (0.9 * a) / W) * fz);
          return f(n, u, v) - 0.55 * cr;
         },
         k * 1.15
        ),
        h = nt.userData.h,
        c = cvs(N),
        x = c.getContext('2d'),
        id = x.createImageData(N, N);
       for (let q = 0; q < N * N; q++) {
        const hq = Math.min(1, Math.max(0, h[q] + 0.55 * CR[q])),
         m = (0.1 + 0.95 * hq ** 1.2) * (1 - 0.88 * CR[q]);
        id.data.set([...tint.map((t, d) => Math.min(255, m * (d ? t ** (1 - 0.6 * hq) * (1 - [0, 0.12, 0.3][d] * (1 - hq)) : 1) * 255) | 0), 255], q * 4);
       } // darker values run warmer/browner, as the ramp
       x.putImageData(id, 0, 0);
       const t = new THREE.CanvasTexture(c);
       t.wrapS = t.wrapT = THREE.RepeatWrapping;
       t.colorSpace = THREE.NoColorSpace;
       nt.repeat.set(2, 1.5);
       t.repeat.set(2, 1.5);
       return { n: nt, c: t, s }; // linear: a plain multiplier on the bark colour
      })());
