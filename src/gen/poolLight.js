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
 const lum = st === 'warmup' ? q.lum * S.warmPoolLumK : q.lum;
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
