/* roofs/flat - flat deck with a parapet (wraps roofs/parapetFlat.js, which the modern-styles agent owns). */
import { buildParapetFlat } from './parapetFlat.js';

export const buildFlat = (ring, p = {}) => buildParapetFlat(ring, { parapet: p.parapet ?? 0.5, thickness: p.thickness ?? 0.25 });
