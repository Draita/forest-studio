/* The window ground as the app makes it: the graph's terrain.riverCarve (lib/erode.js buildStreams + makeCut) on the base height, then field.js blend (terrain.mesh). gen/terrain.js GT.cut only feeds H and the ribbons,
   so a check that reads the grid from makeTerrain().H sees the legacy carve, not the grid the app draws. Call after GT.prep. */
import { makeTerrain } from '../../src/graph/lib/terrainH.js';
import { buildStreams, makeCut } from '../../src/graph/lib/erode.js';
import { blend } from '../../src/macro/field.js';
export const appGrid = (T, noise, SC, GT) => {
 const tU = makeTerrain(T, { noise, SC, GT: { dh: (x, z) => GT.dh(x, z), cut: (x, z, h) => h, ht: () => null } }), hb = (x, z) => tU.Hu(x, z), ST = buildStreams(T, hb), cut = makeCut(ST);
 const Hd = ST ? (x, z) => cut(x, z, hb(x, z)) : hb;
 return (x, z) => blend(T, x, z, Hd);
};
