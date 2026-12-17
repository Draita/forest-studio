import * as THREE from 'three/webgpu';
import { buildFloor, floorMeshes } from '../gen/floor.js';
import { S } from '../state.js';
import { pcam } from '../view.js';
import { PM } from '../gen/propmats.js';
import { LIFE } from '../main.js';
import { Ht, snDepth } from '../terrainField.js';

// forest floor (src/gen/floor.js, after Infinigen): fallen logs and stumps from the stands, moss / mushrooms / evergreen ferns by shade, snow depth and hollows, one rule set + spatial hash shared with the plants
const FLW = {};
export function lifeFloor(R_, ST, TR, amt, sn) {
 const out = new THREE.Group();
 out.name = 'floor';
 LIFE.add(out);
 const t0 = performance.now();
 window.fsFloor = buildFloor({
  R: R_,
  stands: ST,
  TR,
  amt,
  cam: pcam.position,
  fw: pcam.getWorldDirection(new THREE.Vector3()),
  ht: Ht,
  depth: (x, z) => snDepth(x, z, sn),
  sd: S.terrain.seed * 101 + (S.nature.reroll | 0) * 7919,
  out,
  wood: (k, G) => (FLW[k + G.sp] ??= new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, ...(PM[k] ?? PM.snow)(G) }))
 });
 window.fsFloor.ms = performance.now() - t0;
}
// the meshes of a ground.floorPlace placement (the sink calls this; the placement already ran in the graph)
export function lifeFloorPlaced(pl) {
 const out = new THREE.Group();
 out.name = 'floor';
 LIFE.add(out);
 window.fsFloor = floorMeshes(pl, { out, wood: (k, G) => (FLW[k + G.sp] ??= new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, ...(PM[k] ?? PM.snow)(G) })) });
}
// registry entry (src/features.js): defaults, limits and GUI rows per state section, the LIFE builder, the path-tracer switch
export default {
 key: 'floor',
 defaults: { nature: { floor: true } },
 gui: {
  nature: (f, n) => {
   f.add(n, 'floor').name('Logs, stumps, moss, ferns');
  }
 },
 // runs before the other LIFE builders: logs and stumps claim their ground spots (R_.put) and the plants keep clear of them
 early: true,
 life: ({ a, st }) => st && S.nature.floor !== false && (a.un || a.pl) && lifeFloor(st.R_, st.ST, st.TR, { un: a.un, pl: a.pl }, st.s)
};
