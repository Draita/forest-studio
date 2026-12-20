/*
 * concreteTex - procedural precast concrete for the modern walls (propmats.js keys 'cpanel' = wall panels, 'concrete' = trims / slabs / sills).
 * One tile of the panel set is `tile` metres (default 8.4 x 3.4 = four 2.1 m panels over one storey): grooved panel joints, a tone per panel, rain streaks
 * running down from the joints, soot along the vertical joints, tie holes, bug holes and fine grain; the same heights drive the normal map.
 * All numbers come from modernLook.json `concrete` (seeded, tileable: value noise wraps, the joints sit on the tile edge). Row 0 of the canvas = panel top (v = 1).
 */
import * as THREE from 'three/webgpu';
import { mul } from '../lib/util.js';

const smooth = (a, b, x) => {
 const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
 return t * t * (3 - 2 * t);
};
/* tileable value noise on a px x py lattice, bilinear with smoothstep */
const lattice = (rnd, px, py) => {
 const g = new Float32Array(px * py);
 for (let i = 0; i < g.length; i++) g[i] = rnd();
 return (x, y) => {
  const fx = (((x % px) + px) % px), fy = (((y % py) + py) % py);
  const x0 = Math.floor(fx), y0 = Math.floor(fy);
  const x1 = (x0 + 1) % px, y1 = (y0 + 1) % py;
  const tx = fx - x0, ty = fy - y0;
  const sx = tx * tx * (3 - 2 * tx), sy = ty * ty * (3 - 2 * ty);
  const a = g[y0 * px + x0] + (g[y0 * px + x1] - g[y0 * px + x0]) * sx;
  const b = g[y1 * px + x0] + (g[y1 * px + x1] - g[y1 * px + x0]) * sx;
  return a + (b - a) * sy;
 };
};

export function concreteSet(C, kind) {
 const P = kind === 'panel';
 const [TW, TH] = P ? C.tile : C.flat.tile;
 const PW = P ? C.px : C.flat.px;
 const PH = Math.round((PW * TH) / TW);
 const ppm = PW / TW;
 const rnd = mul(P ? C.seed : C.seed + 7);
 const A = new Float32Array(PW * PH).fill(1);
 const H = new Float32Array(PW * PH);
 /* noise layers: grain scales in metres -> lattice cells (every lattice divides the tile) */
 const octs = C.noise.map(([m, amp]) => {
  const px = Math.max(2, Math.round(TW / m)), py = Math.max(2, Math.round(TH / m));
  return { f: lattice(rnd, px, py), cx: px / TW, cy: py / TH, amp };
 });
 for (let j = 0; j < PH; j++) {
  const my = j / ppm;
  for (let i = 0; i < PW; i++) {
   const mx = i / ppm;
   let a = 0;
   for (const o of octs) a += (o.f(mx * o.cx, my * o.cy) - 0.5) * o.amp;
   const q = j * PW + i;
   A[q] = 1 + a + (rnd() - 0.5) * C.grain;
   H[q] = a * 0.8 + (rnd() - 0.5) * C.grain * 0.7;
  }
 }
 const px2 = (m) => Math.round(m * ppm);
 const wrapX = (x) => ((x % PW) + PW) % PW, wrapY = (y) => ((y % PH) + PH) % PH;
 /* dab a soft round dot (radius metres) into albedo (multiplier) and height */
 const dab = (cx, cy, r, dk, dh) => {
  const rp = Math.max(1, r * ppm);
  for (let y = -Math.ceil(rp); y <= Math.ceil(rp); y++)
   for (let x = -Math.ceil(rp); x <= Math.ceil(rp); x++) {
    const d = Math.hypot(x, y) / rp;
    if (d >= 1) continue;
    const f = 1 - d * d;
    const q = wrapY(Math.round(cy) + y) * PW + wrapX(Math.round(cx) + x);
    A[q] *= 1 - dk * f;
    H[q] -= dh * f;
   }
 };
 if (P) {
  const n = C.panels, pw = TW / n;
  /* tone per panel, a gentle vertical gradient (damper and darker at the foot) */
  const tone = [...Array(n)].map(() => 1 + (rnd() - 0.5) * 2 * C.panelVar);
  const wob = [...Array(n)].map(() => (rnd() - 0.5) * 2 * C.panelGrad);
  for (let j = 0; j < PH; j++) {
   const t = j / PH;
   for (let i = 0; i < PW; i++) {
    const k = Math.min(n - 1, Math.floor(i / (pw * ppm)));
    A[j * PW + i] *= tone[k] * (1 - C.foot * smooth(0.55, 1, t) + wob[k] * (t - 0.5));
   }
  }
  /* rain streaks run down from the joint above each panel: thin dark ribbons that fade with length */
  for (let s = 0; s < C.streaks.count; s++) {
   const cx = rnd() * PW;
   const w = (C.streaks.w[0] + rnd() * (C.streaks.w[1] - C.streaks.w[0])) * ppm;
   const len = (C.streaks.len[0] + rnd() ** 1.5 * (C.streaks.len[1] - C.streaks.len[0])) * ppm;
   const top = rnd() < 0.7 ? 0 : rnd() * PH;
   const k = C.streaks.k * (0.3 + rnd() * 0.7);
   for (let y = 0; y < len; y++) {
    const fade = (1 - y / len) ** 0.8;
    const j = wrapY(Math.round(top + y));
    for (let x = -Math.ceil(w); x <= Math.ceil(w); x++) {
     const e = Math.abs(x) / w;
     if (e >= 1) continue;
     const q = j * PW + wrapX(Math.round(cx) + x);
     const f = k * fade * (1 - e * e) * (0.7 + 0.3 * Math.sin(y * 0.13 + s));
     A[q] *= 1 - f;
    }
   }
  }
  /* general damp / soot gradient under every horizontal joint (the lip throws water down the face) */
  const dl = px2(C.dripH);
  for (let j = 0; j < dl; j++) {
   const f = C.drip * (1 - j / dl) ** 2;
   for (let i = 0; i < PW; i++) A[j * PW + i] *= 1 - f;
  }
  /* joints: grooves (vertical every panel, horizontal on the tile edge) with a dark core and soft shoulders; soot ribbons beside the vertical ones */
  const jw = (C.joint.w * ppm) / 2;
  for (let k = 0; k < n; k++) {
   const cx = k * pw * ppm;
   for (let j = 0; j < PH; j++) {
    const run = 0.6 + 0.4 * Math.sin(j * 0.021 + k * 2.3);
    for (let x = -Math.ceil(jw * 5); x <= Math.ceil(jw * 5); x++) {
     const d = Math.abs(x) / jw;
     const q = j * PW + wrapX(Math.round(cx) + x);
     A[q] *= 1 - C.joint.k * Math.exp(-d * d * 0.9) - C.joint.soot * run * Math.exp(-d * d * 0.05) * 0.5;
     H[q] -= Math.exp(-d * d * 0.9) * 1.0;
    }
   }
  }
  for (let i = 0; i < PW; i++)
   for (let y = -Math.ceil(jw * 5); y <= Math.ceil(jw * 5); y++) {
    const d = Math.abs(y) / jw;
    const q = wrapY(y) * PW + i;
    A[q] *= 1 - C.joint.k * Math.exp(-d * d * 0.9) - C.joint.soot * Math.exp(-d * d * 0.05) * 0.5;
    H[q] -= Math.exp(-d * d * 0.9) * 1.0;
   }
  /* formwork tie holes: a regular grid inside each panel */
  if (C.ties) {
   for (let k = 0; k < n; k++)
    for (const gx of C.ties.x)
     for (const gy of C.ties.y) dab((k * pw + gx * pw) * ppm, gy * TH * ppm, C.ties.r, C.ties.k, 0.9);
  }
 }
 /* bug holes / pores, scattered; tone chips */
 const area = TW * TH;
 for (let s = 0; s < C.pores.perM2 * area; s++) dab(rnd() * PW, rnd() * PH, C.pores.r[0] + rnd() * (C.pores.r[1] - C.pores.r[0]), C.pores.k * (0.4 + rnd() * 0.6), 0.5);
 /* canvas out */
 const cv = Object.assign(document.createElement('canvas'), { width: PW, height: PH });
 const x = cv.getContext('2d');
 const id = x.createImageData(PW, PH);
 for (let q = 0; q < PW * PH; q++) {
  const v = Math.max(0, Math.min(255, A[q] * C.mean * 255));
  id.data[q * 4] = v;
  id.data[q * 4 + 1] = v * 0.995;
  id.data[q * 4 + 2] = v * 0.985;
  id.data[q * 4 + 3] = 255;
 }
 x.putImageData(id, 0, 0);
 const nc = Object.assign(document.createElement('canvas'), { width: PW, height: PH });
 const nx = nc.getContext('2d');
 const nd = nx.createImageData(PW, PH);
 const k = C.normal;
 for (let j = 0; j < PH; j++)
  for (let i = 0; i < PW; i++) {
   const h = (a, b) => H[wrapY(b) * PW + wrapX(a)];
   const dx = (h(i - 1, j) - h(i + 1, j)) * k;
   const dy = (h(i, j - 1) - h(i, j + 1)) * -k;
   const l = Math.hypot(dx, dy, 1);
   const o = (j * PW + i) * 4;
   nd.data[o] = (dx / l * 0.5 + 0.5) * 255;
   nd.data[o + 1] = (dy / l * 0.5 + 0.5) * 255;
   nd.data[o + 2] = (1 / l * 0.5 + 0.5) * 255;
   nd.data[o + 3] = 255;
  }
 nx.putImageData(nd, 0, 0);
 const set = (c, srgb) => {
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(1 / TW, 1 / TH);
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.anisotropy = 8;
  return t;
 };
 return { map: set(cv, true), normalMap: set(nc, false), normalScale: new THREE.Vector2(C.normalScale, C.normalScale), roughness: C.rough, metalness: 0 };
}
