/*
 * windkeys.js - pose keyframes of the wind sway for the path tracer's time sample (motion blurred renders). Pure, no three.js.
 * The tracer traces static geometry (a positionNode is not part of its buffers), so a shutter render bakes K poses of every swaying tree, one copy per time slot
 * (vendor/gpt, hitOutsideTimeSlot: a path with time sample u only hits the copy whose slot [i / K, (i + 1) / K) holds u; birds.js does the same for flocks).
 *   slotTimes(t, shutter, K)         the pose times: slot i at t + ((i + .5) / K - .5) * shutter, so the middle slot (K odd) is the editor's pose at t
 *   fitKeys(K, vertsPerSlot, max)    K cut down (odd, 1 = off) until K * vertsPerSlot fits the vertex budget
 *   swayPose({ pos, wind, mats, n }, w, sway, t, H)   world positions (Float32Array n * V * 3) of n instances of a V-vertex tree at wind time t.
 *       pos: Float32Array V * 3 (the tree's own coordinates); wind: the packed windA / windB records (PACK_STRIDE floats per vertex, windbake.js packWind);
 *       mats: Float32Array n * 16 (instance matrices, column major) or null = one instance at the origin; H: the cantilever height uniform (windsway.js windH()).
 *       The result is in the mesh's frame (after instancing); the mesh's matrixWorld is the caller's.
 * Same maths as the shader (windsway.js swayNode): swayDisp with the vertex's own coordinates for pivots and height, its instanced place for phase, scroll and region.
 */
import { swayDisp } from './windfn.js';
import { PACK_STRIDE } from './windbake.js';

export const slotTimes = (t, shutter, K) => Array.from({ length: K }, (_, i) => t + ((i + 0.5) / K - 0.5) * shutter);

export function fitKeys(K, vertsPerSlot, max) {
 let k = Math.max(1, Math.min(15, Math.round(K) | 1));
 while (k > 1 && k * vertsPerSlot > max) k -= 2;
 return k;
}

/* the shader's unpack: windA = (pivot of own tube, flag * 10 + level * 2 + flex), windB = (pivot of the parent, its flex) */
export function unpackWind(wind, v, a) {
 const q = v * PACK_STRIDE;
 const w = wind[q + 3];
 const fl = w >= 10 ? 1 : 0;
 const r = w - fl * 10;
 const lev = Math.floor(r / 2);
 a.level = lev;
 a.flutter = fl;
 a.flex.fill(0);
 a.piv.fill(0);
 if (lev > 0) {
  a.piv[(lev - 1) * 3] = wind[q];
  a.piv[(lev - 1) * 3 + 1] = wind[q + 1];
  a.piv[(lev - 1) * 3 + 2] = wind[q + 2];
  a.flex[lev - 1] = r - lev * 2;
 }
 if (lev > 1) {
  a.piv[(lev - 2) * 3] = wind[q + 4];
  a.piv[(lev - 2) * 3 + 1] = wind[q + 5];
  a.piv[(lev - 2) * 3 + 2] = wind[q + 6];
  a.flex[lev - 2] = wind[q + 7];
 }
 return a;
}

export function swayPose({ pos, wind, mats = null, n = 1 }, w, sway, t, H) {
 const V = pos.length / 3;
 const out = new Float32Array(n * V * 3);
 const a = { x: 0, y: 0, z: 0, wx: 0, wz: 0, piv: new Float64Array(12), flex: new Float64Array(4), level: 0, H, flutter: 0 };
 const d = [0, 0, 0];
 for (let v = 0; v < V; v++) {
  /* the records are the same for every instance: unpack once per vertex, then run the instances */
  unpackWind(wind, v, a);
  const x = pos[v * 3];
  const y = pos[v * 3 + 1];
  const z = pos[v * 3 + 2];
  a.x = x;
  a.y = y;
  a.z = z;
  for (let j = 0; j < n; j++) {
   let px = x;
   let py = y;
   let pz = z;
   if (mats) {
    const o = j * 16;
    px = mats[o] * x + mats[o + 4] * y + mats[o + 8] * z + mats[o + 12];
    py = mats[o + 1] * x + mats[o + 5] * y + mats[o + 9] * z + mats[o + 13];
    pz = mats[o + 2] * x + mats[o + 6] * y + mats[o + 10] * z + mats[o + 14];
   }
   a.wx = px;
   a.wz = pz;
   swayDisp(a, w, sway, t, d);
   const k = (j * V + v) * 3;
   out[k] = px + d[0];
   out[k + 1] = py + d[1];
   out[k + 2] = pz + d[2];
  }
 }
 return out;
}
