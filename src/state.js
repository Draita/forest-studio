import { featSec } from './features.js';
import { animDef } from './anim.js';
import * as THREE from 'three/webgpu';
import { RANGE } from './graph/lib/legacyParams.js';
export { migrateState } from './graph/migrate.js';

// ---------- settings ----------
import { ART } from './art.js';
export { ART };
export const DEF = () => ({
 terrain: {
  hills: 1.5,
  drifts: 0.8,
  tex: 1,
  scale: 0.01,
  seed: 3,
  lake: false,
  lakeX: 0,
  lakeZ: -50,
  lakeR: 42,
  mirror: 0.7,
  ripples: 0.25,
  ice: 0.5,
  reeds: 150,
  sculpt: '',
  water: '',
  frozen: '',
  stream: false,
  streamN: 1,
  shape: 'none',
  shapeH: 25,
  shapeR: 120,
  shapeX: 0,
  shapeZ: 0,
  shapeA: 0,
  river: false,
  riverW: 8,
  riverIce: true,
  riverPath: [] /* drawn river centre line [[x, z], ...] (pen tool); empty = the procedural course */
 },
 /* the world graph (JSON string) once it was edited in the Node Graph panel, '' = the default world; history.js snapshots it with the rest of S, so sculpt, panel and graph share one undo */
 graph: '',
 sky: { top: '#dde4ea', bottom: '#f6f3ec', exponent: 1.5, intensity: 1 },
 sun: { elev: 18, azim: 210, intensity: 0.35, color: '#fff3e2' },
 clouds: { cover: 0, dark: 0.5, streak: 0, dir: 30 } /* clouds painted over the visible sky only (fog.js applyClouds); cover 0 = off */,
 fog: { on: true, density: 0.013, color: '#e3e8ee', glow: 1.7, height: 70, aniso: 0.6, falloff: 0.7, pockets: 8 },
 snowfall: { on: false, count: 8000, size: 0.006, area: 45, streak: 0.15, wind: 10, ...featSec('defaults', 'snowfall') },
 cam: { focal: 50, fStop: 8, focus: 15, af: true, blades: 6, aspect: '4:5', walk: false, eye: 1.6, shutter: 1 / 60, mbPrev: true },
 render: {
  samples: 256,
  bounces: 4,
  fogBounces: 2,
  res: 1,
  exposure: 1.6,
  tone: 'AgX',
  speed: 50,
  denoise: true,
  noise: 0,
  outW: 0,
  outH: 0,
  lod: true,
  draft: false,
  edAO: true,
  live: false,
  lq: { ssgi: true, ssr: true, planar: true, vol: true, bloom: true, sparkle: true, scale: 1, gi: true, froxel: true, dof: true, sharpen: true, contact: true, fogblur: true },
  filter: 0.5
 },
 art: { preset: 'Overcast photo', inEditor: false, glare: 0, ...ART['Overcast photo'] } /* glare: Live lamp bloom + star (live/pipe.js), 0 = off */,
 wind: { sway: 0, strength: 1, dir: 30, keys: 1 } /* raster tree sway: 0 = off (the path tracer always renders the static pose) */,
 nature: {
  amount: 1,
  ...featSec('defaults', 'nature'),
  reroll: 0
 }, // automatic life layer (see "nature details")
 world: { on: false, size: 10000, seed: 1, mtnH: 900, mtnScale: 1, erosion: 0.6, treeline: 1150, snowline: 1300, cover: 0.6, horizonH: 2800, lowCloud: 0.3, wx: null, wz: null } /* 10 km macro world (src/macro/world.js); wx, wz = window centre in macro coordinates, null = picked by the window placement */,
 shots: [],
 anim: animDef() // timeline: fps, duration, scene time and camera keys (see anim.js)
});
// plausible ranges for a misty winter photo, [min, max]: the sliders use them, old saves and presets are clamped into them on load.
// A key whose slider is a node param of the world graph (RANGE in graph/lib/legacyParams.js) takes its limits from that param; the numbers below are the fallback
const nodeLim = (sec, o, key = k => k) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, RANGE[sec]?.[key(k)]?.slice(0, 2) ?? v]));
export const LIM = {
 terrain: { hills: [0, 12], drifts: [0, 1.5], tex: [0.3, 1.3], scale: [0.004, 0.02], mirror: [0.3, 1], ripples: [0, 0.8], reeds: [0, 400], streamN: [1, 4], shapeH: [0, 80], shapeR: [30, 400], riverW: [4, 14] },
 sky: { exponent: [0.6, 3], intensity: [0.4, 2] },
 sun: { elev: [-4, 40], intensity: [0, 2] },
 clouds: { cover: [0, 1], dark: [0, 1], streak: [0, 1], dir: [0, 360] },
 fog: { density: [0.0001, 0.336], falloff: [0, 1], glow: [0.6, 2.2], height: [10, 150], aniso: [0.2, 0.85], pockets: [0, 12] },
 snowfall: { count: [500, 15000], size: [0.003, 0.015], area: [10, 100], streak: [0, 0.6], ...featSec('lim', 'snowfall') },
 cam: { focal: [14, 300], fStop: [1.4, 22], eye: [0.5, 2], blades: [5, 9], shutter: [0, 1 / 4] /* s; 0 = off, below 1/4000 is no visible blur */ },
 render: { bounces: [2, 12], fogBounces: [1, 6], filter: [0.3, 1], exposure: [0.4, 6.4], lq: { scale: [0.5, 1] } },
 art: { sepia: [0, 0.4], contrast: [0.8, 3], hiCon: [0.6, 3], pivot: [0.3, 0.85], bright: [0.8, 1.25], lift: [0, 0.15], tintAmt: [0, 0.4], grain: [0, 0.5], vignette: [0, 0.6], glare: [0, 1] }
};
for (const k of ['terrain', 'sky', 'fog']) LIM[k] = nodeLim(k, LIM[k]);
LIM.sun = nodeLim('sky', LIM.sun, k => 'sun' + k[0].toUpperCase() + k.slice(1));
LIM.snowfall = nodeLim('snowfall', LIM.snowfall);
LIM.wind = { sway: [0, 2], strength: [0, 3] };
LIM.world = { size: [2000, 10000], mtnH: [0, 1500], mtnScale: [0.5, 2], erosion: [0, 1], treeline: [600, 1600], snowline: [400, 1600], cover: [0, 1], horizonH: [0, 3500], lowCloud: [0, 1] };
LIM.nature = { amount: [0, 1], ...featSec('lim', 'nature') };
// colour pickers stay free, but the colour used is pulled toward its own grey past a chroma cap [cap, hue band °, cap outside the band]: tints, not neon
const CH = {
 sky: { top: [0.2, 180, 240, 0.08], bottom: [0.2, 180, 240, 0.08] },
 sun: { color: [0.4, 15, 60, 0.06] },
 fog: { color: [0.1] },
 art: { tint: [0.3] }
};
export const OLIM = {
  trees: { scale: [0.1, 1.6], vary: [0, 0.6], lean: [0, 12], twigs: [0.6, 2], branches: [0.5, 3] },
  group: { scale: [0.85, 1.15] },
  scatter: { scale: [0.3, 2] },
  prop: { scale: [0.5, 1.6] },
  building: { floors: [0, 5], pitch: [0, 80], party: [0, 15] },
  trail: { stride: [0.3, 1], wander: [0, 0.6] },
  birds: { count: [1, 300], spread: [2, 300], alt: [5, 300], t: [0, 300], follow: [0, 1], pace: [0.5, 2] },
  fence: { height: [0.6, 2], spacing: [1.5, 6] },
  town: { radius: [30, 400], cells: [6, 300], gates: [1, 8], lanes: [0, 1], streetW: [3, 12] }
 },
 OCH = { trees: { bark: [0.25], leaf: [0.35] }, scatter: { color: [0.25] }, trail: { color: [0.12] } };
const tame = (hex, c, h0 = 0, h1 = 360, c2 = c) => {
 if (typeof hex !== 'string') return hex;
 const C = new THREE.Color(hex),
  v = C.getRGB({}, THREE.SRGBColorSpace),
  h = C.getHSL({}, THREE.SRGBColorSpace).h * 360,
  m = h >= h0 && h <= h1 ? c : c2,
  ch = Math.max(v.r, v.g, v.b) - Math.min(v.r, v.g, v.b);
 if (ch <= m) return hex;
 const y = v.r * 0.2126 + v.g * 0.7152 + v.b * 0.0722,
  k = m / ch;
 return '#' + C.setRGB(...[v.r, v.g, v.b].map(x => y + (x - y) * k), THREE.SRGBColorSpace).getHexString();
};
const clampTo = (o, L, C, lo = {}) => {
 for (const p in L) if (typeof o[p] === 'number') o[p] = Math.min(L[p][1], Math.max(lo[p] ?? L[p][0], o[p]));
 for (const p in C) if (o[p] != null) o[p] = tame(o[p], ...C[p]);
};
export const grainMin = () => 0; // grain can go to 0 on every look
export const clampS = (...ks) =>
 ks.forEach(k => {
  if (!S[k]) return;
  clampTo(S[k], LIM[k] ?? {}, CH[k] ?? {}, k === 'art' ? { grain: grainMin() } : {});
  if (k === 'terrain') S.terrain.riverPath = (Array.isArray(S.terrain.riverPath) ? S.terrain.riverPath : []).filter(p => p?.length > 1 && isFinite(p[0]) && isFinite(p[1])).slice(0, 200);
 });
export const tameP = (kind, p) => clampTo(p, OLIM[kind] ?? {}, OCH[kind] ?? {});
export let S = DEF();
// shutter dropdown: photo stops, plus the film's 180 degree shutter (half the frame time at the timeline fps). `SHUTTER.v` is the label of S.cam.shutter, set it to change it
export const A180 = '180° (animation)',
 SHUTTERS = ['Off', ...[4000, 2000, 1000, 500, 250, 125, 60, 30, 15, 8, 4].map(d => '1/' + d), A180],
 SHUTTER = {
  get v() {
   const s = S.cam.shutter,
    d = Math.round(1 / s);
   return !(s > 0) ? 'Off' : SHUTTERS.includes('1/' + d) && Math.abs(1 / d - s) < 1e-6 ? '1/' + d : Math.abs(s - 1 / (2 * S.anim.fps)) < 1e-6 ? A180 : '1/' + d;
  },
  set v(l) {
   S.cam.shutter = l === 'Off' ? 0 : l === A180 ? 1 / (2 * S.anim.fps) : 1 / +l.slice(2);
  }
 };
