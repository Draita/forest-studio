/* node tools/graph/macro-tracer-plan-check.mjs: Render mode from the air (src/macro/tracerPlan.js, tracer.js, forestPT.js) in numbers. Scene seed 1, mtnH 1500, erosion 0.6, treeline 1000, snowline 1150, cover 0.6, the window
   pickWindow; the camera of the audit view: 420 m over the ground at scene (0, 0), looking at (-800, ground, 680), 35 mm lens (full frame, 1.029 widths a metre of distance), 1920 and 900 px wide.
   Ground texels against image pixels over the footprint of the frustum, old tiers (a 240 m sharp tile at 5.9 cm, the 2.5 km tile at 0.61 m, the 10 km tile at 2.44 m; steep atlases by plan distance, 24 / 6 / 0.6 px
   a metre) and new bands; the memory; the trees traced (old: the nearest 9000 in the frustum, new: tracerPlan.pickTrees). */
import { macroGrid } from '../../src/macro/height.js';
import { sampler, pickWindow } from '../../src/macro/sample.js';
import { buildChunk } from '../../src/macro/forestCore.js';
import { footprint, planBands, steepTiers, pixelAt, pickTrees, K_TEXEL, HALF_W } from '../../src/macro/tracerPlan.js';
import LOD from '../../src/macro/presets/lod.json' with { type: 'json' };
const fails = [], ok = (c, m) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if (!c) fails.push(m); };
const seed = 1, g = macroGrid({ seed, size: 10000, mtnH: 1500, mtnScale: 1, erosion: 0.6 }), pw = pickWindow(g), L0 = sampler(g, pw).alt(0, 0), S = sampler(g, { wx: pw.wx, wz: pw.wz, L0 });
const world = { seed, cover: 0.6, treeline: 1000, snowline: 1150, windDir: 0, wx: pw.wx, wz: pw.wz, fill: true };
const gy = S.M(0, 0), o = { x: 0, y: gy + 420, z: 0 }, tgt = [-800, S.M(-800, 680), 680];
const fwd = (() => { const v = [tgt[0] - o.x, tgt[1] - o.y, tgt[2] - o.z], l = Math.hypot(...v); return v.map(c => c / l); })();
const right = (() => { const r = [fwd[2], 0, -fwd[0]], l = Math.hypot(...r); return r.map(c => c / l); })(), up = [right[1] * fwd[2] - right[2] * fwd[1], right[2] * fwd[0] - right[0] * fwd[2], right[0] * fwd[1] - right[1] * fwd[0]];
const tanH = HALF_W, mkRays = W => { const H = (W * 2 * tanH * 0 + 1) && 1080 / 1920 * tanH, r = []; for (let j = 0; j <= 32; j++) for (let i = 0; i <= 32; i++) { const a = (i / 16 - 1) * tanH, b = (j / 16 - 1) * H, v = [0, 1, 2].map(k => fwd[k] + right[k] * a + up[k] * b), l = Math.hypot(...v); r.push(v.map(c => c / l)); } return r; };
const rays = mkRays(1920), pts = footprint(o, rays, S.M);
console.log(`camera (${o.x}, ${o.y.toFixed(0)}, ${o.z}) over ground ${gy.toFixed(0)} m, look-at (${tgt.map(v => v.toFixed(0))}); footprint ${pts.length} of ${rays.length} rays hit within 3.3 km, slant ${Math.min(...pts.map(p => p.d)).toFixed(0)}-${Math.max(...pts.map(p => p.d)).toFixed(0)} m`);
console.log('pixel size by slant distance (m): ' + [100, 420, 1000, 2000, 3000].map(d => `${d} m: ${pixelAt(d, 1920).toFixed(2)} (1920), ${pixelAt(d, 900).toFixed(2)} (900)`).join(' | '));
// old colour texels by plan distance from the camera
const old = p => { const q = Math.max(Math.abs(p.x - o.x), Math.abs(p.z - o.z)), a = (Math.max(Math.abs(p.x - Math.round(o.x / 50) * 50), Math.abs(p.z - Math.round(o.z / 50) * 50)) < 120) ? 240 / 4096 : q < 1250 ? 2500 / 4096 : 10000 / 4096; return a; };
const ratios = (f, W) => { const r = pts.map(p => f(p) / pixelAt(p.d, W)).sort((a, b) => a - b); return { med: r[r.length >> 1], p90: r[Math.floor(r.length * 0.9)], max: r.at(-1), over: r.filter(v => v > K_TEXEL * 1.001).length / r.length }; };
const fmt = r => `median ${r.med.toFixed(2)} px, 90 % under ${r.p90.toFixed(2)} px, worst ${r.max.toFixed(2)} px, ${(100 * r.over).toFixed(0)} % of the view over ${K_TEXEL} px`;
const bandsP = planBands(pts, { W: 1920 }), bandOf = p => bandsP.bands.find(b => p.d >= b.d0 && p.d < b.d1)?.texel ?? old(p);
for (const W of [1920, 900]) { console.log(`ground colour texel / pixel at ${W} px wide:\n   old  ${fmt(ratios(old, W))}\n   new  ${fmt(ratios(bandOf, W))}`); }
const nb = bandsP.bands.length, mbB = (bandsP.texels * 4) / 1048576;
console.log(`new bands: ${nb} (slant ratio ${bandsP.ratio.toFixed(3)}, K ${bandsP.k.toFixed(2)} px): ${bandsP.bands.map(b => `${b.d0.toFixed(0)}-${b.d1.toFixed(0)} m ${b.pw}x${b.ph} px @ ${(b.texel * 100).toFixed(0)} cm`).join('; ')}`);
const MB = 4096 * 4096 * 4 / 1048576;
console.log(`memory: old NEAR + ROOT + SMALL = ${(3 * MB).toFixed(0)} MB; new NEAR + ROOT + bands = ${(2 * MB + mbB).toFixed(1)} MB (bands ${mbB.toFixed(1)} MB, budget 64)`);
ok(2 * MB + mbB <= 3 * MB + 0.5, 'bake memory not above the old');
ok(ratios(bandOf, 1920).max <= bandsP.k * 1.01 + 1e-6 || bandsP.bands.some(b => b.pw >= 4096 || b.ph >= 4096), `no texel wider than ${bandsP.k.toFixed(2)} px (1920 wide) where the tile limit does not bite`);
// steep atlases: texel by tier at triangle slant distance
{
 const old3 = [[70, 24], [400, 6], [Infinity, 0.6]], tiers = steepTiers(Math.min(...pts.map(p => p.d)));
 const rOld = p => { const q = Math.max(Math.abs(p.x - o.x), Math.abs(p.z - o.z)), t = old3.find(t => q < t[0]); return 1 / t[1]; }, rNew = p => { const t = tiers.find(t => p.d < t[0]); return 1 / t[2]; };
 console.log(`steep atlases (a face at the ground point's distance, density wanted, before the atlas shrinks to fit 4096 px): old ${fmt(ratios(rOld, 1920))}\n   new tiers ${tiers.map(t => `<${t[0] === Infinity ? 'far' : t[0].toFixed(0)} m ${t[2].toFixed(2)} px/m cell ${t[1].toFixed(0)} m`).join(', ')}: ${fmt(ratios(rNew, 1920))}`);
}
// trees
{
 const CH = LOD.chunk, recs = [], cx = [o.x - 3300, o.x + 3300];
 for (let ix = Math.floor(cx[0] / CH); ix <= Math.floor(cx[1] / CH); ix++) for (let iz = Math.floor((o.z - 3300) / CH); iz <= Math.floor((o.z + 3300) / CH); iz++) recs.push(buildChunk(world, S, ix, iz, null));
 const fovF = (x, y, z) => { const v = [x - o.x, y - o.y, z - o.z], d = fwd[0] * v[0] + fwd[1] * v[1] + fwd[2] * v[2]; if (d <= 0) return false; const a = (right[0] * v[0] + right[1] * v[1] + right[2] * v[2]) / d, b = (up[0] * v[0] + up[1] * v[1] + up[2] * v[2]) / d; return Math.abs(a) < tanH * 1.2 && Math.abs(b) < tanH * 0.5625 * 1.2; };
 const ss = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); }, KEEP = d => 1 - ss(LOD.fade[1], LOD.fade[1] + 700, d);
 const all = pickTrees(recs, o, fovF, { max: 1e9, keep: () => 1 }), oldT = [...all].sort((a, b) => a[0] - b[0]).slice(0, 9000), t0 = performance.now(), newT = pickTrees(recs, o, fovF, { max: 40000, near: 700, keep: KEEP }), ms = performance.now() - t0;
 const reach = T => `${T.length} trees, farthest ${Math.max(...T.map(t => t[0])).toFixed(0)} m, 90 % within ${T.map(t => t[0]).sort((a, b) => a - b)[Math.floor(T.length * 0.9)].toFixed(0)} m`;
 console.log(`trees in the frustum (the 1.2 x frustum, up to the stream's 3.3 km): ${all.length}\n   old (nearest 9000): ${reach(oldT)}\n   new (all of them to 2.6 km, fading out to 3.3 km; over 40000 thinned beyond 700 m by priority): ${reach(newT)}, picked in ${ms.toFixed(0)} ms`);
 const per = 64 + 32 + 16; // matrix + a TLAS node + the instance record
 console.log(`BVH: ${newT.length} instances x ~${per} bytes = ${(newT.length * per / 1048576).toFixed(1)} MB over the shapes' own BLAS (each shape once, full and far LOD); build estimate ~${(newT.length / 1000 * 0.6).toFixed(0)} ms for the top level (0.6 ms per 1000 instances, a guess)`);
 ok(newT.length <= 40000 && newT.length >= oldT.length && Math.max(...newT.map(t => t[0])) >= Math.max(...oldT.map(t => t[0])), 'the new pick has at least the old trees and reaches as far');
 ok(newT.every(t => t[0] < LOD.fade[1] + 701), 'no tree traced past the end of the fade (3.3 km)');
}
{
 // the colour stack of a steep rock face, Live against the bake (chunks.js groundNodes gcol): what Live multiplies in and the bake leaves to the tracer
 const LOOK = (await import('../../src/macro/presets/look.json', { with: { type: 'json' } })).default, k = LOOK.steepShade;
 console.log(`rock face, Live ground colour = albedo x sun shadow (1 lit .. ${LOOK.shadow} in the shade) x steep-face shade (${k} in a full sun, 1 on flat ground) x macroBright (1); the bake (tr) = albedo x 1 x 1 x 1: a sunlit wall is ${(1 / k).toFixed(2)} x as bright an albedo in Render, a shaded one ${(1 / (k * LOOK.shadow)).toFixed(1)} x (the tracer lights and shadows it itself); steep atlases now take sqrt(${k}) = ${Math.sqrt(k).toFixed(2)} of it back`);
}
console.log(fails.length ? 'FAILED: ' + fails.length : 'ALL OK');
process.exit(fails.length ? 1 : 0);
