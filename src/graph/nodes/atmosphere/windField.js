/*
 * atmosphere/windField - direction, strength and gusts as an analytic wind (T.Wind). Pure: the output is a few numbers, not a grid.
 * Trees, grass, snowfall and fog drift evaluate it with windSig(w, x, z, t) from src/graph/lib/windfn.js (sum of sines on a scrolling gust front).
 * A Region with shelter > 0 calms the wind inside it (a leeward side).
 */
import { defineNode, num, region, bool } from '../../core/define.js';
import { T } from '../../core/types.js';

export default defineNode({
 id: 'atmosphere.windField',
 title: 'Wind Field',
 domain: 'atmosphere',
 version: 1,
 cost: 'fast',
 time: true,
 inputs: {
  direction: num(30, { min: -180, max: 180, step: 1, unit: '°' }),
  strength: num(1, { min: 0, max: 3, step: 0.01 }),
  frequency: num(0.3, { min: 0.05, max: 2, step: 0.01, unit: 'Hz' }),
  gusts: num(0.5, { min: 0, max: 1, step: 0.01 }),
  gustFrequency: num(0.045, { min: 0.005, max: 0.3, step: 0.001, unit: 'Hz' }),
  speed: num(9, { min: 1, max: 40, step: 0.1, unit: 'm/s' }),
  shelter: num(0, { min: 0, max: 1, step: 0.01 }),
  useRegion: bool(false),
  mask: region()
 },
 outputs: { wind: T.Wind },
 run(i) {
  const a = (i.direction * Math.PI) / 180;
  const rg = i.mask;
  return {
   wind: {
    amp: i.strength,
    dir: [Math.cos(a), Math.sin(a)],
    freq: i.frequency,
    gust: i.gusts,
    gustFreq: i.gustFrequency,
    scroll: i.speed,
    region: i.useRegion ? { cx: rg.cx, cz: rg.cz, rMin: rg.rMin, rMax: rg.rMax, a0: rg.a0, a1: rg.a1 } : null,
    shelter: i.useRegion ? i.shelter : 0
   }
  };
 }
});
