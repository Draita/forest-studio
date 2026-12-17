// wind plastering: wet snow and rime on the windward side of trunks and limbs (windG / windSync in main.js, applied per tree)
import { LIM } from '../state.js';
// registry entry (src/features.js): defaults, limits and GUI rows per state section, the LIFE builder, the path-tracer switch
export default {
 key: 'wind',
 defaults: { nature: { wind: true, windAmt: 0.7 } },
 lim: { nature: { windAmt: [0, 1] } },
 gui: {
  nature: (f, n) => {
   f.add(n, 'wind').name('Wind snow');
   f.add(n, 'windAmt', ...LIM.nature.windAmt, 0.01).name('  Amount');
  }
 }
};
