/* node tools/graph/macro-rockseeds-check.mjs [root] [seeds, default 1,2,7,1234, or one part, seed:face as 7:2] : every face of every seed is a part of about a minute, they run side by side (parts.mjs); the rock tiles on other terrains. macro-rocktiles-check and macro-tracer-tiles-check look at three cameras of seed 1, and a small change of the
   terrain could trip them; here the same limits hold at the three steepest rock faces (at least 900 m apart) of every seed, seen from 25, 8 and 45 m: turned triangles, the tile over the sunk chunk, the tile atlas's texels per picture
   pixel, back faces met first. root = another checkout. */
import fs from 'node:fs'; import path from 'node:path'; import { pathToFileURL } from 'node:url'; import { runParts } from './parts.mjs';
const root = path.resolve(process.argv[2] ?? path.join(import.meta.dirname, '../..')), arg = process.argv[3] ?? '1,2,7,1234', U = f => import(pathToFileURL(root + '/src/macro/' + f).href);
if (!arg.includes(':')) { await runParts(process.argv[1], [root], arg.split(',').flatMap(s => [0, 1, 2].map(f => s + ':' + f))); process.exit(); }
const [seed, face] = arg.split(':').map(Number);
const { macroGrid } = await U('height.js'), { sampler, pickWindow } = await U('sample.js'), R = await U('rockTiles.js'), RP = await U('rockPhoto.js'), TT = await U('tracerTiles.js'), TS = await U('tracerSteep.js'), TP = await U('tracerPlan.js'), CG = await U('chunkgrid.js'), { fillMacro } = await U('chunkFill.js');
RP.setRockPhoto(new Uint8Array(fs.readFileSync(root + '/assets/textures/rock_cliff_height_512.bin')));
const fails = [], ok = (c, m) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if (!c) fails.push(m); }, unit = v => { const l = Math.hypot(...v); return v.map(c => c / l); }, cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const NV = CG.NV, NC = CG.NC, IDX = CG.chunkIndex(), ni = IDX.length, C8 = R.LATTICE;
/* every cell of a 3 m hash a ray crosses, with the distance at which it enters it */
const CS = 3, key = (i, j) => i * 100003 + j;
const cellsOf = (o, d, far) => { let i = Math.floor(o[0] / CS), j = Math.floor(o[2] / CS), s = 0; const L = [], sx = d[0] > 0 ? 1 : -1, sz = d[2] > 0 ? 1 : -1, dx = CS / Math.max(1e-12, Math.abs(d[0])), dz = CS / Math.max(1e-12, Math.abs(d[2])); let tx = ((i + (sx > 0)) * CS - o[0]) / (d[0] || 1e-12 * sx), tz = ((j + (sz > 0)) * CS - o[2]) / (d[2] || 1e-12 * sz); while (s < far) { L.push([key(i, j), s]); if (tx < tz) { s = tx; tx += dx; i += sx; } else { s = tz; tz += dz; j += sz; } } return L; };
{
  const g = macroGrid({ seed, size: 10000, mtnH: 1500, mtnScale: 1, erosion: 0.6 }), { wx, wz } = pickWindow(g), L0 = sampler(g, { wx, wz }).alt(0, 0), S = sampler(g, { wx, wz, L0 }), E = { S, grid: g, world: { wx, wz, L0 }, lyr: { treeline: 1000, snowline: 1150, cover: 0.6, L0, expo: () => 0.5, scree: S.scree } }, topY = (x, z) => S.top(x, z, 1.2);
  /* the steepest faces on a 60 m net: the slope summed over five points 12 m apart */
  const net = [], faces = [];
  for (let z = -4200; z <= 4200; z += 60) for (let x = -4200; x <= 4200; x += 60) {
    if (Math.max(Math.abs(x + wx), Math.abs(z + wz)) > 4600 || Math.max(Math.abs(x), Math.abs(z)) < 700) continue;
    let s = 0, gx = 0, gz = 0; for (const [a, b] of [[0, 0], [12, 0], [-12, 0], [0, 12], [0, -12]]) { const px = (S.M(x + a + 4, z + b) - S.M(x + a - 4, z + b)) / 8, pz = (S.M(x + a, z + b + 4) - S.M(x + a, z + b - 4)) / 8; s += Math.min(2.5, Math.hypot(px, pz)); gx += px; gz += pz; }
    net.push([s, x, z, gx, gz]);
  }
  net.sort((a, b) => b[0] - a[0]);
  for (const f of net) if (faces.every(p => Math.hypot(p[1] - f[1], p[2] - f[2]) > 900) && faces.push(f) > 2) break;
  ok(faces.length === 3, `seed ${seed}: ${faces.length} of 3 faces found`);
  faces.forEach(([, lx, lz, gx, gz], ci) => {
    if (ci !== face) return;
    const l = Math.hypot(gx, gz), q = [25, 8, 45][ci], x = lx - gx / l * q, z = lz - gz / l * q, p = { x, z, y: topY(x, z) + [40, 7, 30][ci] }, dl = Math.hypot(lx - x, lz - z), name = `seed ${seed}, face ${lx} ${lz} from ${q} m`;
    const ts = TT.buildTileSet(E, p, { x: (lx - x) / dl, z: (lz - z) / dl }), sel = CG.selectChunks(-wx, -wz, p.x, p.y, p.z, 300, S.M(p.x, p.z), R.tileWant(ts.list)).filter(c => c.d < 400), nvC = sel.length * NV, nK = sel.length * ni / 3, nt = nK + ts.nt;
    const P = new Float32Array((nvC + ts.nv) * 3), N = new Float32Array((nvC + ts.nv) * 3), I = new Uint32Array(nt * 3);
    sel.forEach((c, s) => { const o = { pos: new Float32Array(NV * 3), nor: new Float32Array(NV * 3), col: new Float32Array(NV * 3), uv: new Float32Array(NV * 2) }; fillMacro(E, c, o); P.set(o.pos, s * NV * 3); N.set(o.nor, s * NV * 3); for (let i = 0; i < ni; i++) I[s * ni + i] = IDX[i] + s * NV; });
    TT.sinkChunks(ts, sel, P.subarray(0, nvC * 3), NV, NC, -wx - 5000, -wz - 5000); P.set(ts.pos, nvC * 3); N.set(ts.nor, nvC * 3); for (let k = 0; k < ts.nt * 3; k++) I[nK * 3 + k] = ts.idx[k] + nvC;
    /* the triangles against the smooth surface, and the points of full weight against the chunk (1.2 m cells only) */
    let tri = 0, bad = 0, worst = 0, fold = 0, nF = 0, under = 0, deep = 0, edge = 0;
    const chunkH = (px, pz) => { const s = sel.findIndex(c => px >= c.x0 && px < c.x0 + c.size && pz >= c.z0 && pz < c.z0 + c.size); if (s < 0 || Math.abs(sel[s].size / (NC - 1) - C8) > 1e-3) return NaN; const u = (px - sel[s].x0) / C8, v = (pz - sel[s].z0) / C8, i = Math.min(NC - 2, Math.floor(u)), j = Math.min(NC - 2, Math.floor(v)), fx = u - i, fz = v - j, h = (a, b) => P[(s * NV + (j + b) * NC + i + a) * 3 + 1]; return fx + fz <= 1 ? h(0, 0) + (h(1, 0) - h(0, 0)) * fx + (h(0, 1) - h(0, 0)) * fz : h(1, 1) + (h(0, 1) - h(1, 1)) * (1 - fx) + (h(1, 0) - h(1, 1)) * (1 - fz); };
    const skirt = new Uint8Array(ts.nt); let o0 = 0;
    for (const c of ts.list) {
      const t = R.buildTile(E, c.i, c.j, c.tier, true), at = (A, v) => [A[v * 3], A[v * 3 + 1], A[v * 3 + 2]], inner = [-1, 0, 1].every(b => [-1, 0, 1].every(a => ts.have.has((c.i + a) + ':' + (c.j + b)))); skirt.fill(1, o0 + t.ncell, o0 + t.nt); o0 += t.nt;
      for (let k = 0; k < t.ncell * 3; k += 3) { const v = [t.idx[k], t.idx[k + 1], t.idx[k + 2]], [a, b, d] = v.map(w => at(t.pos, w)), n = cross(b.map((w, i) => w - a[i]), d.map((w, i) => w - a[i])), m = [0, 1, 2].map(i => v.reduce((s, w) => s + t.smooth[w * 3 + i], 0)), ln = Math.hypot(...n); tri++; if (ln < 1e-12) { fold++; continue; } const an = Math.acos(Math.max(-1, Math.min(1, dot(n, m) / ln / Math.hypot(...m)))) * 180 / Math.PI; if (an > 75) bad++; worst = Math.max(worst, an); }
      for (let v = 0; v < t.nreal; v += 5) if (t.g[v] >= 0.999) { const [a, b, d] = at(t.pos, v), h = chunkH(a, d), gap = (b - h) / Math.hypot(1, (chunkH(a + 1, d) - chunkH(a - 1, d)) / 2, (chunkH(a, d + 1) - chunkH(a, d - 1)) / 2); if (!(gap === gap)) continue; nF++; if (inner) deep = Math.min(deep, gap); else edge = Math.min(edge, gap); if (gap < -0.05) under++; }
    }
    ok(bad <= tri * 1e-5 && worst < 90 && !fold, `${name}: ${bad} of ${tri} triangles turned more than 75 degrees from the smooth normal (at most 0.001 %), worst ${worst.toFixed(0)} (< 90), ${fold} degenerate`);
    ok(under <= nF * 0.005 && deep > -0.2, `${name}: ${(100 * under / (nF || 1)).toFixed(2)} % of ${nF} points of full weight more than 5 cm under the chunk (< 0.5 %), deepest ${deep.toFixed(2)} m (> -0.2) inside the tiled ground (${edge.toFixed(2)} m in the outermost tiles, where the chunk beside them has to stay up)`);
    /* the atlas and the rays, as macro-tracer-tiles-check */
    const tanH = 18 / 28, tanV = 12 / 28, Wp = 1500 * TP.HALF_W / tanH, o = [p.x, p.y, p.z], f = unit([lx - p.x, topY(lx, lz) - p.y, lz - p.z]), r = unit(cross(f, [0, 1, 0])), u = cross(r, f), B = { fwd: f, right: r, up: u, tanH, tanV }, hz = TP.horizonTable(p, S.M, { maxD: 1500 });
    const pl = TS.planSteep(P, N, I, nt, { cx: p.x, cz: p.z, cy: p.y, back: true, vis: TP.cameraVis(p, B, hz, { widen: 1.25 }), tiers: [[70, 24, 24, 2048], [400, 60, 6, 4096], [Infinity, 240, 0.6, 2048]], tile: { force: t => t >= nK, tiers: TT.tileTiers(ts.dmin, Wp), px: TT.TILE_ATLAS_PX, pages: TT.TILE_PAGES, vis: TP.cameraVis(p, B, hz, { widen: 1.25, r: TT.TILE_VIS_R }) } }), ats = pl.atlases.filter(a => a.tile), dens = {};
    for (const d of [2, 10]) { let best = 0; for (const a of ats) for (const q of a.patches) { let mn = 1e9; for (const t of q.tris) for (let k = 0; k < 3; k++) { const v = I[t * 3 + k] * 3; mn = Math.min(mn, Math.hypot(P[v] - p.x, P[v + 1] - p.y, P[v + 2] - p.z)); } if (mn >= d * 0.8 && mn <= d * 1.25) best = Math.max(best, q.k * a.dens); } dens[d] = best * TP.pixelAt(d, Wp); }
    ok((!dens[10] || dens[10] >= 0.95) && (!dens[2] || dens[2] >= 0.63), `${name}: texels per picture pixel ${dens[2] ? dens[2].toFixed(2) + ' at 2 m (>= 0.63), ' : ''}${dens[10] ? dens[10].toFixed(2) + ' at 10 m (>= 0.95)' : 'no rock at 10 m'}, factor ${ats[0].dens.toFixed(2)}`);
    const H = new Map(); for (let t = 0; t < nt; t++) { const v = [0, 1, 2].map(k => I[t * 3 + k] * 3), xs = v.map(w => P[w]), zs = v.map(w => P[w + 2]); for (let b = Math.floor(Math.min(...zs) / CS); b <= Math.floor(Math.max(...zs) / CS); b++) for (let a = Math.floor(Math.min(...xs) / CS); a <= Math.floor(Math.max(...xs) / CS); a++) { const k = key(a, b); (H.get(k) ?? H.set(k, []).get(k)).push(t); } }
    const hit = (t, w) => { const v = [0, 1, 2].map(k => I[t * 3 + k] * 3), p0 = [P[v[0]], P[v[0] + 1], P[v[0] + 2]], e1 = [0, 1, 2].map(k => P[v[1] + k] - p0[k]), e2 = [0, 1, 2].map(k => P[v[2] + k] - p0[k]), pv = cross(w, e2), det = dot(e1, pv); if (Math.abs(det) < 1e-12) return null; const tv = o.map((c, k) => c - p0[k]), a = dot(tv, pv) / det; if (a < -1e-6 || a > 1 + 1e-6) return null; const qv = cross(tv, e1), b = dot(w, qv) / det; if (b < -1e-6 || a + b > 1 + 1e-6) return null; const s = dot(e2, qv) / det; return s > 1e-4 ? [s, det, t] : null; };
    let rays = 0, back = 0, backS = 0;
    for (let j = 0; j < 80; j++) for (let i = 0; i < 120; i++) { const w = unit([0, 1, 2].map(k => f[k] + r[k] * ((i + 0.5) / 60 - 1) * tanH + u[k] * (1 - (j + 0.5) / 40) * tanV)); let best = null; const seen = new Set(); for (const [k, s] of cellsOf(o, w, 130)) { if (best && best[0] < s) break; for (const t of H.get(k) ?? []) { if (seen.has(t)) continue; seen.add(t); const h = hit(t, w); if (h && (!best || h[0] < best[0])) best = h; } } if (!best) continue; rays++; if (best[1] < 0 && best[2] >= nK) { back++; if (skirt[best[2] - nK]) backS++; } }
    ok(back <= rays * 0.003, `${name}: a tile's back face first on ${back} of ${rays} rays (at most 0.3 %), ${backS} of them skirts`);
  });
}
console.log(fails.length ? fails.length + ' failures' : 'macro rock seeds ok');
process.exit(fails.length ? 1 : 0);
