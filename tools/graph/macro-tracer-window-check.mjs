/* node tools/graph/macro-tracer-window-check.mjs : the 900 m window ground in Render mode (src/macro/tracerWindow.js, tracer.js), without a graphics card, for views a person stands in (ptGround.mjs NEAR_CAMS) and one from the air:
   1. the cut along the bands covers the ground once: no area lost or doubled, every piece in the nearest band that holds it, on the ground's own surface;
   2. the picture's own rays, marched against the drawn ground (river bank included): how many pixels wide the colour and normal texel is where they land;
   3. the memory of all ground maps with the tracer's pages of them, against the plan before the window had maps of its own (mtn-comb16);
   4. the snow's own normal map in the bake: the frame of tracer.js bakeOf against the one three.js makes from the uv. */
import fs from 'node:fs';
import { CAMS, NEAR_CAMS, ptGround } from './ptGround.mjs';
import { splitRects, WIN } from '../../src/macro/tracerWindow.js';
import { footprint, planBands, steepTiers, cameraVis, horizonTable } from '../../src/macro/tracerPlan.js';
import { planSteep } from '../../src/macro/tracerSteep.js';
import { halves, nrmBudget, NRM_TEXELS, DMAX, BAND_TEXELS, STEEP_PX } from '../../src/macro/tracerNormal.js';
const fails = [], ok = (c, m) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if (!c) fails.push(m); };
const src = fs.readFileSync(new URL('../../vendor/gpt/webgpu/AtlasTexture.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n'), part = (a, b) => src.slice(src.indexOf(a), src.indexOf(b)), pack = new Function(`${part('function skylineFit', '// Packs a set of textures')}\nreturn function ${part('_packTextures( textures, width, height ) {', '\t_buildTextureInfo( placements ) {')}`)(); /* the file itself needs the path tracer's packages */
const sq = n => ({ width: n, height: n }), mb = L => (L.reduce((q, t) => q + t.width * t.height * 4, 0) + pack(L, 4096, 4096).pageCount * 4096 ** 2 * 4) / 1048576;
const memory = (bands, atlases, budget) => {
 const ats = atlases.filter(a => a.nv && !a.tile), maps = [...Array(2).fill({ n: 4096 ** 2, kind: 'wide', w: 4096, h: 4096 }), ...bands.map(b => ({ n: b.pw * b.ph, kind: 'band', w: b.pw, h: b.ph })), ...ats.map(a => ({ n: a.PX ** 2, kind: 'steep', w: a.PX, h: a.PX }))], H = halves(maps, budget).half;
 return mb([sq(4096), sq(4096), ...maps.map(m => ({ width: m.w, height: m.h })), ...atlases.filter(a => a.tile && a.nv).map(a => sq(a.PX)), ...maps.map((m, i) => ({ width: m.w / (H[i] ? 2 : 1), height: m.h / (H[i] ? 2 : 1) }))]);
};
const area = (A, i) => { const P = A.position[0], u = [0, 1, 2].map(k => P[i * 9 + 3 + k] - P[i * 9 + k]), v = [0, 1, 2].map(k => P[i * 9 + 6 + k] - P[i * 9 + k]); return Math.hypot(u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]) / 2; };
for (const [name, cam] of Object.entries({ ...NEAR_CAMS, k: CAMS.k, v: CAMS.v, c40: CAMS.c40 })) {
 const G = ptGround(...cam), { win, p, B, Wp, S, Ht, bands, plan } = G, rects = bands.bands, inW = (x, z) => Math.max(Math.abs(x), Math.abs(z)) < WIN, ground = (x, z) => (inW(x, z) ? Ht(x, z) : S.M(x, z));
 console.log(`${name}: ${rects.length} bands from ${bands.dmin.toFixed(1)} m, ${(bands.texels / 1e6).toFixed(1)} Mtexel, ${bands.k.toFixed(2)} pixels a texel`);
 const t0 = performance.now(), { parts, rest } = splitRects({ position: [win.position, 3], normal: [win.normal, 3], uv: [win.uv, 2] }, win.index, rects), ms = performance.now() - t0;
 let a0 = 0, a1 = 0, out = 0, off = 0; const soup = { position: [Float32Array.from(win.index.length * 3 ? Array.from({ length: win.index.length * 3 }, (_, i) => win.position[win.index[(i / 3) | 0] * 3 + (i % 3)]) : [])] };
 for (let i = 0; i < win.index.length / 3; i++) a0 += area(soup, i);
 [...parts, rest].forEach((q, r) => { if (!q) return; const P = q.A.position[0], U = q.A.uv[0]; for (let i = 0; i < q.n / 3; i++) { a1 += area(q.A, i); const x = (P[i * 9] + P[i * 9 + 3] + P[i * 9 + 6]) / 3, z = (P[i * 9 + 2] + P[i * 9 + 5] + P[i * 9 + 8]) / 3, own = rects.findIndex(b => x >= b.x0 && x <= b.x1 && z >= b.z0 && z <= b.z1); if ((own < 0 ? rects.length : own) !== r && area(q.A, i) > 1e-4) out++; } for (let i = 0; i < q.n; i++) off = Math.max(off, Math.abs(U[i * 2] - 0.5 - P[i * 3] / 900) * 900, Math.abs(U[i * 2 + 1] - 0.5 + P[i * 3 + 2] / 900) * 900); });
 ok(Math.abs(a1 / a0 - 1) < 1e-5 && out === 0 && off < 1e-3, `the cut covers the window once: ${a0.toFixed(0)} m2 of ground, ${a1.toFixed(0)} in the pieces, ${out} in a wrong band, map place off by ${(off * 1000).toFixed(2)} mm at most (${ms.toFixed(0)} ms)`);
 if (NEAR_CAMS[name] || name === 'k') {
  const rays = []; for (let j = 0; j < 100; j++) for (let i = 0; i < 150; i++) { const a = ((2 * i + 1) / 150 - 1) * B.tanH, b = ((2 * j + 1) / 100 - 1) * B.tanV, r = [0, 1, 2].map(k => B.fwd[k] + B.right[k] * a + B.up[k] * b), l = Math.hypot(...r); rays.push(r.map(v => v / l)); }
  const R = footprint(p, rays, ground, DMAX, true).filter(q => inW(q.x, q.z)).map(q => { const b = rects.find(e => q.x >= e.x0 && q.x <= e.x1 && q.z >= e.z0 && q.z <= e.z1); return { r: (b ? b.texel : 2500 / 4096) / (q.d * G.pixRad), b, d: q.d }; }), L = R.map(q => q.r).sort((a, b) => a - b), at = u => L[Math.floor((L.length - 1) * u)], none = R.filter(q => !q.b).length / R.length;
  ok(at(0.5) < 1.4 && at(0.99) < 2 && none < 0.002, `${((R.length / rays.length) * 100).toFixed(0)} % of the picture is window ground, from ${Math.min(...R.map(q => q.d)).toFixed(1)} m: a texel is ${at(0.5).toFixed(2)} pixels in the middle, ${at(0.99).toFixed(2)} at 99 % (was ${(2500 / 4096 / G.pixRad / R.map(q => q.d).sort((a, b) => a - b)[R.length >> 1]).toFixed(0)} in the middle); ${(none * 100).toFixed(2)} % on no band`);
 }
 { /* the plan as it was: bands from 20 m on with 30 m round them, over the chunks alone; the same chunks */
  const r33 = []; for (let j = 0; j <= 32; j++) for (let i = 0; i <= 32; i++) { const a = (i / 16 - 1) * B.tanH, b = (j / 16 - 1) * B.tanV, r = [0, 1, 2].map(k => B.fwd[k] + B.right[k] * a + B.up[k] * b), l = Math.hypot(...r); r33.push(r.map(v => v / l)); }
  const b0 = planBands(footprint(p, r33, S.M, DMAX), { W: Wp, dmaxCap: DMAX, budget: BAND_TEXELS }), hz = horizonTable(p, S.M, { maxD: DMAX }), I = G.I.slice(0, G.nC * 3), s0 = planSteep(G.P, G.N, I, G.nC, { cx: p.x, cz: p.z, cy: p.y, back: true, vis: cameraVis(p, B, hz, { widen: 1.25 }), tiers: steepTiers(b0.dmin, { W: Wp, n: 4, dmax: DMAX, px: STEEP_PX }) });
  const old = memory(b0.bands, [...s0.atlases, ...plan.atlases.filter(a => a.tile)], NRM_TEXELS), now = memory(rects, plan.atlases, nrmBudget(bands.dmin));
  ok(now - old <= 250, `the ground's maps and the tracer's pages: ${old.toFixed(0)} -> ${now.toFixed(0)} MB, ${(now - old).toFixed(0)} more (limit 250)`);
 }
}
{ /* three.js NormalMapNode (MIT, Copyright (c) 2010-2026 three.js authors) without tangents: the frame from the screen's steps of the position and the uv */
 const dot = (a, b) => a.reduce((s, v, i) => s + v * b[i], 0), cr = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], unit = v => { const l = Math.hypot(...v); return v.map(c => c / l); }; let worst = 0, sd = 3; const rnd = () => ((sd = (Math.imul(sd, 1664525) + 1013904223) >>> 0) / 4294967296) - 0.5;
 for (let i = 0; i < 5000; i++) {
  const N = unit([rnd(), 0.8, rnd()]), on = v => { const k = dot(v, N) / N[1]; return [v[0], v[1] - k, v[2]]; }, q0 = on([rnd(), 0, rnd()]), q1 = on([rnd(), 0, rnd()]), up = cr(q0, q1), [a, b] = dot(up, N) > 0 ? [q0, q1] : [q1, q0], st0 = [a[0] / 900, -a[2] / 900], st1 = [b[0] / 900, -b[2] / 900];
  const q1p = cr(b, N), q0p = cr(N, a), T = q1p.map((v, k) => v * st0[0] + q0p[k] * st1[0]), Bt = q1p.map((v, k) => v * st0[1] + q0p[k] * st1[1]), sc = 1 / Math.sqrt(Math.max(dot(T, T), dot(Bt, Bt))), c = unit([rnd() * 0.6, rnd() * 0.6, 1]), three = unit(N.map((v, k) => T[k] * sc * c[0] + Bt[k] * sc * c[1] + v * c[2]));
  const t = unit([1 - N[0] * N[0], -N[1] * N[0], -N[2] * N[0]]), bb = unit(cr(N, t)), mine = unit(N.map((v, k) => t[k] * c[0] + bb[k] * c[1] + v * c[2])); worst = Math.max(worst, Math.acos(Math.min(1, dot(three, mine))) * 57.29578);
 }
 ok(worst < 8, `the snow's normal map lies as three.js lays it: at most ${worst.toFixed(1)} degrees apart on slopes up to 40 degrees (a turned or mirrored map: over 25)`);
}
console.log(fails.length ? 'FAILED: ' + fails.length : 'ALL OK'); process.exit(fails.length ? 1 : 0);
