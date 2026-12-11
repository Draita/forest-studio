/* roofs/gabled - ridge roof with vertical gable walls. See roofs/ridge.js. */
import { ridgeRoof } from './ridge.js';

export const buildGabled = (ring, p) => ridgeRoof(ring, p, 'gable');
