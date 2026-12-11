import { floorScan } from '../gen/floor.js';
import { iceJobs } from '../gen/frost.js';
import { S } from '../state.js';
import { pcam, objs } from '../view.js';
import { Ht, snDepth, tCol } from '../terrainField.js';
import { wet } from '../main.js';

// the `ground` env of the legacy host (graph/lib/legacyHost.js): what the ground placement nodes (ground.floorPlace / trackQuads / frostPlace) read from the running scene
// that has no graph node yet: camera, height, snow depth, wet ground, track tint, the scanned log meshes, the shared floor rules, the icicle sources. st = the stands context of buildLife (null: none)
export const groundEnv = st => ({
 cam: pcam.position,
 fw: pcam.getWorldDirection(pcam.position.clone()),
 ht: Ht,
 depth: (x, z) => snDepth(x, z, st?.s ?? 0.5),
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
export const plantEnv = st => ({ ground: Ht, depth: (x, z) => snDepth(x, z, st?.s ?? 0.5), wet });
