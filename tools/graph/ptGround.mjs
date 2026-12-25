/* What Render mode's ground (src/macro/tracer.js build) is made of for a camera, without a graphics card: the chunk meshes, the bands of the view, the steep patches and the rock tiles, by the same functions and numbers as build().
   Used by macro-tracer-texels.mjs (the table of texels by distance) and macro-tracer-normal-check.mjs. */
import fs from 'node:fs';
import { macroGrid } from '../../src/macro/height.js';
import { sampler, pickWindow } from '../../src/macro/sample.js';
import { selectChunks, NV, NC, chunkIndex } from '../../src/macro/chunkgrid.js';
import { fillMacro } from '../../src/macro/chunkFill.js';
import { planSteep } from '../../src/macro/tracerSteep.js';
import { footprint, planBands, steepTiers, horizonTable, cameraVis, HALF_W } from '../../src/macro/tracerPlan.js';
import { tileWant } from '../../src/macro/rockTiles.js';
import { setRockPhoto } from '../../src/macro/rockPhoto.js';
import { buildTileSet, sinkChunks, tileTiers, tileBytes, TILE_ATLAS_PX, TILE_PAGES, TILE_VIS_R } from '../../src/macro/tracerTiles.js';
import { CAP, PIC_W, DMAX, BAND_TEXELS, GROUND_TIERS, STEEP_PX } from '../../src/macro/tracerNormal.js';
const unit = v => { const l = Math.hypot(...v); return v.map(c => c / l); }, cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
/* cameras of the pictures (the mountain scene, seed 1): name, eye, target (heights over the ground, as in the scene files), focal length */
export const CAMS = { v: [[0, 420, 0], [-800, 0, 680], 35], k: [[0, 60, 0], [-67, 240, -2275], 35], c10: [[-3501.4, 38.34, 3201.24], [-3508.21, 4.63, 3208.42], 28], c40: [[-3489.92, 86.37, 3175.7], [-3517.15, 30.37, 3204.4], 28] };
setRockPhoto(new Uint8Array(fs.readFileSync(new URL('../../assets/textures/rock_cliff_height_512.bin', import.meta.url))));
let W0 = null;
export function groundWorld() {
 if (W0) return W0;
 const g = macroGrid({ seed: 1, size: 10000, mtnH: 1500, mtnScale: 1, erosion: 0.6 }), pw = pickWindow(g), L0 = sampler(g, pw).alt(0, 0), S = sampler(g, { wx: pw.wx, wz: pw.wz, L0 });
 return (W0 = { g, S, wx: pw.wx, wz: pw.wz, E: { S, grid: g, world: { wx: pw.wx, wz: pw.wz, L0 }, lyr: { treeline: 1000, snowline: 1150, cover: 0.6, L0, expo: () => 0.5, scree: S.scree } } });
}
export function ptGround(o, t, focal) {
 const w = groundWorld(), { S, wx, wz, E } = w; [o, t] = [o, t].map(v => [v[0], v[1] + S.top(v[0], v[2], 1.2), v[2]]);
 const p = { x: o[0], y: o[1], z: o[2] }, fwd = unit(t.map((v, i) => v - o[i])), right = unit(cross(fwd, [0, 1, 0])), up = cross(right, fwd), tanV = (0.5 * 35) / 1.5 / focal, tanH = tanV * 1.5, B = { fwd, right, up, tanV, tanH }, Wp = (PIC_W * HALF_W) / tanH;
 const rays = []; for (let j = 0; j <= 32; j++) for (let i = 0; i <= 32; i++) { const a = (i / 16 - 1) * tanH, b = (j / 16 - 1) * tanV; rays.push(unit(fwd.map((f, k) => f + right[k] * a + up[k] * b))); }
 let bands = planBands(footprint(p, rays, S.M, DMAX), { W: Wp, dmaxCap: DMAX, budget: BAND_TEXELS }); if (bands && !bands.bands.length) bands = null;
 const hz = horizonTable(p, S.M, { maxD: DMAX }), vis = cameraVis(p, B, hz, { widen: 1.25 });
 const fl = Math.hypot(fwd[0], fwd[2]), T0 = buildTileSet(E, p, { x: fwd[0] / fl, z: fwd[2] / fl }), ts = T0.tiles ? T0 : null, sel = selectChunks(-wx, -wz, p.x, p.y, p.z, CAP, S.M(p.x, p.z), ts ? tileWant(ts.list) : null), IDX = chunkIndex(), n = sel.length * NV, nK = (sel.length * IDX.length) / 3, P = new Float32Array((n + (ts?.nv ?? 0)) * 3), N = new Float32Array(P.length), I = new Uint32Array((nK + (ts?.nt ?? 0)) * 3), cell = new Float32Array(sel.length);
 sel.forEach((c, s) => { const at = (A, k) => A.subarray(s * NV * k, (s + 1) * NV * k); fillMacro(E, c, { pos: at(P, 3), nor: at(N, 3), col: new Float32Array(NV * 3), uv: new Float32Array(NV * 2) }, true); for (let i = 0; i < IDX.length; i++) I[s * IDX.length + i] = IDX[i] + s * NV; cell[s] = c.size / 32; });
 const y = Float32Array.from({ length: n }, (_, v) => P[v * 3 + 1]); sinkChunks(ts, sel, P, NV, NC, -wx - 5000, -wz - 5000);
 const sunk = y.map((h, v) => +(h - P[v * 3 + 1] > 0.5)), skip = k => k < nK && sunk[I[k * 3]] && sunk[I[k * 3 + 1]] && sunk[I[k * 3 + 2]];
 if (ts) { P.set(ts.pos, n * 3); N.set(ts.nor, n * 3); for (let i = 0; i < ts.nt * 3; i++) I[nK * 3 + i] = ts.idx[i] + n; }
 const tiers = bands ? steepTiers(bands.dmin, { W: Wp, n: 4, dmax: DMAX, px: STEEP_PX }) : GROUND_TIERS, nt = I.length / 3, plan = planSteep(P, N, I, nt, { cx: p.x, cz: p.z, cy: p.y, back: true, vis, tiers, skip, ...(ts && { tile: { force: k => k >= nK, tiers: tileTiers(ts.dmin, Wp), px: TILE_ATLAS_PX, pages: TILE_PAGES, vis: cameraVis(p, B, hz, { widen: 1.25, r: TILE_VIS_R }) } }) }), pages = plan.atlases.filter(a => a.tile && a.nv).length;
 return { ...w, p, ts, nK, skip, tileMB: ts ? tileBytes(pages) / 1048576 : 0, B, Wp, bands, vis, sel, P, N, I, nt, cell, perChunk: IDX.length / 3, tiers, plan, pixRad: (2 * tanH) / PIC_W };
}
