/*
 * building.layer - one 'building' layer of the scene (KIND.building.p of main.js plus its transform) wired to its house group (migrate.js: houseN.out.spec -> houseN.house).
 * Like tree.layer: the world graph does not evaluate it (world.js skips houseN*); main.js grows the layer through lib/houseGroups.js. The group's node edits ride in data.params.gp.
 */
import { defineNode, num, int, enumOf, asset } from '../../core/define.js';
import { T } from '../../core/types.js';
import { STYLE_IDS } from './styles/index.js';
import { SHAPES } from './footprint.js';
import { ROOF_TYPES } from './roofs/index.js';

export default defineNode({
 id: 'building.layer',
 title: 'House layer',
 domain: 'building',
 version: 1,
 cost: 'fast',
 inputs: {
  house: T.BuildingSpec,
  data: asset(),
  style: enumOf(STYLE_IDS, 'plasterTown'),
  seed: int(1, { min: 1, max: 999 }),
  shape: enumOf(SHAPES, 'auto'),
  floors: int(0, { min: 0, max: 5 }),
  roof: enumOf(['auto', ...ROOF_TYPES], 'auto'),
  snow: num(0.6, { min: 0, max: 1 }),
  party: int(0, { min: 0, max: 15 }),
  x: num(0, { min: -2000, max: 2000, unit: 'm' }),
  z: num(0, { min: -2000, max: 2000, unit: 'm' }),
  rot: num(0, { min: -360, max: 360, unit: '°' })
 },
 outputs: { layer: T.Any },
 run(i, ctx) {
  const p = { style: i.style, seed: i.seed, shape: i.shape, floors: i.floors, roof: i.roof, snow: i.snow, party: i.party };
  const gp = i.data?.params?.gp;
  if (gp && typeof gp === 'object') p.gp = gp;
  const parts = i.data?.params?.parts;
  if (parts && typeof parts === 'object') p.parts = parts;
  const fp = i.data?.params?.fp;
  if (Array.isArray(fp)) p.fp = fp;
  return { layer: { kind: 'building', id: ctx.nodeId, p, pos: [i.x, 0, i.z], rot: i.rot, spec: i.house } };
 }
});
