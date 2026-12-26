/* Gives the path tracer the low clouds Live shows: the map of macro/cloudVeil.js for the camera's place, and the clouds' light by Live's own law (live/froxel.js update). Called before every pt.renderSample().
   Turning the camera, the sun or the sky costs nothing; moving it rebuilds the map (0.4 - 0.9 s of processor time, in slices of a frame while the picture is still coarse). 2 MB on the card, no work for Live. */
import * as THREE from 'three/webgpu';
import { cloudVeil } from 'gpt/webgpu/nodes/clouds.wgsl.js';
import { S } from '../state.js';
import { FOGC } from '../fog.js';
import { sun } from '../view.js';
import { envK } from '../skyBalance.js';
import { FXT, fxA } from '../live/froxel.js';
import { fcK } from '../live/pipe.js';
import { bandNow } from './atmos.js';
import { veilJob, cloudLight } from './cloudVeil.js';

const STEP = 5, /* m: the camera's move that asks for a new map */ STILL = 200, SLICE = 10; /* ms */
let have = '', seen = '', since = 0, job = null, light = '';
const half = new Uint16Array(cloudVeil.map.image.data.buffer);
const put = (m, key, y, yr) => {
 for (let i = 0; i < m.length; i++) half[i] = m[i] ? THREE.DataUtils.toHalfFloat(m[i]) : 0;
 cloudVeil.map.needsUpdate = true;
 cloudVeil.band.value.set(y, ...yr, 0);
 have = key;
 job = null;
};
export const cloudSync = (pt, cam) => {
 const b = bandNow(), was = cloudVeil.sky.value.w;
 if (!b) { if (was) (cloudVeil.sky.value.w = 0), pt.reset(); return; }
 const e = cam.matrixWorld.elements, p = [e[12], e[13], e[14]].map(v => Math.round(v / STEP) * STEP), key = [p, b.cld, b.c0, b.c1, b.land, b.vo0.toFixed(1), b.wx, b.wz].join(), now = performance.now();
 let fresh = false;
 if (key !== seen) (seen = key), (since = now), (job = null);
 if (key !== have) {
  /* the first map, and a picture half done: at once. Otherwise when the camera has stopped, a slice per frame, so an orbit stays smooth */
  const all = !have || !was || pt.maxSamples <= 16 || (pt._lastSampleCounts?.avg ?? 0) >= pt.maxSamples / 4;
  if (all || now - since > STILL) {
   job ??= veilJob(b, p);
   if (job.step(all ? Infinity : SLICE)) put(job.out, key, p[1], b.yr), (fresh = true);
  }
 }
 const l3 = cloudLight({ fogc: FOGC.value.toArray(), skyI: S.sky.intensity, sunI: S.sun.intensity, glow: S.fog.glow, env: envK(S), amb: fxA(), L: FXT.L, s: FXT.s, sun: sun.color.toArray().map(v => (sun.visible ? v * sun.intensity : 0)) }), d = sun.position.clone().sub(sun.target.position).normalize();
 cloudVeil.sky.value.set(...l3.sky, 1);
 cloudVeil.haze.value.set(...FOGC.value.toArray().map(v => v * fcK(e[13])), 0); /* pipe.js FC */
 cloudVeil.sun.value.set(...l3.sun, 0);
 cloudVeil.dir.value.set(d.x, d.y, d.z, 0);
 const l = [cloudVeil.sky, cloudVeil.haze, cloudVeil.sun, cloudVeil.dir].map(u => u.value.toArray().map(v => v.toPrecision(5))).join();
 if (l !== light || fresh) (light = l), pt.reset();
};
