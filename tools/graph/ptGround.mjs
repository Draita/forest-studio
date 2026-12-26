/* What Render mode's ground (src/macro/tracer.js build) is made of for a camera, without a graphics card: the chunk meshes, the bands of the view, the steep patches and the rock tiles, by the same functions and numbers as build().
   Used by macro-tracer-texels.mjs (the table of texels by distance) and macro-tracer-normal-check.mjs. */
import fs from 'node:fs';
import { macroGrid } from '../../src/macro/height.js';
import { sampler, pickWindow } from '../../src/macro/sample.js';
import { selectChunks, NV, NC, chunkIndex } from '../../src/macro/chunkgrid.js';
import { fillMacro } from '../../src/macro/chunkFill.js';
import { splitSeen } from '../../src/macro/tracerCells.js';
import { planSteep } from '../../src/macro/tracerSteep.js';
import { horizonTable, cameraVis, HALF_W } from '../../src/macro/tracerPlan.js';
import { viewPlan, joinMeshes, underWindow, WIN } from '../../src/macro/tracerWindow.js';
import './_docstub.mjs';
import * as THREE from 'three';
import { MF } from '../../src/macro/field.js';
import { windowRiver, windowRivers } from '../../src/macro/rivers.js';
import { makeTerrain, decodeSculpt, TERRAIN_DEF } from '../../src/graph/lib/terrainH.js';
import { createNoise2D } from '../../src/graph/lib/noise.js';
import { mul } from '../../src/lib/util.js';
import { appGrid } from './_appgrid.mjs';
import { tileWant } from '../../src/macro/rockTiles.js';
import { setRockPhoto } from '../../src/macro/rockPhoto.js';
import { buildTileSet, sinkChunks, tileTiers, tileBytes, TILE_ATLAS_PX, TILE_PAGES, TILE_VIS_R } from '../../src/macro/tracerTiles.js';
import { CAP, PIC_W, DMAX, GROUND_TIERS } from '../../src/macro/tracerNormal.js';
const unit = v => { const l = Math.hypot(...v); return v.map(c => c / l); }, cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const { GT } = await import('../../src/gen/terrain.js');
/* cameras of the pictures (the mountain scene, seed 1): name, eye, target (heights over the ground, as in the scene files), focal length */
export const CAMS = { v: [[0, 420, 0], [-800, 0, 680], 35], k: [[0, 60, 0], [-67, 240, -2275], 35], c10: [[-3501.4, 38.34, 3201.24], [-3508.21, 4.63, 3208.42], 28], c40: [[-3489.92, 86.37, 3175.7], [-3517.15, 30.37, 3204.4], 28] };
/* the same where a person stands, on the window ground: at the river (e1, rA), in the forest (wood) and over a bank (bank) */
export const NEAR_CAMS = { e1: [[-15, 3, 440], [60, 0, 456], 24], rA: [[5, 3, 395], [25, 0, 369], 24], wood: [[-120, 1.7, -60], [-150, 1, -20], 35], bank: [[40, 22, -30], [90, 0, -170], 28] };
setRockPhoto(new Uint8Array(fs.readFileSync(new URL('../../assets/textures/rock_cliff_height_512.bin', import.meta.url))));
let W0 = null;
export function groundWorld() {
 if (W0) return W0;
 const g = macroGrid({ seed: 1, size: 10000, mtnH: 1500, mtnScale: 1, erosion: 0.6 }), pw = pickWindow(g), L0 = sampler(g, pw).alt(0, 0), S = sampler(g, { wx: pw.wx, wz: pw.wz, L0 });
 return (W0 = { g, S, wx: pw.wx, wz: pw.wz, E: { S, grid: g, world: { wx: pw.wx, wz: pw.wz, L0 }, lyr: { treeline: 1000, snowline: 1150, cover: 0.6, L0, expo: () => 0.5, scree: S.scree } }, ...windowMesh(g, S, pw, L0) });
}
/* the window ground as the app draws it: the 3 m grid with the vertices under the river sunk, and the river's bank ribbons (as macro-window-seam-check.mjs) */
function windowMesh(g, S, pw, L0) {
 const N1 = 301;
 MF.M = S.M; MF.key = 'ptGround'; MF.riv = windowRiver(g, pw.wx, pw.wz); MF.rivs = windowRivers(g, pw.wx, pw.wz); MF.lyr = { treeline: 1000, snowline: 1150, cover: 0.6, L0, expo: () => 0.5, scree: S.scree };
 const T = { ...TERRAIN_DEF, seed: 5, stream: true, macro: true }, noise = createNoise2D(mul(T.seed * 7919)), SC = decodeSculpt('');
 GT.prep(T, noise, makeTerrain(T, { noise, SC, GT }).Hu);
 const t = makeTerrain(T, { noise, SC, GT }), pos = new Float32Array(N1 * N1 * 3), HA = appGrid(T, noise, SC, GT);
 for (let iz = 0, p = 0; iz < N1; iz++) for (let ix = 0; ix < N1; ix++, p++) pos.set([ix * 3 - 450, HA(ix * 3 - 450, iz * 3 - 450), iz * 3 - 450], p * 3);
 const Hg = t.Hg(pos), tc = t.tCol(Hg), color = new Float32Array(pos.length), group = new THREE.Group(), bank = new THREE.MeshBasicMaterial(), snow = new THREE.MeshBasicMaterial();
 GT.build({ THREE, group, Hg, tCol: tc, snow, bank, base: pos, carve() {} });
 const geo = new THREE.BufferGeometry(), index = [];
 for (let j = 0; j < N1 - 1; j++) for (let i = 0; i < N1 - 1; i++) { const a = j * N1 + i; index.push(a, a + N1, a + 1, a + 1, a + N1, a + N1 + 1); }
 geo.setAttribute('position', new THREE.BufferAttribute(pos.slice(), 3)); geo.setIndex(index); geo.computeVertexNormals(); /* from the unsunk grid, as terrainField.js carve */
 for (let i = 0; i < pos.length; i += 3) color.set(tc(pos[i], pos[i + 2], pos[i + 1]), i);
 const sunk = pos.slice(); for (const i of GT.snk ?? []) sunk[i * 3 + 1] -= 3;
 const banks = group.children.filter(m => m.userData.ptMat).map(m => ({ position: m.geometry.attributes.position.array, normal: m.geometry.attributes.normal.array, color: m.geometry.attributes.color.array, index: m.geometry.index.array }));
 return { win: joinMeshes([{ position: sunk, normal: geo.attributes.normal.array, color, index: Uint32Array.from(index) }, ...banks]), banks, river: group.children, snow, bank, gridTris: index.length / 3, Ht: (x, z) => GT.ht(x, z, Hg) ?? Hg(x, z) };
}
export function ptGround(o, t, focal, { splits } = {}) { /* splits: 0 = without the finer cells on steep rock (tracerCells.js) */
 const w = groundWorld(), { S, wx, wz, win, Ht } = w, E = { ...w.E, Ht }, inW = (x, z) => Math.max(Math.abs(x), Math.abs(z)) < WIN; [o, t] = [o, t].map(v => [v[0], v[1] + (inW(v[0], v[2]) ? Ht(v[0], v[2]) : S.top(v[0], v[2], 1.2)), v[2]]);
 const p = { x: o[0], y: o[1], z: o[2] }, fwd = unit(t.map((v, i) => v - o[i])), right = unit(cross(fwd, [0, 1, 0])), up = cross(right, fwd), tanV = (0.5 * 35) / 1.5 / focal, tanH = tanV * 1.5, B = { fwd, right, up, tanV, tanH }, Wp = (PIC_W * HALF_W) / tanH;
 const { bands, tiers: vt } = viewPlan(p, B, Wp, (x, z) => (inW(x, z) ? Ht(x, z) : S.M(x, z)));
 const hz = horizonTable(p, S.M, { maxD: DMAX }), vis = cameraVis(p, B, hz, { widen: 1.25 });
 const fl = Math.hypot(fwd[0], fwd[2]), T0 = buildTileSet(E, p, { x: fwd[0] / fl, z: fwd[2] / fl }), ts = T0.tiles ? T0 : null, sel = splitSeen(selectChunks(-wx, -wz, p.x, p.y, p.z, CAP, S.M(p.x, p.z), ts ? tileWant(ts.list) : null), { cx: -wx, cz: -wz, M: S.M, p, vis, pix: (2 * tanH) / PIC_W, splits }).sel, IDX = chunkIndex(), nc = sel.length * NV, nC = (sel.length * IDX.length) / 3, n = nc + win.position.length / 3, nK = nC + win.index.length / 3, P = new Float32Array((n + (ts?.nv ?? 0)) * 3), N = new Float32Array(P.length), C = new Float32Array(P.length).fill(1) /* the vertex colours */, I = new Uint32Array((nK + (ts?.nt ?? 0)) * 3), cell = new Float32Array(sel.length);
 P.set(win.position, nc * 3); N.set(win.normal, nc * 3); C.set(win.color, nc * 3); for (let i = 0; i < win.index.length; i++) I[nC * 3 + i] = win.index[i] + nc;
 sel.forEach((c, s) => { const at = (A, k) => A.subarray(s * NV * k, (s + 1) * NV * k); fillMacro(E, c, { pos: at(P, 3), nor: at(N, 3), col: at(C, 3), uv: new Float32Array(NV * 2) }); for (let i = 0; i < IDX.length; i++) I[s * IDX.length + i] = IDX[i] + s * NV; cell[s] = c.size / 32; });
 const y = Float32Array.from({ length: nc }, (_, v) => P[v * 3 + 1]); sinkChunks(ts, sel, P, NV, NC, -wx - 5000, -wz - 5000);
 const sunk = y.map((h, v) => +(h - P[v * 3 + 1] > 0.5)), skip = k => k < nC && ((sunk[I[k * 3]] && sunk[I[k * 3 + 1]] && sunk[I[k * 3 + 2]]) || underWindow(P, I[k * 3], I[k * 3 + 1], I[k * 3 + 2]));
 if (ts) { P.set(ts.pos, n * 3); N.set(ts.nor, n * 3); C.set(ts.col, n * 3); for (let i = 0; i < ts.nt * 3; i++) I[nK * 3 + i] = ts.idx[i] + n; }
 const tiers = vt ?? GROUND_TIERS, nt = I.length / 3, plan = planSteep(P, N, I, nt, { cx: p.x, cz: p.z, cy: p.y, back: true, vis, tiers, skip, kind: k => (k >= nC && k < nK ? 'w' : ''), ...(ts && { tile: { force: k => k >= nK, tiers: tileTiers(ts.dmin, Wp), px: TILE_ATLAS_PX, pages: TILE_PAGES, vis: cameraVis(p, B, hz, { widen: 1.25, r: TILE_VIS_R }) } }) }), pages = plan.atlases.filter(a => a.tile && a.nv).length;
 return { ...w, p, ts, nC, nK, skip, tileMB: ts ? tileBytes(pages) / 1048576 : 0, B, Wp, bands, vis, sel, P, N, C, I, nt, cell, perChunk: IDX.length / 3, tiers, plan, pixRad: (2 * tanH) / PIC_W };
}
