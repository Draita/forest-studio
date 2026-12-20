/*
 * poolLight.js - the night light pools of the street lamps (streetKit.json road.poolLight / road.pool), shared by the street layer (gen/streets.js) and the old town sink (graph/sinks/city.js).
 * poolOf(o, extra) -> the pool of one lamp prop (null for non-lamp types): centre = off (+ extra) metres ahead of the lamp's facing; makePoolLight(pools) -> (x, z) => [r, g, b], the added light
 * (linear, before gain) per lum * col * (1 - t)^exp / (1 + t * r^2 / core^2), t = d^2 / r^2: inverse-square-ish near the lamp, smooth to 0 (and zero slope) at r. bakePool(geo, light) sets the vec3 attribute 'pl'.
 * Pure data + a BufferAttribute: no scene lights; gen/propmats.js poolEmissive turns 'pl' into emissive.
 */
import * as THREE from 'three';
import KIT from '../lib/streetKit.json' with { type: 'json' };

const PL = KIT.road.poolLight;
const SLK = KIT.streetLight;
/* per-lamp state from the position (streetKit.json streetLight.states odds): 'dead' | 'sodium' | 'warmup' | 'aged' | 'mercury'; same roll for the bulb material (streets.js, city.js) and the pool */
const lampHash = (x, z) => {
 const v = Math.sin(x * 127.1 + z * 311.7 + 4 * 74.7) * 43758.5453;
 return v - Math.floor(v);
};
export const lampState = o => {
 const S = SLK.states;
 const h = lampHash(o.x, o.z);
 return h < S.dead ? 'dead' : h < S.dead + S.sodium ? 'sodium' : h < S.dead + S.sodium + S.warmup ? 'warmup' : h < S.dead + S.sodium + S.warmup + S.aged ? 'aged' : 'mercury';
};
export const poolOf = (o, extra = 0) => {
 const q = KIT.road.pool[o.type];
 if (!q) return null;
 const st = lampState(o);
 if (st === 'dead') return null;
 const S = SLK.states;
 const off = q.off + extra;
 const lum = (st === 'warmup' ? q.lum * S.warmPoolLumK : q.lum) * (q.boost ?? 1);
 const col = st === 'sodium' ? S.sodiumPoolCol : st === 'warmup' ? S.warmPoolCol : q.col;
 const t = st === 'sodium' ? S.sodiumPoolTint : q.tint;
 return { x: o.x + off * Math.sin(o.rot), z: o.z + off * Math.cos(o.rot), r: q.r, k: q.k, t, lum, col, type: o.type, state: st };
};
export const makePoolLight = pools => (x, z) => {
 let r = 0;
 let g = 0;
 let b = 0;
 for (const q of pools) {
  const dx = x - q.x;
  const dz = z - q.z;
  if (dx * dx + dz * dz >= q.r * q.r) continue;
  const t = (dx * dx + dz * dz) / (q.r * q.r);
  const f = (q.lum * (1 - t) ** PL.exp) / (1 + (t * q.r * q.r) / (PL.core * PL.core));
  r += f * q.col[0];
  g += f * q.col[1];
  b += f * q.col[2];
 }
 return [r, g, b];
};
/* 'pl' on every vertex of geo (zeros when light is null: merge and the shared material need the attribute on every geometry); dx, dz = geo's offset from the pools' frame */
export const bakePool = (geo, light, dx = 0, dz = 0) => {
 const P = geo.attributes.position;
 const a = new Float32Array(P.count * 3);
 if (light) for (let i = 0; i < P.count; i++) a.set(light(P.getX(i) + dx, P.getZ(i) + dz), i * 3);
 geo.setAttribute('pl', new THREE.BufferAttribute(a, 3));
};

/* window spill (streetKit.json road.windowSpill): spills = [x, y, z, nx, nz, rx, rz, halfWidth, strength] per lit window / shop pane / door from gen/buildingMods.js spill_ (street frame, y above the building base).
   Returns (x, z) => [r, g, b]: warm light in a trapezoid in front of each facade patch, looked up through a coarse grid. Null for no spills. */
const WS = KIT.road.windowSpill;
const hash01 = (a, b) => {
 const h = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
 return h - Math.floor(h);
};
export const makeSpillLight = spills => {
 const S = spills.filter(q => q[1] <= WS.maxH).map(q => {
  const D = WS.depth[0] + (WS.depth[1] - WS.depth[0]) * hash01(q[0], q[2]);
  const reach = D + q[7] + D * WS.spread + WS.edge;
  return { x: q[0], z: q[2], nx: q[3], nz: q[4], rx: q[5], rz: q[6], hw: q[7], D, reach, a: WS.gain * q[8] / (1 + WS.heightFall * q[1]) };
 });
 if (!S.length) return null;
 const C = WS.cell;
 const grid = new Map();
 const key = (i, j) => i * 65536 + j;
 for (const q of S) {
  for (let i = Math.floor((q.x - q.reach) / C); i <= Math.floor((q.x + q.reach) / C); i++)
   for (let j = Math.floor((q.z - q.reach) / C); j <= Math.floor((q.z + q.reach) / C); j++) {
    const k = key(i, j);
    if (!grid.has(k)) grid.set(k, []);
    grid.get(k).push(q);
   }
 }
 const sm = t => t * t * (3 - 2 * t);
 return (x, z) => {
  const L = grid.get(key(Math.floor(x / C), Math.floor(z / C)));
  let f = 0;
  if (L)
   for (const q of L) {
    const dx = x - q.x;
    const dz = z - q.z;
    const d = dx * q.nx + dz * q.nz;
    if (d < 0 || d > q.D) continue;
    const w = q.hw + d * WS.spread;
    const t = Math.abs(dx * q.rx + dz * q.rz);
    if (t > w + WS.edge) continue;
    f += q.a * (1 - d / q.D) ** WS.exp * (t <= w ? 1 : 1 - sm((t - w) / WS.edge));
   }
  return [f * WS.col[0], f * WS.col[1], f * WS.col[2]];
 };
};
/* several (x, z) => [r, g, b] lights added together (null entries skipped); null when none */
export const addLights = (...L) => {
 const A = L.filter(Boolean);
 if (!A.length) return null;
 if (A.length === 1) return A[0];
 return (x, z) => {
  let r = 0;
  let g = 0;
  let b = 0;
  for (const l of A) {
   const v = l(x, z);
   r += v[0];
   g += v[1];
   b += v[2];
  }
  return [r, g, b];
 };
};
