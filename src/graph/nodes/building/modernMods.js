/*
 * building.modernMods - adds the modern facade modules (ribbon windows, curtain-wall grids, balconies, entrance canopy, rooftop units) to
 * spec.modules. Data and placement live in styles/modernModules.js; this node only wires a style to it. Re-running replaces its own modules.
 * Run it after building.setbacks and the roof node (rooftop units sit on the top outline, inside the parapet).
 */
import { defineNode, num, bool, enumOf } from '../../core/define.js';
import { T } from '../../core/types.js';
import { fallbackSpec } from '../../lib/modernpoly.js';
import concreteBlock from './styles/concreteBlock.js';
import curtainWall from './styles/curtainWall.js';
import brickApartment from './styles/brickApartment.js';
import { placeModernModules, isModernModule, dropCovered } from './styles/modernModules.js';

const SPEC = T.BuildingSpec || T.Any;
const STYLES = { concreteBlock, curtainWall, brickApartment };

export default defineNode({
 id: 'building.modernMods',
 title: 'Modern Facade Modules',
 domain: 'building',
 version: 1,
 cost: 'fast',
 inputs: {
  spec: SPEC,
  style: enumOf(['auto', ...Object.keys(STYLES)], 'auto'),
  balconies: num(1, { min: 0, max: 1 }),
  rooftop: num(1, { min: 0, max: 2 }),
  ribbon: bool(true),
  canopy: bool(true)
 },
 outputs: { spec: SPEC },
 run(i, ctx) {
  const s = i.spec || fallbackSpec(ctx.rng);
  const style = STYLES[i.style] || STYLES[s.style] || concreteBlock;
  const mods = placeModernModules(s, style, ctx.rng, { balcony: i.balconies, rooftop: i.rooftop, ribbon: i.ribbon, canopy: i.canopy });
  return { spec: { ...s, modules: [...dropCovered((s.modules || []).filter(m => !isModernModule(m)), mods, s), ...mods] } };
 },
 examples: [
  {
   params: { style: 'brickApartment', balconies: 1 },
   inputs: { spec: { ...fallbackSpec(() => 0.7, { floors: 6 }), footprint: [[-15, -6], [15, -6], [15, 6], [-15, 6]], seed: 3 } },
   expect(o) {
    const m = o.spec.modules;
    if (!m.some(x => x.type === 'balcony')) return 'no balconies';
    if (!m.some(x => x.type === 'canopy' || x.type === 'shopfront')) return 'no canopy or shop front'; /* a shop bay replaces the canopy on its wall (modernModules.js) */
    return m.every(x => Number.isFinite(x.y) && Number.isFinite(x.u)) || 'non-finite module';
   }
  },
  {
   params: { style: 'curtainWall' },
   inputs: { spec: fallbackSpec(() => 0.4, { floors: 12, style: 'curtainWall' }) },
   expect(o) {
    const c = o.spec.modules.filter(x => x.type === 'curtain');
    return c.length === 12 * 4 || 'curtain count ' + c.length;
   }
  },
  {
   params: { style: 'concreteBlock', ribbon: true, rooftop: 1 },
   expect(o) {
    const r = o.spec.modules.filter(x => x.type === 'rooftop');
    return r.every(x => x.wall === -1 && x.pos.length === 2) || 'rooftop shape';
   }
  }
 ]
});
