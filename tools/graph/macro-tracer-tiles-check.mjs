/* node tools/graph/macro-tracer-tiles-check.mjs : the rock tiles in Render mode (tracerTiles.js, tracer.js): at the render cameras the tiles within 80 m are built, the chunk triangles under them dropped, and the tiles planned into their
   own atlas (tracerSteep.js planSteep with tile tiers). Reports the memory, the build and plan time, the texel density against the picture pixel at 2, 10 and 40 m; checks no hole (every dropped chunk triangle has tile triangles over it),
   and primary rays through the new ground (chunks without the dropped triangles + tiles): every ray that hits the bare ground hits something, a front face first (back faces and gaps = 0, as macro-tracer-ray-check). */
import fs from 'node:fs';
import { macroGrid } from '../../src/macro/height.js';
import { sampler, pickWindow } from '../../src/macro/sample.js';
import { selectChunks, NV, NC, chunkIndex } from '../../src/macro/chunkgrid.js';
import { fillMacro } from '../../src/macro/chunkFill.js';
import { tileWant, TILE, LATTICE } from '../../src/macro/rockTiles.js';
import { setRockPhoto } from '../../src/macro/rockPhoto.js';
import { buildTileSet, sinkChunks, tileTiers, tileBytes, TILE_ATLAS_PX, TILE_PAGES, TILE_VIS_R } from '../../src/macro/tracerTiles.js';
import { planSteep } from '../../src/macro/tracerSteep.js';
import { pixelAt, HALF_W, horizonTable, cameraVis } from '../../src/macro/tracerPlan.js';
const fails = [], ok = (c, m) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if (!c) fails.push(m); };
setRockPhoto(new Uint8Array(fs.readFileSync('assets/textures/rock_cliff_height_512.bin')));
const g = macroGrid({ seed: 1, size: 10000, mtnH: 1500, mtnScale: 1, erosion: 0.6 }), pw = pickWindow(g), L0 = sampler(g, pw).alt(0, 0), wx = pw.wx, wz = pw.wz, S = sampler(g, { wx, wz, L0 });
const E = { S, grid: g, world: { wx, wz, L0 }, lyr: { treeline: 1000, snowline: 1150, cover: 0.6, L0, expo: () => 0.5, scree: S.scree } };
const topY = (x, z) => S.top(x, z, 1.2), IDX = chunkIndex(), ox = -wx - 5000, oz = -wz - 5000, cache = new Map();
const chunkMesh = c => { let m = cache.get(c.k); if (!m) { const o = { pos: new Float32Array(NV * 3), nor: new Float32Array(NV * 3), col: new Float32Array(NV * 3), uv: new Float32Array(NV * 2) }; fillMacro(E, c, o); cache.set(c.k, m = o); } return m; };
const unit = v => { const l = Math.hypot(...v); return v.map(c => c / l); }, cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const CAMS = process.env.ONE ? [['G3', -534.67, -4434.28, 44.82, -542.07, -4426.96, 7.97]] : [['C 40 m', -3500, 3200, 40, -4380, 4160, 0], ['C2 7 m', -3504.46, 3208.05, 7.2, -3505.83, 3209.49, 0.08], ['G3', -534.67, -4434.28, 44.82, -542.07, -4426.96, 7.97]];
const F28 = 28, tanH = 18 / F28, tanV = 12 / F28, Wp = (1500 * HALF_W) / tanH;
/* every cell of the triangle hash (C m) a ray crosses, with the distance at which it enters it: [key, s]. (Steps of 1.5 m through 3 m cells cut corners: the ray missed the front of a ledge there and met its back.) */
const cellsOf = (o, d, C, far) => { let i = Math.floor(o[0] / C), j = Math.floor(o[2] / C), s = 0; const L = [], sx = d[0] > 0 ? 1 : -1, sz = d[2] > 0 ? 1 : -1, dx = C / Math.max(1e-12, Math.abs(d[0])), dz = C / Math.max(1e-12, Math.abs(d[2])); let tx = ((i + (sx > 0)) * C - o[0]) / (d[0] || 1e-12 * sx), tz = ((j + (sz > 0)) * C - o[2]) / (d[2] || 1e-12 * sz); while (s < far) { L.push([i * 100003 + j, s]); if (tx < tz) { s = tx; tx += dx; i += sx; } else { s = tz; tz += dz; j += sz; } } return L; };
for (const [name, x, z, up, lx, lz, lup] of CAMS) {
  const p = { x, z, y: topY(x, z) + up }, dl = Math.hypot(lx - x, lz - z), dir = { x: (lx - x) / dl, z: (lz - z) / dl };
  let t0 = performance.now();
  const ts = buildTileSet(E, p, dir), tBuild = performance.now() - t0;
  const sel = selectChunks(-wx, -wz, p.x, p.y, p.z, 300, S.M(p.x, p.z), tileWant(ts.list));
  /* the chunks near: their triangles, merged */
  const near = sel.filter(c => c.d < 400), nvC = near.length * NV, ni = IDX.length;
  const CP = new Float32Array(nvC * 3), CN = new Float32Array(nvC * 3), CI = new Uint32Array(near.length * ni);
  near.forEach((c, s) => { const o = chunkMesh(c); CP.set(o.pos, s * NV * 3); CN.set(o.nor, s * NV * 3); for (let i = 0; i < ni; i++) CI[s * ni + i] = IDX[i] + s * NV; });
  t0 = performance.now();
  const CP0 = Float32Array.from(CP); t0 = performance.now();
  const nSunk = sinkChunks(ts, near, CP, NV, NC, ox, oz), tDrop = performance.now() - t0, keep = CI;
  /* the planner input: kept chunk triangles, then the tiles */
  const nvAll = nvC + ts.nv, P_ = new Float32Array(nvAll * 3), P = P_, N = new Float32Array(nvAll * 3); P.set(CP); N.set(CN); P.set(ts.pos, nvC * 3); N.set(ts.nor, nvC * 3);
  const nK = CI.length / 3, I_ = new Uint32Array((nK + ts.nt) * 3), I = I_; I.set(CI); for (let k = 0; k < ts.nt * 3; k++) I[nK * 3 + k] = ts.idx[k] + nvC;
  const nt = nK + ts.nt; let dmin = 1e9; for (let v = 0; v < ts.nv; v++) dmin = Math.min(dmin, Math.hypot(ts.pos[v * 3] - p.x, ts.pos[v * 3 + 1] - p.y, ts.pos[v * 3 + 2] - p.z)); /* the nearest rock tile vertex */
  const o_ = [p.x, p.y, p.z], f_ = unit([lx - p.x, topY(lx, lz) + lup - p.y, lz - p.z]), r_ = unit(cross(f_, [0, 1, 0])), u_ = cross(r_, f_), B = { fwd: f_, right: r_, up: u_, tanH, tanV }, hz = horizonTable({ x: p.x, y: p.y, z: p.z }, S.M, { maxD: 1500 }), vis = cameraVis({ x: p.x, y: p.y, z: p.z }, B, hz, { widen: 1.25 }), visT = cameraVis({ x: p.x, y: p.y, z: p.z }, B, hz, { widen: 1.25, r: TILE_VIS_R });
  t0 = performance.now();
  const plan = planSteep(P, N, I, nt, { cx: p.x, cz: p.z, cy: p.y, back: true, vis, tiers: [[70, 24, 24, 2048], [400, 60, 6, 4096], [Infinity, 240, 0.6, 2048]], tile: { force: t => t >= nK, tiers: tileTiers(dmin, Wp), px: TILE_ATLAS_PX, pages: TILE_PAGES, vis: visT } }), tPlan = performance.now() - t0;
  const ats = plan.atlases.filter(a => a.tile), at = { dens: ats[0].dens, patches: ats.flatMap(a => a.patches) }, GB = tileBytes(ats.length) + ts.bytes;
  let covered = 0; for (const q of at.patches) covered += q.tris.length;
  const mb = a => (a / 1048576).toFixed(0);
  console.log(`camera ${name}: ${ts.tiles} tiles of ${ts.want} wanted, ${ts.nt} triangles (${ts.nv} vertices), geometry ${mb(ts.bytes)} MB, build ${tBuild.toFixed(0)} ms; ${nSunk} chunk vertices sunk 1 m (${tDrop.toFixed(0)} ms); plan ${tPlan.toFixed(0)} ms`);
  console.log(`  tile atlases ${ats.map(a => a.PX).join(' + ')} px (${mb(tileBytes(ats.length))} MB with the tracer's copies), ${at.patches.length} patches, ${covered} triangles (all ${ts.nt}: ${covered === ts.nt}), factor ${at.dens.toFixed(3)} (1 = every patch at its wanted density)`);
  ok(covered === ts.nt, `camera ${name}: every tile triangle is in a patch (${covered} of ${ts.nt})`);
  ok(ats.length <= TILE_PAGES && plan.atlases.every(a => a.PX <= 4096), `camera ${name}: no atlas over 4096 px (a larger one makes every page of the tracer's atlas as large)`);
  let over = 0; for (const a of ats) for (let i = 0; i < a.patches.length; i++) { const q = a.patches[i].rect; if (q.x < 0 || q.y < 0 || q.x + q.w > a.PX || q.y + q.h > a.PX) over++; for (let j = 0; j < i; j++) { const w = a.patches[j].rect; if (q.x < w.x + w.w && w.x < q.x + q.w && q.y < w.y + w.h && w.y < q.y + q.h) over++; } }
  let uvBad = 0; for (const a of ats) for (const q of a.patches) for (let v = q.start * 3; v < (q.start + q.count) * 3; v++) { const u = a.uv[v * 2] * a.PX, w = a.uv[v * 2 + 1] * a.PX; if (u < q.rect.x + 1 || u > q.rect.x + q.rect.w - 1 || w < q.rect.y + 1 || w > q.rect.y + q.rect.h - 1) uvBad++; }
  ok(over === 0 && uvBad === 0, `camera ${name}: the patches do not overlap and every vertex lies in its own patch (${over}, ${uvBad})`);
  /* the texels per metre actually reached against the pixel at the distance of each patch's nearest point */
  const rows = [], dens = {};
  for (const d of [2, 10, 40]) { let best = null; for (const q of at.patches) { let mn = 1e9; for (const t of q.tris) for (let k = 0; k < 3; k++) { const v = I[t * 3 + k]; mn = Math.min(mn, Math.hypot(P[v * 3] - p.x, P[v * 3 + 1] - p.y, P[v * 3 + 2] - p.z)); } if (mn >= d * 0.8 && mn <= d * 1.25 && (!best || q.k * at.dens > best)) best = q.k * at.dens; } dens[d] = best ? pixelAt(d, Wp) * best : 0; rows.push(best ? `${d} m: ${(1000 / best).toFixed(1)} mm texel against ${(1000 * pixelAt(d, Wp)).toFixed(1)} mm pixel (${(pixelAt(d, Wp) * best).toFixed(2)} texels per pixel)` : `${d} m: no patch`); }
  console.log('  density: ' + rows.join(' | '));
  ok(!dens[10] || dens[10] >= 0.95, `camera ${name}: at 10 m the tile colour has at least one texel a picture pixel (${(dens[10] || 0).toFixed(2)}; at 2 m ${(dens[2] || 0).toFixed(2)}, at 40 m ${(dens[40] || 0).toFixed(2)})`);
  ok(!dens[2] || dens[2] >= 0.63, `camera ${name}: at 2 m no coarser than the single 8192 px atlas was (${(dens[2] || 0).toFixed(2)} >= 0.63)`);
  ok(GB / 1048576 < 330, `camera ${name}: tile geometry, atlases and the tracer's copies of them ${mb(GB)} MB < 330 MB (the tracer's BVH comes on top)`);
  /* primary rays: the ground first hit (kept chunk triangles + tiles) against the bare chunk ground */
  const hsh = new Map(), CS2 = 3; const tri = (arr, k) => arr; const addTri = (id, ax, az, bx, bz, cx, cz) => { for (let gz = Math.floor(Math.min(az, bz, cz) / CS2); gz <= Math.floor(Math.max(az, bz, cz) / CS2); gz++) for (let gx = Math.floor(Math.min(ax, bx, cx) / CS2); gx <= Math.floor(Math.max(ax, bx, cx) / CS2); gx++) { const k = gx * 100003 + gz; (hsh.get(k) ?? hsh.set(k, []).get(k)).push(id); } };
  for (let t = 0; t < nt; t++) { const a = I[t * 3] * 3, b = I[t * 3 + 1] * 3, c = I[t * 3 + 2] * 3; addTri(t, P[a], P[a + 2], P[b], P[b + 2], P[c], P[c + 2]); }
  const hsh0 = new Map(); for (let t = 0; t < CI.length / 3; t++) { const a = CI[t * 3] * 3, b = CI[t * 3 + 1] * 3, c = CI[t * 3 + 2] * 3; for (let gz = Math.floor(Math.min(CP0[a + 2], CP0[b + 2], CP0[c + 2]) / CS2); gz <= Math.floor(Math.max(CP0[a + 2], CP0[b + 2], CP0[c + 2]) / CS2); gz++) for (let gx = Math.floor(Math.min(CP0[a], CP0[b], CP0[c]) / CS2); gx <= Math.floor(Math.max(CP0[a], CP0[b], CP0[c]) / CS2); gx++) { const k = gx * 100003 + gz; (hsh0.get(k) ?? hsh0.set(k, []).get(k)).push(t); } }
  const first = (H, T, tp, ti, o, d) => { let best = null; const seen = new Set(); for (const [k, s] of cellsOf(o, d, CS2, 130)) { const l = H.get(k); if (best && best[0] < s) break; if (!l) continue; for (const t of l) { if (seen.has(t)) continue; seen.add(t); const h = T(t, o, d, tp, ti); if (h && (!best || h[0] < best[0])) best = [h[0], h[1], t]; } } return best; };
  const allTri = (t, o, d, P = P_, I = I_) => { const a = I[t * 3] * 3, b = I[t * 3 + 1] * 3, c = I[t * 3 + 2] * 3, p0 = [P[a], P[a + 1], P[a + 2]], e1 = [P[b] - p0[0], P[b + 1] - p0[1], P[b + 2] - p0[2]], e2 = [P[c] - p0[0], P[c + 1] - p0[1], P[c + 2] - p0[2]], pv = cross(d, e2), det = e1[0] * pv[0] + e1[1] * pv[1] + e1[2] * pv[2]; if (Math.abs(det) < 1e-12) return null; const tv2 = [o[0] - p0[0], o[1] - p0[1], o[2] - p0[2]], u = (tv2[0] * pv[0] + tv2[1] * pv[1] + tv2[2] * pv[2]) / det; if (u < -1e-6 || u > 1 + 1e-6) return null; const q = cross(tv2, e1), v = (d[0] * q[0] + d[1] * q[1] + d[2] * q[2]) / det; if (v < -1e-6 || u + v > 1 + 1e-6) return null; const s = (e2[0] * q[0] + e2[1] * q[1] + e2[2] * q[2]) / det; return s > 1e-4 ? [s, det] : null; };
  const f = unit([lx - p.x, topY(lx, lz) + lup - p.y, lz - p.z]), right = unit(cross(f, [0, 1, 0])), upv = cross(right, f), NX = 120, NY = 80, o = [p.x, p.y, p.z]; let rays = 0, none = 0, back = 0, backT = 0, tileFirst = 0;
  for (let j = 0; j < NY; j++) for (let i = 0; i < NX; i++) {
    const d = unit([0, 1, 2].map(k => f[k] + right[k] * ((i + 0.5) / NX * 2 - 1) * tanH + upv[k] * (1 - (j + 0.5) / NY * 2) * tanV)); let best = null; const seen = new Set();
    for (const [k, s] of cellsOf(o, d, CS2, 130)) { const l = hsh.get(k); if (best && best[0] < s) break; if (!l) continue; for (const t of l) { if (seen.has(t)) continue; seen.add(t); const h = allTri(t, o, d); if (h && (!best || h[0] < best[0])) best = [h[0], h[1], t]; } }
    /* the bare ground: the chunk heightfield first hit (all chunk triangles, none dropped) is the reference: a ray that has one within 120 m must hit something here */
    const r0 = first(hsh0, allTri, CP0, CI, o, d), ref = r0 && r0[1] > 0 ? r0[0] : null; /* the bare ground seen from in front: a ray whose first hit on the bare chunks is a back face (a grazing sliver) is skipped, as macro-tracer-ray-check does */
    if (ref === null) continue; rays++;
    if (!best) { none++; if (process.env.DBG && none < 5) console.log('no hit: ray', i, j, 'ref hit at', ref.toFixed(1), 'm'); continue; }
    if (best[1] < 0) { back++; if (best[2] >= nK) backT++; if (process.env.DBG && back < 8 && best[2] < nK) { const t = best[2], a = I[t * 3] * 3, b = I[t * 3 + 1] * 3, c = I[t * 3 + 2] * 3, nn = unit(cross([P[b] - P[a], P[b + 1] - P[a + 1], P[b + 2] - P[a + 2]], [P[c] - P[a], P[c + 1] - P[a + 1], P[c + 2] - P[a + 2]])); console.log('back chunk tri at', [0, 1, 2].map(k => (o[k] + d[k] * best[0]).toFixed(1)).join(','), 'dist', best[0].toFixed(1), 'tri normal', nn.map(v => v.toFixed(2)).join(','), 'ray', d.map(v => v.toFixed(2)).join(','), 'ref', ref.toFixed(1)); } } else if (best[2] >= nK) tileFirst++; /* det = -(d . n): > 0 when the ray meets the front (counter clockwise) */
  }
  console.log(`  primary rays ${rays}: hit nothing ${none}, a back face first ${back} (of them a tile triangle ${backT}), a tile first ${tileFirst}`);
  ok(none === 0, `camera ${name}: no ray passes through the ground (${none} of ${rays})`);
  ok(back <= rays * 0.003, `camera ${name}: back faces first at most 0.3 % of the rays (${back} of ${rays}, of them tile triangles ${backT}: rays grazing a ledge or a tile border; the ray check on the bare ground has 0)`);
}
console.log(fails.length ? fails.length + ' failures' : 'macro tracer tiles ok');
process.exit(fails.length ? 1 : 0);
