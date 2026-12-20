/*
 * lampGlowData.js - pure data side of the street lamp air glow (tuning: gen/lampGlow.json; renderer: gen/lampGlow.js).
 * lampColour(type): the glow colour; lampHeads(list, ground): lamp props -> head positions; glowGain(night, fog, snowCount, snowOn): the strengths;
 * glowGeometry(heads): merged halo quads + cones (one halo and one cone per head). No materials, no DOM: runs in plain Node (tools/graph/street-kit-check.mjs).
 */
import * as THREE from 'three';
import KIT from '../lib/streetKit.json' with { type: 'json' };
import LG from './lampGlow.json' with { type: 'json' };
import { streetProp } from './streetProps.js';

/* THE colour accessor: re-point this one function when the lamp colour moves (now: streetKit.json road.pool.<type>.col, linear rgb, scaled so its largest channel is 1) */
export const lampColour = type => {
 const c = KIT.road.pool[type]?.col ?? [1.25, 0.8, 0.42];
 const m = Math.max(...c) || 1;
 return [c[0] / m, c[1] / m, c[2] / m];
};
export const isLit = type => !!KIT.road.pool[type];
const clamp01 = x => Math.min(1, Math.max(0, x));
export const typeCfg = type => {
 const T = LG.types[type] ?? {};
 const C = LG.cone;
 return {
  radius: T.radius ?? LG.halo.radius,
  haloK: T.strength ?? 1,
  length: T.length ?? C.length,
  ang: (T.halfAngleDeg ?? C.halfAngleDeg) * (Math.PI / 180),
  coneK: T.coneStrength ?? 1
 };
};
/* strengths 0..: night = POOL (0 by day), fog = S.fog.on ? S.fog.density : 0, snowCount / snowOn = S.snowfall; grow = halo radius multiplier */
/* photocell: 1 at or below gain.dayFull (deg of sun elevation), 0 at or above gain.dayOff, smoothstep between. Gates the air glow, the lamp head / bulb emitters and the light pools (main.js townLit) even when a preset forces its lamps 'on' */
export function lampDayGate(sunElev) {
 const G = LG.gain;
 const dk = clamp01((G.dayOff - sunElev) / (G.dayOff - G.dayFull));
 return dk * dk * (3 - 2 * dk);
}
export function glowGain(night, fog, snowCount = 0, snowOn = false, sunElev = -90) {
 const G = LG.gain;
 night = night * lampDayGate(sunElev);
 const fogN = clamp01(fog / G.fogRef);
 const snowN = snowOn ? clamp01(snowCount / G.snowRef) : 0;
 const n = clamp01(night);
 return { halo: n * Math.min(1.5, G.base + G.fog * fogN + G.snow * snowN), cone: n * Math.min(1.5, G.coneBase + G.fog * fogN + G.snow * snowN), grow: 1 + G.haloGrow * fogN };
}
/* props {type, x, z, rot, y?, v?, scale?} (old town lamps) -> heads {x, y, z, gy, type}; ground(x, z) = rendered ground height */
export function lampHeads(list, ground) {
 const out = [];
 for (const o of list) {
  if (!isLit(o.type)) continue;
  const G = streetProp(o.type, o.v ?? 0, o.scale ?? 1);
  if (!G?.lt) continue;
  const c = Math.cos(o.rot);
  const s = Math.sin(o.rot);
  const x = o.x + G.lt[0] * c + G.lt[2] * s;
  const z = o.z - G.lt[0] * s + G.lt[2] * c;
  out.push({ x, z, y: (o.y ?? ground(o.x, o.z)) + G.lt[1], gy: ground(x, z), type: o.type });
 }
 return out;
}
const QUAD = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
export function glowGeometry(heads) {
 const n = heads.length;
 if (!n) return { halo: null, cone: null };
 /* halo: 4 vertices per head, all at the head; 'corner' (-1..1) and 'rad' (m) place them in the vertex shader (camera facing) */
 const hp = new Float32Array(n * 12);
 const hc = new Float32Array(n * 8);
 const hr = new Float32Array(n * 4);
 const hk = new Float32Array(n * 12);
 const hs = new Float32Array(n * 4);
 const hi = new Uint32Array(n * 6);
 /* cone: seg + 1 rings of 2 vertices (apex ring at the head, base ring on the ground) */
 const seg = LG.cone.segments;
 const cp = new Float32Array(n * seg * 2 * 3);
 const ct = new Float32Array(n * seg * 2);
 const ck = new Float32Array(n * seg * 2 * 3);
 const cs = new Float32Array(n * seg * 2);
 const ci = new Uint32Array(n * seg * 6);
 heads.forEach((h, i) => {
  const T = typeCfg(h.type);
  const col = lampColour(h.type);
  for (let q = 0; q < 4; q++) {
   const v = i * 4 + q;
   hp.set([h.x, h.y + LG.halo.lift, h.z], v * 3);
   hc.set(QUAD[q], v * 2);
   hr[v] = T.radius;
   hk.set(col, v * 3);
   hs[v] = LG.halo.strength * T.haloK;
  }
  hi.set([0, 1, 2, 0, 2, 3].map(k => i * 4 + k), i * 6);
  const len = Math.max(0.5, Math.min(T.length, h.y - h.gy));
  const r1 = len * Math.tan(T.ang);
  for (let a = 0; a < seg; a++) {
   const th = (a / seg) * Math.PI * 2;
   const dx = Math.cos(th);
   const dz = Math.sin(th);
   const v = (i * seg + a) * 2;
   cp.set([h.x, h.y, h.z], v * 3);
   cp.set([h.x + dx * r1, h.y - len, h.z + dz * r1], (v + 1) * 3);
   ct[v] = 0;
   ct[v + 1] = 1;
   ck.set(col, v * 3);
   ck.set(col, (v + 1) * 3);
   cs[v] = cs[v + 1] = LG.cone.strength * T.coneK;
   const b = (i * seg + ((a + 1) % seg)) * 2;
   ci.set([v, v + 1, b + 1, v, b + 1, b], (i * seg + a) * 6);
  }
 });
 const halo = new THREE.BufferGeometry();
 halo.setAttribute('position', new THREE.BufferAttribute(hp, 3));
 halo.setAttribute('corner', new THREE.BufferAttribute(hc, 2));
 halo.setAttribute('rad', new THREE.BufferAttribute(hr, 1));
 halo.setAttribute('col', new THREE.BufferAttribute(hk, 3));
 halo.setAttribute('str', new THREE.BufferAttribute(hs, 1));
 halo.setIndex(new THREE.BufferAttribute(hi, 1));
 halo.userData.centers = hp.slice();
 halo.userData.rad = hr;
 halo.userData.corner = hc;
 const cone = new THREE.BufferGeometry();
 cone.setAttribute('position', new THREE.BufferAttribute(cp, 3));
 cone.setAttribute('tt', new THREE.BufferAttribute(ct, 1));
 cone.setAttribute('col', new THREE.BufferAttribute(ck, 3));
 cone.setAttribute('str', new THREE.BufferAttribute(cs, 1));
 cone.setIndex(new THREE.BufferAttribute(ci, 1));
 cone.computeVertexNormals();
 return { halo, cone };
}
/* camera-facing halo on the CPU: corner = head + (right * cx + up * cy) * rad * grow, right / up = unit camera axes in the mesh's local space ([x, y, z]).
   Every corner stays within rad * grow * sqrt(2) of its head by construction. */
export function orientHalo(geo, right, up, grow = 1) {
 const { centers, rad, corner } = geo.userData;
 const P = geo.attributes.position;
 const a = P.array;
 for (let v = 0; v < rad.length; v++) {
  const k = rad[v] * grow;
  const cx = corner[v * 2] * k;
  const cy = corner[v * 2 + 1] * k;
  for (let c = 0; c < 3; c++) a[v * 3 + c] = centers[v * 3 + c] + right[c] * cx + up[c] * cy;
 }
 P.needsUpdate = true;
}

/* registry of the lit lamp heads per layer (Live's screen-space glow, live/lampGlowPass.js, reads it): obj = the layer / group the heads are local to (its matrixWorld places them),
   heads = {x, y, z, gy, type}. A layer registers again on a rebuild (replaces its entry); one that left the scene (no parent) is dropped. */
const REG = new Map();
export const registerLampHeads = (obj, heads) => (heads.length ? REG.set(obj, heads) : REG.delete(obj));
/* the n lamps nearest to (cx, cy, cz) in world space: [{ x, y, z, gy, type, d2 }] (gy = ground y in world); wm = optional out-of-the-box transform per obj via obj.matrixWorld */
export function nearestLampHeads(cx, cy, cz, n, fwd = null, fwdMin = 0) {
 const out = [];
 for (const [obj, heads] of REG) {
  if (!obj.parent) {
   REG.delete(obj);
   continue;
  }
  const e = obj.matrixWorld.elements;
  for (const h of heads) {
   const x = e[0] * h.x + e[4] * h.y + e[8] * h.z + e[12];
   const y = e[1] * h.x + e[5] * h.y + e[9] * h.z + e[13];
   const z = e[2] * h.x + e[6] * h.y + e[10] * h.z + e[14];
   const gy = e[1] * h.x + e[5] * h.gy + e[9] * h.z + e[13];
   const d2 = (x - cx) ** 2 + (y - cy) ** 2 + (z - cz) ** 2;
   /* fwd = unit camera forward: lamps behind the camera (cos < fwdMin) cannot be seen, so they do not take one of the n slots from the far street ahead */
   if (fwd && (x - cx) * fwd[0] + (y - cy) * fwd[1] + (z - cz) * fwd[2] < fwdMin * Math.sqrt(d2)) continue;
   out.push({ x, y, z, gy, type: h.type, d2 });
  }
 }
 return out.sort((a, b) => a.d2 - b.d2).slice(0, n);
}
/* per-lamp shader data for one world head: [x, y, z, R] glow radius m, [r, g, b, halo strength], [cone length m, tan(half angle), cone strength, 0] (gain = glowGain(...)) */
export function lampShaderRow(h, gain) {
 const T = typeCfg(h.type);
 const c = lampColour(h.type);
 return {
  p: [h.x, h.y, h.z, T.radius * gain.grow],
  c: [c[0], c[1], c[2], gain.halo * LG.halo.strength * T.haloK],
  k: [Math.max(0.5, Math.min(T.length, h.y - h.gy)), Math.tan(T.ang), gain.cone * LG.cone.strength * T.coneK, 0]
 };
}
