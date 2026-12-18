import * as THREE from 'three/webgpu';
import { cvs } from './lib/dom.js';
import { mul, sstep } from './lib/util.js';
import { scene, objs } from './view.js';
import { S } from './state.js';
import { PRESETS } from './gen/trees.js';
import { H, Ht, N1, SC, bumpN, carve, setScKey, scEnc } from './terrainField.js';
import { LK } from './water.js';
import { commit } from './history.js';
import { gpActive, gpDab, gpEnd, gpRelease } from './graph/ui/viewportDraw.js';
import { tool, sel, mode, live, curTool, B, br, ER, begin, select, outline, build, addObj, del, dirty, terrain, EV, drawElev, preview, V3, ground, smooth, KIND, brush, tools, brushLook } from './main.js';
// brush presets, paint / sculpt strokes and the lake-mask tint, moved out of main.js; main hooks in through init(ctx)
let X = {};
const setLine = (...a) => X.setLine(...a),
 loc = (...a) => X.loc(...a),
 wellPump = () => X.wellPump();
let evT = 0,
 lkC,
 lkTex,
 lkTint;
export let BRUSHES0;
const LAKEB0 = [
 ['Pond', 'water', 5, 60],
 ['Lake', 'water', 16, 50],
 ['Frozen pond', 'water', 6, 60, 1, 100, 45],
 ['Ice sheet', 'ice', 14, 40, 0, 100, 10],
 ['Snowy ice', 'ice', 12, 30, 0, 100, 85],
 ['Broken ice', 'ice', 10, 20, 0, 55, 20],
 ['Open water hole', 'ice', 3, 40, 0, 0, 0],
 ['Erase water', 'erase', 8, 70]
].map(([name, mode, size, hard, fr = 0, ice = 100, snow = 30]) => ({ name, kind: 'lake', mode, size, hard, frozen: !!fr, ice, snow })); // lake & ice brush presets
export function init(ctx) {
 X = ctx;
BRUSHES0 = [
 { name: 'Dense stand', kind: 'trees', species: 'Aspen Large', size: 10, spacing: 2.6, hard: 60, scale: 1, vary: 0.3 },
 { name: 'Open woodland', kind: 'trees', species: 'Ash Large', size: 18, spacing: 7, hard: 30, scale: 1, vary: 0.3 },
 { name: 'Tree line', kind: 'trees', species: 'Ash Medium', size: 5, spacing: 3, hard: 80, scale: 1, vary: 0.25 },
 { name: 'Lone trees', kind: 'trees', species: 'Oak Medium', size: 3, spacing: 25, hard: 100, scale: 1, vary: 0.2 },
 { name: 'Saplings', kind: 'trees', species: 'Aspen Small', size: 6, spacing: 1.6, hard: 40, scale: 0.8, vary: 0.4 },
 { name: 'Pine wood', kind: 'trees', species: 'Pine Medium', size: 12, spacing: 3.2, hard: 50, scale: 1, vary: 0.4 },
 { name: 'Dry grass', kind: 'scatter', type: 'dry grass', size: 4, spacing: 0.5, hard: 30, scale: 1 },
 { name: 'Reeds', kind: 'scatter', type: 'reeds', size: 3, spacing: 0.35, hard: 50, scale: 1 },
 { name: 'Branches', kind: 'scatter', type: 'branches', size: 6, spacing: 1.2, hard: 20, scale: 1 },
 { name: 'Rocks', kind: 'scatter', type: 'rocks', size: 5, spacing: 2, hard: 40, scale: 1 },
 { name: 'Winter ground', kind: 'scatter', type: 'dry grass', size: 10, spacing: 2.2, hard: 15, scale: 0.8 },
 { name: 'Single tree', kind: 'place', obj: 'trees', p: { preset: 'Ash Medium' } },
 { name: 'Big oak', kind: 'place', obj: 'trees', p: { preset: 'Oak Large', scale: 1.1 } },
 { name: 'Young aspen', kind: 'place', obj: 'trees', p: { preset: 'Aspen Small', scale: 0.8 } },
 { name: 'Pine', kind: 'place', obj: 'trees', p: { preset: 'Pine Medium' } },
 { name: 'Twisted tree', kind: 'place', obj: 'trees', p: { preset: 'Gnarled Medium' } },
 { name: 'Windswept tree', kind: 'place', obj: 'trees', p: { preset: 'Windswept Medium' } },
 { name: 'Grove', kind: 'place', obj: 'trees', p: { count: 25, width: 80, depth: 20 } },
 { name: 'Small copse', kind: 'place', obj: 'trees', p: { preset: 'Aspen Large', count: 8, width: 15, depth: 10 } },
 { name: 'Perched crows', kind: 'place', obj: 'birds', p: { kind: 'perched', count: 4 } },
 { name: 'Bird flock', kind: 'place', obj: 'birds', p: { kind: 'flying', count: 14, spread: 18, alt: 40 } },
 { name: 'Grass patch', kind: 'place', obj: 'scatter', p: {} },
 { name: 'Reed bed', kind: 'place', obj: 'scatter', p: { type: 'reeds', count: 500, width: 12, depth: 6 } },
 { name: 'Tall meadow', kind: 'place', obj: 'scatter', p: { type: 'dry grass', count: 1500, width: 20, depth: 10, scale: 2, snow: 0.2 } },
 { name: 'Rock pile', kind: 'place', obj: 'scatter', p: { type: 'rocks', count: 40, width: 6, depth: 6 } },
 { name: 'Stone ring', kind: 'place', obj: 'scatter', p: { type: 'rocks', pattern: 'ring', count: 12, width: 9, depth: 9, scale: 2, snow: 0 } },
 { name: 'Breakwater', kind: 'place', obj: 'scatter', p: { type: 'rocks', pattern: 'line', count: 60, width: 40, depth: 3, scale: 2, snow: 0 } },
 { name: 'Walking man', kind: 'place', obj: 'person', p: { who: 'man', pose: 'walk' }, rot: Math.PI },
 { name: 'Standing woman', kind: 'place', obj: 'person', p: { who: 'woman', pose: 'stand' }, rot: Math.PI },
 { name: 'Child', kind: 'place', obj: 'person', p: { who: 'child', pose: 'stand' }, rot: Math.PI },
 { name: 'Fallen log', kind: 'place', obj: 'prop', p: { type: 'fallen log' } },
 { name: 'Tree stump', kind: 'place', obj: 'prop', p: { type: 'tree stump' } },
 { name: 'Woodpile', kind: 'place', obj: 'prop', p: { type: 'woodpile' } },
 { name: 'Bench', kind: 'place', obj: 'prop', p: { type: 'bench' } },
 { name: 'Rail fence', kind: 'place', obj: 'prop', p: { type: 'split-rail fence' } },
 { name: 'Wire fence', kind: 'place', obj: 'prop', p: { type: 'wire fence' } },
 { name: 'Signpost', kind: 'place', obj: 'prop', p: { type: 'signpost' } },
 { name: 'Lamp post', kind: 'place', obj: 'prop', p: { type: 'lamp post' } },
 { name: 'Old town streets', kind: 'place', obj: 'streets', p: { era: 'old' } },
 { name: 'Modern streets', kind: 'place', obj: 'streets', p: { era: 'modern' } },
 { name: 'Old house', kind: 'place', obj: 'building', p: { style: 'plasterTown' } },
 { name: 'Half-timber', kind: 'place', obj: 'building', p: { style: 'halfTimber' } },
 { name: 'Church', kind: 'place', obj: 'building', p: { style: 'church' } },
 { name: 'Hunting hut', kind: 'place', obj: 'prop', p: { type: 'hunting hut' } },
 { name: 'Sled', kind: 'place', obj: 'prop', p: { type: 'sled' } },
 { name: 'Boulder', kind: 'place', obj: 'prop', p: { type: 'boulder' } },
 { name: 'Outcrop', kind: 'place', obj: 'prop', p: { type: 'outcrop' } },
 { name: 'Cairn', kind: 'place', obj: 'prop', p: { type: 'cairn' } },
 { name: 'Rock spire', kind: 'place', obj: 'prop', p: { type: 'spire' } },
 { name: 'Jetty', kind: 'place', obj: 'prop', p: { type: 'jetty' } },
 { name: 'Bird feeder', kind: 'place', obj: 'prop', p: { type: 'bird feeder' } },
 { name: 'Snowman', kind: 'place', obj: 'prop', p: { type: 'snowman' } },
 { name: 'Broken branch', kind: 'place', obj: 'prop', p: { type: 'broken branch' } },
 { name: 'Old town', kind: 'place', obj: 'town', p: {} },
 { name: 'Soft hill', kind: 'sculpt', mode: 'raise', size: 30, hard: 10, strength: 40 },
 { name: 'Ridge', kind: 'sculpt', mode: 'raise', size: 10, hard: 50, strength: 60 },
 { name: 'Dip', kind: 'sculpt', mode: 'lower', size: 18, hard: 20, strength: 40 },
 { name: 'Smooth', kind: 'sculpt', mode: 'smooth', size: 15, hard: 30, strength: 60 },
 { name: 'Flatten', kind: 'sculpt', mode: 'flatten', size: 12, hard: 60, strength: 60 },
 ...LAKEB0
]
 .map(b => (b.obj === 'figure' ? { ...b, obj: 'person', p: { who: 'man', pose: b.p?.pose === 'stand' ? 'stand' : 'walk' } } : b))
 .map(b =>
  b.kind === 'place'
   ? {
      ...b,
      p: {
       ...KIND[b.obj].p,
       ...b.p,
       ...(b.obj === 'trees' && { preset: PRESETS.includes(b.p.preset ?? KIND.trees.p.preset) ? (b.p.preset ?? KIND.trees.p.preset) : PRESETS[0] })
      }
     }
   : b.kind === 'sculpt' || b.kind === 'lake'
     ? b
     : {
        flow: 14,
        ...Object.fromEntries(
         (b.kind === 'trees' ? ['vary', 'lean', 'twigs', 'branches', 'snow', 'bark', 'leaves', 'leaf'] : ['snow', 'color']).map(k => [k, KIND[b.kind].p[k]])
        ),
        ...b,
        species: PRESETS.includes(b.species) ? b.species : PRESETS[0]
       }
 );
}
export function initLake() {
// editor preview: blue = water mask, pale = ice, drawn over the terrain while the tool is active
lkC = cvs(N1),
 lkTex = new THREE.CanvasTexture(lkC);
lkTex.colorSpace = THREE.SRGBColorSpace;
lkTint = new THREE.Mesh(
 terrain.geometry,
 new THREE.MeshBasicMaterial({
  map: lkTex,
  transparent: true,
  depthWrite: false,
  polygonOffset: true,
  polygonOffsetFactor: -4,
  polygonOffsetUnits: -4,
  fog: false
 })
);
Object.defineProperty(lkTint, 'visible', { get: () => tool?.type === 'lake' && mode === 'edit' && !live(), set() {} });
Object.defineProperty(lkTint, 'geometry', { get: () => terrain.geometry, set() {} });
lkTint.raycast = () => {};
lkTint.renderOrder = 2;
scene.add(lkTint);
}
export function startBrush(tn, fromGraph) {
 fromGraph || gpRelease(); /* a paint node of the world graph takes the brush only when the graph asked for it */
 const s = sel?.userData,
  t = tn === 'brush' && s?.p.pts && s.kind === B.paint.kind ? sel : null;
 begin(
  { type: tn === 'sculpt' ? 'sculpt' : 'paint', erase: tn === 'erase', target: t, dirty: new Set() },
  tn,
  {
   brush: 'Drag to paint · Alt-drag erases · [ ] brush size · Shift [ ] hardness',
   erase: 'Drag to erase painted trees and ground cover · Alt-drag paints · [ ] size',
   sculpt: 'Drag to sculpt the snow · hold to build up · Alt inverts · [ ] size'
  }[tn]
 );
 tools.add(brush);
}
const soon = () =>
 (tool.pt ??= setTimeout(() => {
  if (!tool) return;
  tool.pt = null;
  tool.dirty.forEach(build);
  tool.dirty.clear();
 }, 120)); // throttled rebuild while dragging
export function brushAt(v) {
 const b = B.paint,
  erase = !!tool.erase !== !!tool.alt; // Alt flips paint <-> erase, as in Photoshop
 if (gpActive()) return gpDab(v, erase, b.size); // a world graph paint node is active: the dab goes into its mask
 if (erase) {
  const what = tool.erase ? ER.what : b.kind === 'trees' ? 'Trees' : 'Cover';
  for (const o of objs.children) {
   const k = o.userData.kind,
    p = o.userData.p;
   if (!p.pts || !((k === 'trees' && what !== 'Cover') || (k === 'scatter' && what !== 'Trees'))) continue;
   const [cx, cz] = loc(o, v),
    R = b.size / o.scale.x,
    n = p.pts.length;
   p.pts = p.pts.filter(([x, z]) => Math.hypot(x - cx, z - cz) > R);
   if (p.pts.length !== n) {
    p.count = p.pts.length;
    tool.dirty.add(o);
   }
  }
  return soon();
 }
 let o = tool.target;
 if (!o?.parent) o = tool.target = addObj(b.kind, { pts: [], count: 0, ...brushLook(b) }, [v.x, 0, v.z]);
 const p = o.userData.p,
  [cx, cz] = loc(o, v),
  R = b.size / o.scale.x,
  sp = b.spacing / o.scale.x,
  h = b.hard / 100,
  rb = mul((p.pts.length * 977 + (cx * 31 + cz * 17) * 100) | 0);
 for (let i = 0; i < (b.flow ?? 14); i++) {
  const a = rb() * 6.283,
   d = R * Math.sqrt(rb());
  if (d > R * h && rb() > sstep(R, R * h, d)) continue; // soft edge: fewer dabs toward the rim
  const x = cx + Math.cos(a) * d,
   z = cz + Math.sin(a) * d;
  if (p.pts.every(([u, w]) => Math.hypot(u - x, w - z) >= sp)) p.pts.push([+x.toFixed(2), +z.toFixed(2)]);
 }
 p.count = p.pts.length;
 tool.dirty.add(o);
 soon();
}
export function strokeEnd() {
 if (gpActive()) return gpEnd(), (tool.fin = false);
 clearTimeout(tool.pt);
 tool.pt = null;
 tool.fin = true;
 tool.dirty.forEach(build);
 tool.dirty.clear();
 objs.children
  .filter(o => o.userData.p.pts && !o.userData.p.pts.length)
  .forEach(o => {
   if (tool.target === o) tool.target = null;
   del(o);
  });
 if (tool.target) select(tool.target);
 outline();
 commit();
 tool.fin = false;
 wellPump();
}
// sculpt: raise / lower / smooth / flatten the grid offsets under the brush, applied every frame while held
export function sculptStart(g) {
 tool.at = g;
 tool.flatY = Ht(g.x, g.z);
 tool.box = [g.x, g.x, g.z, g.z];
}
/* same result as computeVertexNormals() on the PlaneGeometry grid (quad a,b,d + b,c,d), but only for vertices i0..i1 x k0..k1: the full 90k-vertex pass cost ~20 ms per sculpt frame */
export function gridNormals(g, i0, i1, k0, k1) {
 const P = g.attributes.position.array,
  Nr = g.attributes.normal,
  A = Nr.array;
 i0 = Math.max(0, i0);
 k0 = Math.max(0, k0);
 i1 = Math.min(N1 - 1, i1);
 k1 = Math.min(N1 - 1, k1);
 const add = (o, a, b, c) => {
  const bx = P[c * 3] - P[b * 3],
   by = P[c * 3 + 1] - P[b * 3 + 1],
   bz = P[c * 3 + 2] - P[b * 3 + 2],
   ax = P[a * 3] - P[b * 3],
   ay = P[a * 3 + 1] - P[b * 3 + 1],
   az = P[a * 3 + 2] - P[b * 3 + 2];
  A[o] += by * az - bz * ay;
  A[o + 1] += bz * ax - bx * az;
  A[o + 2] += bx * ay - by * ax;
 };
 for (let k = k0; k <= k1; k++)
  for (let i = i0; i <= i1; i++) {
   const o = (k * N1 + i) * 3,
    v = k * N1 + i;
   A[o] = A[o + 1] = A[o + 2] = 0;
   for (let cy = k - 1; cy <= k; cy++)
    for (let cx = i - 1; cx <= i; cx++) {
     if (cx < 0 || cy < 0 || cx >= N1 - 1 || cy >= N1 - 1) continue;
     const a = cy * N1 + cx,
      b = a + N1,
      c = b + 1,
      d = a + 1;
     if (v === a || v === b || v === d) add(o, a, b, d);
     if (v === b || v === c || v === d) add(o, b, c, d);
    }
   const l = Math.hypot(A[o], A[o + 1], A[o + 2]) || 1;
   A[o] /= l;
   A[o + 1] /= l;
   A[o + 2] /= l;
   bumpN(A, v, P[v * 3], P[v * 3 + 2], P[v * 3 + 1]);
  }
 Nr.needsUpdate = true;
}
export function sculptAt(dt) {
 const b = B.sculpt,
  v = tool.at,
  g = terrain.geometry,
  p = g.attributes.position,
  base = g.userData.base,
  R = b.size,
  h = b.hard / 100,
  st = b.strength / 100;
 const md = tool.alt ? ({ raise: 'lower', lower: 'raise' }[b.mode] ?? b.mode) : b.mode,
  bx = tool.box;
 bx[0] = Math.min(bx[0], v.x);
 bx[1] = Math.max(bx[1], v.x);
 bx[2] = Math.min(bx[2], v.z);
 bx[3] = Math.max(bx[3], v.z);
 const i0 = Math.max(1, Math.floor((v.x - R + 450) / 3)),
  i1 = Math.min(299, Math.ceil((v.x + R + 450) / 3)),
  k0 = Math.max(1, Math.floor((v.z - R + 450) / 3)),
  k1 = Math.min(299, Math.ceil((v.z + R + 450) / 3));
 for (let k = k0; k <= k1; k++)
  for (let i = i0; i <= i1; i++) {
   const x = -450 + i * 3,
    z = -450 + k * 3,
    d = Math.hypot(x - v.x, z - v.z);
   if (d > R) continue;
   const w = d < R * h ? 1 : sstep(R, R * h, d),
    a = k * N1 + i,
    cur = base[a * 3 + 1];
   if (md === 'raise' || md === 'lower') SC[a] += (md === 'raise' ? 1 : -1) * w * st * dt * 5;
   else {
    const tg = md === 'smooth' ? (base[(a - 1) * 3 + 1] + base[(a + 1) * 3 + 1] + base[(a - N1) * 3 + 1] + base[(a + N1) * 3 + 1]) / 4 : tool.flatY;
    SC[a] += (tg - cur) * w * Math.min(1, st * dt * 8);
   }
   const nh = H(x, z);
   base[a * 3 + 1] = nh;
   p.setY(a, nh);
  }
 p.needsUpdate = true;
 g.boundsTree = null;
 gridNormals(g, i0 - 1, i1 + 1, k0 - 1, k1 + 1);
 if (EV.on && performance.now() - evT > 150) {
  evT = performance.now();
  drawElev();
 }
}
export function sculptEnd() {
 S.terrain.sculpt = setScKey(scEnc());
 carve();
 const [x0, x1, z0, z1] = tool.box,
  m = B.sculpt.size + 60;
 objs.children.forEach(o => {
  if (o.position.x > x0 - m && o.position.x < x1 + m && o.position.z > z0 - m && o.position.z < z1 + m) {
   ground(o);
   build(o);
  }
 });
 dirty('scene');
 commit();
}
export const ringAt = g =>
 setLine(
  brush,
  [...Array(65)].map((_, i) => {
   const a = (i / 64) * 6.283,
    R = curTool === 'erase' ? B.paint.size : br().size,
    x = g.x + Math.cos(a) * R,
    z = g.z + Math.sin(a) * R;
   return new V3(x, Ht(x, z) + 0.15, z);
  })
 );
// r = [i0, i1, k0, k1]: a brush dab's grid rectangle, merged and redrawn once per frame (pointermove fires faster); no r: the whole grid now
let lkQ = 0,
 lkR = null;
export function lkTintDraw(r, now) {
 if (r && !now) {
  lkR = lkR ? [Math.min(lkR[0], r[0]), Math.max(lkR[1], r[1]), Math.min(lkR[2], r[2]), Math.max(lkR[3], r[3])] : r;
  lkQ ||= requestAnimationFrame(() => {
   lkQ = 0;
   const b = lkR;
   lkR = null;
   lkTintDraw(b, 1);
  });
  return;
 }
 const x = lkC.getContext('2d'),
  im = (LK.img ??= x.createImageData(N1, N1)),
  d = im.data,
  W = LK.W,
  I = LK.I,
  [i0, i1, k0, k1] = r ?? [0, N1 - 1, 0, N1 - 1];
 for (let k = k0; k <= k1; k++)
  for (let a = k * N1 + i0; a <= k * N1 + i1; a++) {
   const w = W[a] / 255,
    c = I[a] / 255,
    o = a * 4;
   d[o] = 40 + 200 * c;
   d[o + 1] = 125 + 115 * c;
   d[o + 2] = 240;
   d[o + 3] = Math.max(w * 130, c * 170);
  }
 x.putImageData(im, 0, 0, i0, k0, i1 - i0 + 1, k1 - k0 + 1);
 lkTex.needsUpdate = true;
 X.setWake(performance.now());
}
