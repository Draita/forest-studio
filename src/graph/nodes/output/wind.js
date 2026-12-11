/*
 * output/wind - the wind state for its consumers (tree sway shader, grass, snowfall, blown snow, fog drift, the path tracer's time sample): atmosphere.windField in, the same T.Wind out with every field filled in,
 * (the sway setting S.wind.sway stays with the sliders main.js passes to setWind). world.wind() reads this node's `wind`; sinks/windsway.js setWind(wind, sway) and lib/windstate.js windAt() take it from there.
 * Region / shelter ride along untouched (windMask in lib/windfn.js is what every consumer evaluates).
 */
import { defineNode } from '../../core/define.js';
import { T } from '../../core/types.js';
import { WIND_DEFAULT } from '../../lib/windfn.js';

export default defineNode({
 id: 'output.wind',
 title: 'Wind Output',
 domain: 'output',
 version: 1,
 cost: 'fast',
 inputs: { wind: T.Wind },
 outputs: { wind: T.Wind },
 run(i) {
  return { wind: { ...WIND_DEFAULT(), ...i.wind } };
 }
});
