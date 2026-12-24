/* the e1 window (mtnH 1500, scene seed default) built in node: GT.build with the real streams (MF.riv + MF.rivs). Prints each stream's numbers; returns the group. */
import './_docstub.mjs';
import * as THREE from 'three';
import { macroGrid } from '../../src/macro/height.js';
import { sampler, pickWindow } from '../../src/macro/sample.js';
import { windowRiver, windowRivers } from '../../src/macro/rivers.js';
import { MF, riverT } from '../../src/macro/field.js';
import { makeTerrain, decodeSculpt, TERRAIN_DEF } from '../../src/graph/lib/terrainH.js';
import { createNoise2D } from '../../src/graph/lib/noise.js';
import { mul } from '../../src/lib/util.js';
const { GT } = await import(process.env.OLD ? '../../src/gen/_terrain_old.js' : '../../src/gen/terrain.js'); /* OLD=1: the copy of the terrain before the river work (a temporary src/gen/_terrain_old.js) */
export function e1() {
 const W = { seed: 1, size: 10000, mtnH: 1500, mtnScale: 1, erosion: 0.6 }, g = macroGrid(W), pw = pickWindow(g), sm = sampler(g, pw), L0 = sm.alt(0, 0), S2 = sampler(g, { wx: pw.wx, wz: pw.wz, L0 });
 MF.M = S2.M; MF.key = 'e1'; MF.riv = windowRiver(g, pw.wx, pw.wz); MF.rivs = windowRivers(g, pw.wx, pw.wz); MF.lyr = { treeline: 1000, snowline: 1150, cover: 0.6, L0, expo: () => 1 };
 const T = riverT({ ...TERRAIN_DEF, macro: true }), noise = createNoise2D(mul(T.seed * 7919)), SC = decodeSculpt('');
 GT.prep(T, noise, makeTerrain(T, { noise, SC, GT }).Hu);
 const t = makeTerrain(T, { noise, SC, GT }), N1 = 301, pos = new Float32Array(N1 * N1 * 3);
 for (let iz = 0, p = 0; iz < N1; iz++) for (let ix = 0; ix < N1; ix++, p++) { const x = ix * 3 - 450, z = iz * 3 - 450; pos.set([x, t.H(x, z), z], p * 3); }
 const Hg = t.Hg(pos), tCol = t.tCol(Hg), group = new THREE.Group();
 GT.build({ THREE, group, Hg, tCol, snow: new THREE.MeshBasicMaterial(), base: pos, carve() {} });
 return { T, t, GT, group, MF, pw, L0, pos, Hg };
}
if (process.argv[1].endsWith('_e1build.mjs')) {
 const r = e1(); console.log('riv', !!r.MF.riv, 'rivs', r.MF.rivs?.length, 'riverMore', r.T?.riverMore?.length, 'riverEdge', r.T?.riverEdge);
 console.log('lens', JSON.stringify(r.GT.lens())); for (const [k, v] of [['riv', r.MF.riv], ...(r.MF.rivs ?? []).map((v, i) => ['rivs' + i, v])]) { let d = 1e9, sp = []; v.path.forEach((p, i) => { d = Math.min(d, Math.hypot(p[0] - 0, p[1] - 450)); if (i) sp.push(Math.hypot(p[0] - v.path[i - 1][0], p[1] - v.path[i - 1][1])); }); console.log(k, 'pts', v.path.length, 'w', v.w?.toFixed?.(1), 'we', v.we, 'point spacing m', (sp.reduce((a, b) => a + b, 0) / sp.length).toFixed(1), 'nearest to (0,450):', d.toFixed(0), 'first', v.path[0].map(Math.round), 'last', v.path.at(-1).map(Math.round)); }
 r.group.children.forEach((m, i) => console.log(i, m.name, m.geometry.attributes.position.count, 'attrs', Object.keys(m.geometry.attributes).join(',')));
}
