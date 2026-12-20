import { floorScan } from '../gen/floor.js';
import { iceJobs } from '../gen/frost.js';
import { S } from '../state.js';
import { pcam, objs } from '../view.js';
import { Ht, snDepth, tCol } from '../terrainField.js';
import { wet, townNoGrow } from '../main.js';
import { lifeRows } from '../nature.js';
import * as THREE from 'three/webgpu';

// the `ground` env of the legacy host (graph/lib/legacyHost.js): what the ground placement nodes (ground.floorPlace / trackQuads / frostPlace) read from the running scene
// that has no graph node yet: camera, height, snow depth, wet ground, track tint, the scanned log meshes, the shared floor rules, the icicle sources. st = the stands context of buildLife (null: none)
/* the mean snow of the grown tree layers (nature.js lifeStands s): the graph nodes run before the sink has its stands context, so they read it here */
const meanSnow = () => {
 const r = lifeRows();
 return r.length ? r.reduce((a, b) => a + b.sn, 0) / r.length : 0.5;
};
/* props, buildings, people, groups and models as [x, z, clearance] obstacles (nature.js lifeStands): the tracks bend round them */
const sceneObstacles = () =>
 objs.children
  .filter(o => ['prop', 'building', 'person', 'group', 'model'].includes(o.userData.kind))
  .map(o => {
   const b = new THREE.Box3().setFromObject(o);
   const s = b.getSize(new THREE.Vector3());
   const m = b.getCenter(new THREE.Vector3());
   return [m.x, m.z, Math.max(s.x, s.z) / 2 + 0.4];
  });
export const groundEnv = st => ({
 cam: pcam.position,
 fw: pcam.getWorldDirection(pcam.position.clone()),
 ht: Ht,
 depth: (x, z) => snDepth(x, z, st?.s ?? meanSnow()),
 obstacles: sceneObstacles,
 wet,
 tint: tCol,
 snow: S.snowfall,
 scans: floorScan,
 R: st?.R_,
 seed: S.terrain.seed * 101 + (S.nature.reroll | 0) * 7919,
 jobs: iceJobs({ objs, cam: pcam.position }),
 iceSeed: S.terrain.seed * 53 + (S.nature.reroll | 0)
});

/* host.plantEnv(st) of sinks/foliage.js: the real terrain, snow depth and wet ground the plant fit re-runs against */
export const plantEnv = st => ({ ground: Ht, depth: (x, z) => snDepth(x, z, st?.s ?? 0.5), wet: (x, z) => wet(x, z) || townNoGrow(x, z) });
