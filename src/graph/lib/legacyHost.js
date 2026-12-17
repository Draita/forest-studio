/*
 * legacyHost.js - the one seam between pure legacy.* nodes and today's browser-only code.
 *
 * Node files may not import three.js, the DOM, main.js or the CDN-only npm packages (simplex-noise), because the registry loads every node in plain Node.
 * Whatever today's code needs is handed in here once at boot by the integration step:
 *   setLegacyHost({ GT, createNoise2D, lakeH })
 *     GT             gen/terrain.js GT (module state: erosion field + stream paths; legacy.erosion fills it, legacy.terrain reads dh() / cut())
 *     createNoise2D  from 'simplex-noise'
  *     lakeH(x, z, h, noise)   water.js lkH, the painted-lake height change (optional, identity without it)
 *     ground()       features/groundEnv.js: the scene env of the ground placement nodes (optional);  plantEnv(st)  the plant fit env of sinks/foliage.js (optional)
 * Without a host (plain Node, graph-check) the legacy nodes return typed empty outputs instead of throwing.
 */
let host = {};
export const setLegacyHost = h => {
 host = h || {};
};
export const legacyHost = () => host;
