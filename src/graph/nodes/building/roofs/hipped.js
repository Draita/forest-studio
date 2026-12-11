/* roofs/hipped - four-slope roof (rectangles analytic, other outlines by the straight skeleton). See roofs/ridge.js, roofs/skeleton.js. */
import { ridgeRoof } from './ridge.js';

export const buildHipped = (ring, p) => ridgeRoof(ring, p, 'hip');
