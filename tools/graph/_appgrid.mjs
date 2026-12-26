/* The window ground as the app makes it: the graph's terrain.riverCarve (lib/erode.js buildStreams + makeCut) on the base height, then field.js blend (terrain.mesh). gen/terrain.js GT.cut only feeds H and the ribbons,
   so a check that reads the grid from makeTerrain().H sees the legacy carve, not the grid the app draws. Call after GT.prep. */
import { makeTerrain } from '../../src/graph/lib/terrainH.js';
import { buildStreams, makeCut } from '../../src/graph/lib/erode.js';
import { blend } from '../../src/macro/field.js';
export const appGrid = (T, noise, SC, GT) => {
 const tU = makeTerrain(T, { noise, SC, GT: { dh: (x, z) => GT.dh(x, z), cut: (x, z, h) => h, ht: () => null } }), hb = (x, z) => tU.Hu(x, z), ST = buildStreams(T, hb), cut = makeCut(ST);
 const Hd = ST ? (x, z) => cut(x, z, hb(x, z)) : hb;
 /* the grid's vertices with the river banks faired (graph/sinks/terrain.js does it on the app's grid); for a vertex position only */
 const P = new Float32Array(301 * 301 * 3); for (let v = 0; v < 301 * 301; v++) { const x = (v % 301) * 3 - 450, z = Math.floor(v / 301) * 3 - 450; P[v * 3] = x; P[v * 3 + 1] = blend(T, x, z, Hd); P[v * 3 + 2] = z; }
 GT.fairBanks?.(P);
 return (x, z) => P[(Math.round((z + 450) / 3) * 301 + Math.round((x + 450) / 3)) * 3 + 1];
};
