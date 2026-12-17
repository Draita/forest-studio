/* roofs/halfHipped - gable roof with a short hip at each end (jerkinhead). See roofs/ridge.js. */
import { ridgeRoof } from './ridge.js';

export const buildHalfHipped = (ring, p) => ridgeRoof(ring, p, 'half');
