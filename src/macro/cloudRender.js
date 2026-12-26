/* Gives the path tracer the low clouds and the height fog Live shows: the map of macro/cloudVeil.js for the camera's place, and the clouds' light by Live's own law (live/froxel.js update). Called before every pt.renderSample().
   Turning the camera, the sun or the sky costs nothing; moving it rebuilds the map (0.4 - 0.9 s of processor time, in slices of a frame while the picture is still coarse). 2.5 MB on the card, no work for Live.
   The height fog needs no map of its own: the kernel follows the ray through the valley land (the map's last rows). Fog off: none, as in Live, and only the ring past the 10 km square has its thin aerial haze. */
import * as THREE from 'three/webgpu';
import { cloudVeil } from 'gpt/webgpu/nodes/clouds.wgsl.js';
import { S } from '../state.js';
import { FOGC, FB0, FTOP, FKK, fogD0 } from '../fog.js';
import { sun } from '../view.js';
import { envK } from '../skyBalance.js';
import { FXT, fxA, fogDk } from '../live/froxel.js';
import { fcK } from '../live/pipe.js';
import { bandNow, valleyNow } from './atmos.js';
import { HALF } from './height.js';
import { AER } from './ring.js';
import { veilJob, cloudLight, VW, VH, VAL } from './cloudVeil.js';

const STEP = 5, /* m: the camera's move that asks for a new map */ STILL = 200, SLICE = 10; /* ms */
let have = '', seen = '', since = 0, job = null, light = '', valley = 0;
const half = new Uint16Array(cloudVeil.map.image.data.buffer);
const put = (m, key, y, yr) => {
 for (let i = 0; i < m.length; i++) half[i] = m[i] ? THREE.DataUtils.toHalfFloat(m[i]) : 0;
 cloudVeil.map.needsUpdate = true;
 cloudVeil.band.value.set(y, ...yr, 0);
 have = key;
 job = null;
};
/* the band's map for the camera's place */
let fresh = false;
const band = (b, pt, cam, was) => {
 const e = cam.matrixWorld.elements, p = [e[12], e[13], e[14]].map(v => Math.round(v / STEP) * STEP), key = [p, b.cld, b.c0, b.c1, b.land, b.vo0.toFixed(1), b.wx, b.wz].join(), now = performance.now();
 if (key !== seen) (seen = key), (since = now), (job = null);
 if (key !== have) {
  /* the first map, and a picture half done: at once. Otherwise when the camera has stopped, a slice per frame, so an orbit stays smooth */
  const all = !have || !was || pt.maxSamples <= 16 || (pt._lastSampleCounts?.avg ?? 0) >= pt.maxSamples / 4;
  if (all || now - since > STILL) {
   job ??= veilJob(b, p);
   if (job.step(all ? Infinity : SLICE)) put(job.out, key, p[1], b.yr), (fresh = true);
  }
 }
};
export const cloudSync = (pt, cam) => {
 const b = bandNow(), v = valleyNow(), was = cloudVeil.sky.value.w, dens = v ? fogD0 * fogDk() : 0; /* pipe.js fdK: 0 with the fog off */
 if (!v) { if (was) (cloudVeil.sky.value.w = 0), pt.reset(); return; }
 if (v.land !== valley) {
  for (let i = 0; i < VAL * VAL; i++) half[(VW * (2 * VH + ((i / VAL) | 0)) + (i % VAL)) * 4] = THREE.DataUtils.toHalfFloat(v.data[i]);
  (valley = v.land), (cloudVeil.map.needsUpdate = true);
 }
 if (b) band(b, pt, cam, was);
 else if (have) half.fill(0, 0, VW * 2 * VH * 4), (have = seen = ''), (cloudVeil.map.needsUpdate = true);
 cloudVeil.fog.value.set(dens, FKK.value, FB0.value, FTOP.value);
 cloudVeil.land.value.set(v.wx + HALF, v.wz + HALF, v.vo0, 0.75 * (1 - S.fog.aniso) * FXT.k); /* froxel.js ambK */
 cloudVeil.reach.value.set(v.lo, v.hi, 0, 0);
 const e = cam.matrixWorld.elements;
 const l3 = cloudLight({ fogc: FOGC.value.toArray(), skyI: S.sky.intensity, sunI: S.sun.intensity, glow: S.fog.glow, env: envK(S), amb: fxA(), L: FXT.L, s: FXT.s, sun: sun.color.toArray().map(v => (sun.visible ? v * sun.intensity : 0)) }), d = sun.position.clone().sub(sun.target.position).normalize();
 cloudVeil.sky.value.set(...l3.sky, 1);
 cloudVeil.haze.value.set(...FOGC.value.toArray().map(v => v * fcK(e[13])), (AER.k * 0.5) / fcK(e[13])); /* pipe.js FC; w: the far ring's own haze (ring.js emissiveNode, of FOGC) */
 cloudVeil.air.value.set(...AER.tint, AER.dist);
 cloudVeil.sun.value.set(...l3.sun, 0);
 cloudVeil.dir.value.set(d.x, d.y, d.z, 0);
 const l = [cloudVeil.sky, cloudVeil.haze, cloudVeil.sun, cloudVeil.dir, cloudVeil.fog, cloudVeil.land].map(u => u.value.toArray().map(v => v.toPrecision(5))).join();
 if (l !== light || fresh) (light = l), (fresh = false), pt.reset();
};
