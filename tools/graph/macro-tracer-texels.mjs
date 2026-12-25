/* node tools/graph/macro-tracer-texels.mjs : how fine Render mode's ground is by distance (no graphics card): the mesh, the texel of the map that serves each triangle in view, measured along the face, and the
   picture's pixel at 1200 px and 50 degrees across. Weighted by the triangle's area in the picture. */
import { CAMS, NEAR_CAMS, ptGround } from './ptGround.mjs';
import { NC, NV } from '../../src/macro/chunkgrid.js';
import { cameraVis, horizonTable } from '../../src/macro/tracerPlan.js';
const PIX = (2 * Math.tan((25 * Math.PI) / 180)) / 1200, D = [0, 10, 80, 450, 2000, 5200, 1e9], SL = [[0, 50], [50, 67.5], [67.5, 91]], q = (L, f) => { L.sort((a, b) => a[0] - b[0]); const s = L.reduce((x, y) => x + y[1], 0); let c = 0; for (const [v, w] of L) if ((c += w) >= f * s) return v; return NaN; };
for (const [name, [o, t, f]] of Object.entries({ ...CAMS, ...NEAR_CAMS })) {
 const G = ptGround(o, t, f), { P, I, p, plan, bands } = G, vis = cameraVis(p, G.B, horizonTable(p, G.S.M, { maxD: 9000 }), { widen: 1, r: 0 }), T = new Float32Array(G.nt); /* texel along the face, 0: the top maps */
 for (const at of plan.atlases) for (const r of at.patches) for (const k of r.tris) { const F = plan.F, c = Math.abs(F[k * 3] * r.dir[0] + F[k * 3 + 1] * r.dir[1] + F[k * 3 + 2] * r.dir[2]); T[k] = 1 / (at.dens * r.k * Math.sqrt(r.fr * r.fu)) / Math.max(0.05, c); }
 console.log(`\n${name}: ${bands ? `${bands.bands.length} bands, ratio ${bands.ratio}, k ${bands.k.toFixed(2)}, ${(bands.texels / 1e6).toFixed(1)} Mtexel` : 'no bands'}; steep atlases ${plan.atlases.map(a => `${a.PX} (${a.patches.length} patches, ${(a.patches.reduce((x, r) => x + r.rect.w * r.rect.h, 0) / a.PX ** 2 * 100).toFixed(0)} % used, density ${a.dens.toFixed(2)})`).join(', ')}`);
 const rows = new Map();
 for (let k = 0; k < G.nt; k++) {
  const tile = k >= G.nK, win = k >= G.nC && !tile; if (!plan.A[k] || (k < G.nC && ([0, 1, 2].some(m => I[k * 3 + m] % NV >= NC * NC) || G.skip(k)))) continue; /* no skirts, nor what lies under a rock tile */
  const c = [0, 1, 2].map(m => (P[I[k * 3] * 3 + m] + P[I[k * 3 + 1] * 3 + m] + P[I[k * 3 + 2] * 3 + m]) / 3), v = [p.x - c[0], p.y - c[1], p.z - c[2]], d = Math.hypot(...v), cs = (plan.F[k * 3] * v[0] + plan.F[k * 3 + 1] * v[1] + plan.F[k * 3 + 2] * v[2]) / d;
  if (cs <= 0.02 || v[0] * G.B.fwd[0] + v[1] * G.B.fwd[1] + v[2] * G.B.fwd[2] >= 0 /* behind the camera */ || !vis(...c) || (k < G.nC && Math.max(Math.abs(c[0]), Math.abs(c[2])) < 450)) continue;
  const ny = Math.max(0, plan.F[k * 3 + 1]), sl = (Math.acos(Math.min(1, ny)) * 180) / Math.PI, b = bands?.bands.find(b => c[0] >= b.x0 && c[0] <= b.x1 && c[2] >= b.z0 && c[2] <= b.z1), near = Math.max(Math.abs(v[0]), Math.abs(v[2])) < 1250;
  const map = (win ? 'window ' : '') + (tile ? 'rock tile' : T[k] ? 'patch' : b ? 'band' : near ? 'near' : 'root'), tx = T[k] || (b ? b.texel : near ? 2500 / 4096 : 1e4 / 4096) / Math.max(0.05, ny), key = D.findIndex(e => d < e) * 10 + SL.findIndex(e => sl < e[1]);
  (rows.get(key) ?? rows.set(key, []).get(key)).push({ d, tx, map, w: (plan.A[k] * cs) / d / d, m: tile || win ? Math.sqrt(plan.A[k] * 2) : G.cell[Math.floor(k / G.perChunk)] / Math.max(0.05, ny) });
 }
 let tot = 0; for (const r of rows.values()) for (const x of r) tot += x.w;
 console.log('distance        slope      picture  mesh cell m     texel m          texel / pixel     map');
 for (const k of [...rows.keys()].sort((a, b) => a - b)) { const L = rows.get(k), w = L.reduce((x, y) => x + y.w, 0), g = (h, u) => q(L.map(x => [h(x), x.w]), u), i = Math.floor(k / 10), by = {}; for (const x of L) by[x.map] = (by[x.map] || 0) + x.w;
  console.log(`${`${D[i - 1]}-${D[i] < 1e9 ? D[i] : ''} m`.padEnd(15)} ${SL[k % 10].join('-').padEnd(8)} ${((w / tot) * 100).toFixed(1).padStart(6)} %  ${g(x => x.m, 0.5).toFixed(1).padStart(5)} (${g(x => x.m, 0.9).toFixed(0)})   ${g(x => x.tx, 0.5).toFixed(3)} (${g(x => x.tx, 0.9).toFixed(2)})   ${g(x => x.tx / x.d / PIX, 0.5).toFixed(2)} (90 %: ${g(x => x.tx / x.d / PIX, 0.9).toFixed(2)})   ${Object.entries(by).map(([m, v]) => `${m} ${((v / w) * 100).toFixed(0)} %`).join(', ')}`); }
}
console.log(`\npixel at 1200 px, 50 degrees across: ${D.slice(1, 6).map(d => `${d} m ${(PIX * d * 100).toFixed(1)} cm`).join(', ')}`);
