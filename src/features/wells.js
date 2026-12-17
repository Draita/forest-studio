// tree wells + litter under the stands (wells / wellGeo in main.js, applied per tree); the floor layer also scales with it
import { LIM } from '../state.js';
// registry entry (src/features.js): defaults, limits and GUI rows per state section, the LIFE builder, the path-tracer switch
export default {
 key: 'under',
 defaults: { nature: { under: true, underAmt: 0.8 } },
 lim: { nature: { underAmt: [0, 1] } },
 gui: {
  nature: (f, n) => {
   f.add(n, 'under').name('Under trees');
   f.add(n, 'underAmt', ...LIM.nature.underAmt, 0.01).name('  Amount');
  }
 }
};
