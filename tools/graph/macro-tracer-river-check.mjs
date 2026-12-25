/* node tools/graph/macro-tracer-river-check.mjs : the river's bank ribbons in Render mode against the ground beside them, without a graphics card, for the views at the river (ptGround.mjs e1, rA), pixel by pixel (tracerPicture.mjs):
   1. at every border between ribbon and ground, on both banks: the baked colour and normal of neighbouring pixels (painted river water left out);
   2. the ribbon's own colour: snow like the ground beside it, none of its vertex colours' soil (Live's rule draws snow there whatever the tint);
   3. which meshes get the ground's maps (tracer.js windowMeshes, run on the river's own meshes): the ribbons do, the ice and water do not. */
import fs from 'node:fs';
import { NEAR_CAMS, groundWorld } from './ptGround.mjs';
import { picture } from './tracerPicture.mjs';
const fails = [], ok = (c, m) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if (!c) fails.push(m); }, dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], mean = L => L.reduce((a, b) => a + b, 0) / L.length;
for (const name of ['e1', 'rA']) {
 const { G, res, cw } = await picture(NEAR_CAMS[name], [0, 360, 1200, 660], { step: 2, terms: ['rp', 'rockD'], live: false }), at = {}, bank = [], grd = [];
 /* which bank a ribbon's triangle is on: its column across the stream (gen/terrain.js: M columns, index A, A + 1, B with B = A + M) */
 const first = G.nC + G.gridTris, side = new Map(); { let t = first; for (const b of G.banks) { const M = b.index[2] - b.index[0]; for (let i = 0; i < b.index.length / 3; i++) side.set(t + i, ((i / 2) | 0) % (M - 1) < (M - 1) / 2 ? 'left' : 'right'); t += b.index.length / 3; } }
 for (const q of res.values()) {
  if (q.T[0][0][0] > 0.01 || q.T[1][0][0] > 0.02) continue;
  (q.kind === 'bank' ? bank : grd).push([q.col[0][1], q.vc[1]]);
  if (q.kind !== 'bank') continue;
  for (const d of [-2, 2, -2 * cw, 2 * cw]) { const g = res.get(q.n + d); if (!g || g.kind === 'bank' || g.T[0][0][0] > 0.01 || g.T[1][0][0] > 0.02 || Math.abs(d) === 2 && (q.n % cw) + d !== g.n % cw || Math.hypot(...q.p.map((c, m) => c - g.p[m])) > 0.4 + 0.012 * q.z) continue; const s = `${side.get(q.k)} bank, ${g.kind === 'chunk' ? 'the chunks' : 'the window'}`; (at[s] ??= []).push({ dc: [0, 1, 2].map(m => q.col[0][m] - g.col[0][m]), g: g.col[0][1], hue: q.col[0][2] / q.col[0][0] - g.col[0][2] / g.col[0][0], dn: q.nrm[0].map((c, m) => c - g.nrm[0][m]), dm: q.mesh.map((c, m) => c - g.mesh[m]), a: (Math.acos(Math.min(1, dot(q.nrm[0], g.nrm[0]))) * 180) / Math.PI }); }
 }
 for (const [s, L] of Object.entries(at)) { if (L.length < 40) continue; const c = Math.max(...[0, 1, 2].map(m => Math.abs(mean(L.map(q => q.dc[m]))))) / mean(L.map(q => q.g)), n = (Math.hypot(...[0, 1, 2].map(m => mean(L.map(q => q.dn[m])))) * 180) / Math.PI, gm = (Math.hypot(...[0, 1, 2].map(m => mean(L.map(q => q.dm[m])))) * 180) / Math.PI, L2 = L.map(q => q.a).sort((a, b) => a - b); ok(c < 0.015 && Math.abs(mean(L.map(q => q.hue))) < 0.01 && n < Math.max(1.85, gm), `${name}, ${s}: ${L.length} pixel pairs over the border, colour ${(c * 100).toFixed(2)} % apart (at most 1.5), blue over red ${mean(L.map(q => q.hue)).toFixed(4)}, normal ${n.toFixed(2)} degrees on the whole (at most 1.85, or what the meshes themselves turn there: ${gm.toFixed(2)}), ${L2[L2.length >> 1].toFixed(1)} from pixel to pixel`); }
 const soil = bank.filter(q => q[1] < 0.5), sn = soil.length ? mean(soil.map(q => q[0])) : 0, b = mean(bank.map(q => q[0]));
 ok(soil.length > 100 ? sn / b > 0.95 : name !== 'e1', `${name}: ${soil.length} pixels of the ribbon have a soil vertex colour (under 0.5); the bake draws them at ${(sn / b).toFixed(3)} of the ribbon's snow (at least 0.95), the ribbon ${(b / mean(grd.map(q => q[0]))).toFixed(3)} of the ground in view`);
}
{
 const W = groundWorld(), src = fs.readFileSync(new URL('../../src/macro/tracer.js', import.meta.url), 'utf8'), fn = src.slice(src.indexOf('function windowMeshes'), src.indexOf('function windowGeometry')), pick = new Function('snowMat', 'meshHash', `${fn}\nreturn windowMeshes;`)(W.snow, () => 0), got = pick({ traverse: f => W.river.forEach(f) }).list.map(q => q.o), wet = W.river.filter(o => o.material !== W.snow && o.material !== W.bank);
 ok(got.length === W.banks.length && got.every(o => o.material === W.bank) && wet.length > 0 && !wet.some(o => got.includes(o)) && wet.every(o => o.material.map), `${got.length} bank ribbons get the ground's maps; ${wet.length} meshes of ice and water get none, each has a picture of its own`);
}
console.log(fails.length ? 'FAILED: ' + fails.length : 'ALL OK'); process.exit(fails.length ? 1 : 0);
