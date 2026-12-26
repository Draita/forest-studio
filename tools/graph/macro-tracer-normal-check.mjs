/* node tools/graph/macro-tracer-normal-check.mjs : the normal and colour Render mode bakes for the ground (src/macro/tracer.js, tracerNormal.js) against the ground shader's own at the same points, without a graphics card.
   The shader's source runs on the CPU (aerialGround.mjs). Reference: groundNodes as the render camera's picture draws it, pixel by pixel (no light terms). Bake: the same nodes at the texel step of the map that serves the point,
   along that map's own axes, written in the tangent frame at 8 bits, averaged 2 x 2 where the map is kept at half size, and decoded as the path tracer does (vendor/gpt material.wgsl.js). By distance; then the two sides of every border
   between two maps at the same points. */
import fs from 'node:fs';
import path from 'node:path';
import * as THREE from 'three';
import { world } from './aerialGround.mjs';
import { tsl, compile, input } from './tslcpu.mjs';
import { CAMS, NEAR_CAMS, ptGround } from './ptGround.mjs';
import { NC, NV } from '../../src/macro/chunkgrid.js';
import { cameraVis, horizonTable } from '../../src/macro/tracerPlan.js';
import { encode, decode, to8, from8, halves, nrmBudget, NRM_TEXELS } from '../../src/macro/tracerNormal.js';
const fails = [], ok = (c, m) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if (!c) fails.push(m); };
let sd = 7; const rnd = () => ((sd = (Math.imul(sd, 1664525) + 1013904223) >>> 0) / 4294967296), dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], unit = v => { const l = Math.hypot(...v) || 1; return v.map(c => c / l); }, deg = (a, b) => (Math.acos(Math.min(1, Math.max(-1, dot(unit(a), unit(b))))) * 180) / Math.PI;
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], med = L => L.sort((a, b) => a - b)[L.length >> 1];
/* the frame: any normal within 80 degrees of N comes back, whatever the angle between N and T */
{ let w0 = 0, w8 = 0; for (let i = 0; i < 20000; i++) { const N = unit([rnd() - 0.5, rnd() - 0.5, rnd() - 0.5]); let T = unit([rnd() - 0.5, rnd() - 0.5, rnd() - 0.5]); if (Math.abs(dot(N, T)) > 0.75) continue; const n = unit(N.map(v => v + 1.4 * (rnd() - 0.5))), c = encode(n, N, T); w0 = Math.max(w0, deg(decode(c, N, T), n)); w8 = Math.max(w8, deg(decode(from8(to8(c)), N, T), n)); }
 ok(w0 < 1e-3 && w8 < 1, `the tangent frame gives the normal back: worst ${w0.toFixed(5)} degrees, ${w8.toFixed(2)} at 8 bits`); }
{ const M = 4096 * 4096, big = halves([{ n: M, kind: 'wide' }, { n: M, kind: 'wide' }, ...Array(3).fill({ n: 10.6e6, kind: 'band' }), ...[3072 * 3072, M, M, M / 4].map(n => ({ n, kind: 'steep' }))]);
 ok(big.texels <= big.budget, `the largest plan's normals: ${(big.texels / 1e6).toFixed(1)} Mtexel, ${((big.texels * 8) / 1048576).toFixed(0)} MB with the tracer's copy (limit ${((big.budget * 8) / 1048576).toFixed(0)}, ${((NRM_TEXELS * 8) / 1048576).toFixed(0)} less the finer near rock), ${big.half.filter(Boolean).length} of ${big.half.length} at half size`); }

/* the memory of a camera's ground maps, packed by the tracer's own packer: the maps and its pages of them; was: the colour alone, the nearest steep atlas at most 2048 px */
const src = fs.readFileSync(new URL('../../vendor/gpt/webgpu/AtlasTexture.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n'), cut = (a, b) => src.slice(src.indexOf(a), src.indexOf(b)), pack = new Function(`${cut('function skylineFit', '// Packs a set of textures')}\nreturn function ${cut('_packTextures( textures, width, height ) {', '\t_buildTextureInfo( placements ) {')}`)(); /* the file itself needs the path tracer's packages */
const memory = G => {
 const sq = n => ({ width: n, height: n }), base = [sq(4096), sq(4096), sq(4096), sq(4096), ...(G.bands?.bands ?? []).map(b => ({ width: b.pw, height: b.ph })), ...G.plan.atlases.filter(a => a.tile && a.nv).map(a => sq(a.PX))], ats = G.plan.atlases.filter(a => a.nv && !a.tile), maps = [...Array(2).fill({ n: 4096 ** 2, kind: 'wide', w: 4096, h: 4096 }), ...G.bands.bands.map(b => ({ n: b.pw * b.ph, kind: 'band', w: b.pw, h: b.ph })), ...ats.map(a => ({ n: a.PX ** 2, kind: 'steep', w: a.PX, h: a.PX }))], H = halves(maps, nrmBudget(G.bands.dmin));
 const mb = L => (L.reduce((q, t) => q + t.width * t.height * 4, 0) + pack(L, 4096, 4096).pageCount * 4096 ** 2 * 4) / 1048576, old = mb([...base, ...ats.map((a, i) => sq(Math.min(a.PX, i ? 4096 : 2048)))]), now = mb([...base, ...ats.map(a => sq(a.PX)), ...maps.map((m, i) => ({ width: m.w / (H.half[i] ? 2 : 1), height: m.h / (H.half[i] ? 2 : 1) }))]);
 return { old, now, half: H.half.map((h, i) => h && maps[i].kind).filter(Boolean) };
};
const root = path.resolve(import.meta.dirname, '../..'), F0 = 35, tanV = (0.5 * 35) / 1.5 / F0, view = { tanV, h: 1000 };
const w = await world(root, { photo: true, view }), eye = tsl.uniform(new THREE.Vector3()), tx = tsl.uniform(1), px = tsl.uniform(0.001), mk = (win, ...a) => { const m = { color: { set() {} }, sheenColor: { r: 0, g: 0, b: 0 }, sheen: 0 }; w.ground(m, win, ...a); return compile({ col: m.colorNode, nrm: m.bakeNormalView }); };
const flat = { normal: input('nw', 3) } /* the window's form of the rule, without the snow's own normal map (macro-tracer-window-check.mjs has its frame) */, picC = mk(false, eye), bakeC = mk(false, eye, tx, px), picW = mk(flat, eye), bakeW = mk(flat, eye, tx, px), B = 512;
/* L: [{ p, N, dx, dy }]: the point, the mesh normal, the steps to the two neighbour lanes; returns [{ col, nrm }] */
const evalAt = (runs, L) => { const out = new Array(L.length); for (const wn of [false, true]) { const ix = L.map((q, i) => i).filter(i => !!L[i].win === wn); if (ix.length) evalOf(runs[+wn], ix.map(i => L[i])).forEach((r, j) => (out[ix[j]] = r)); } return out; };
const pic = [picC, picW], bake = [bakeC, bakeW];
const evalOf = (run, L) => { const out = []; for (let s = 0; s < L.length; s += B) { const P = [0, 1, 2].map(() => new Float64Array(3 * B)), Q = [0, 1, 2].map(() => new Float64Array(3 * B)); for (let i = 0; i < B; i++) { const q = L[Math.min(L.length - 1, s + i)]; for (let k = 0; k < 3; k++) { P[k][i] = q.p[k]; P[k][i + B] = q.p[k] + q.dx[k]; P[k][i + 2 * B] = q.p[k] + q.dy[k]; for (let l = 0; l < 3; l++) Q[k][i + l * B] = q.N[k]; } } const r = run({ p: P, nw: Q }, B); for (let i = 0; i < Math.min(B, L.length - s); i++) out.push({ col: [0, 1, 2].map(k => (r.col[k] ?? r.col[0])[i]), nrm: [0, 1, 2].map(k => r.nrm[k][i]) }); } return out; };
const onFace = (v, dir, F) => { const c = dot(dir, F), k = dot(v, F) / (Math.abs(c) < 0.05 ? 0.05 : c); return v.map((a, i) => a - dir[i] * k); }; /* a step across a view along dir, on the plane of the face */
/* one map's texel at the points: m = { right, down (unit), dir, tr, td (texel m), T, half } */
function bakeAt(pts) {
 const groups = new Map(); pts.forEach((q, i) => { const k = q.m.tex; (groups.get(k) ?? groups.set(k, []).get(k)).push(i); });
 const out = new Array(pts.length);
 for (const [t, ix] of groups) {
  tx.value = t; const L = [], ref = [];
  for (const i of ix) { const { p, N, F, m, win } = pts[i], dx = onFace(m.right.map(v => v * m.tr), m.dir, F), dy = onFace(m.down.map(v => v * m.td), m.dir, F); for (const [a, b] of m.half ? [[-0.5, -0.5], [0.5, -0.5], [-0.5, 0.5], [0.5, 0.5]] : [[0, 0]]) { L.push({ p: p.map((v, k) => v + dx[k] * a + dy[k] * b), N, dx, dy, win }); ref.push(i); } }
  const R = evalAt(bake, L), acc = new Map();
  R.forEach((r, j) => { const i = ref[j], { N, m } = pts[i], c = from8(to8(encode(unit(r.nrm), N, m.T))), a = acc.get(i) ?? acc.set(i, { c: [0, 0, 0], col: [0, 0, 0], n: 0 }).get(i); a.n++; for (let k = 0; k < 3; k++) { a.c[k] += c[k]; a.col[k] += r.col[k]; } });
  for (const [i, a] of acc) out[i] = { nrm: decode(from8(to8(a.c.map(v => v / a.n))), pts[i].N, pts[i].m.T), col: a.col.map(v => v / a.n) };
 }
 return out;
}
const D = [0, 10, 80, 450, 2000, 5200, 1e9], NAME = ['0-10 m', '10-80 m', '80-450 m', '450-2000 m', '2000-5200 m', 'past 5200 m'], per = NAME.map(() => []), seams = [];
for (const [name, [o, t, f]] of Object.entries({ ...CAMS, ...NEAR_CAMS })) {
 const G = ptGround(o, t, f), { P, N, I, p, plan, bands } = G, vis = cameraVis(p, G.B, horizonTable(p, G.S.M, { maxD: 9000 }), { widen: 1, r: 0 }), cam = [p.x, p.y, p.z];
 eye.value.set(...cam); w.camP.value.set(...cam); px.value = G.pixRad;
 const ats = plan.atlases.filter(a => a.nv && !a.tile), H = halves([{ n: 4096 ** 2, kind: 'wide' }, { n: 4096 ** 2, kind: 'wide' }, ...bands.bands.map(b => ({ n: b.pw * b.ph, kind: 'band' })), ...ats.map(a => ({ n: a.PX ** 2, kind: 'steep' }))], nrmBudget(bands.dmin)).half, own = new Map();
 ats.forEach((at, i) => at.patches.forEach(r => r.tris.forEach(k => own.set(k, { at, r, half: H[2 + bands.bands.length + i] }))));
 const top = (N0, texel, half) => { const T = unit([1 - N0[0] * N0[0], -N0[1] * N0[0], -N0[2] * N0[0]]); return { right: [1, 0, 0], down: [0, 0, 1], dir: [0, 1, 0], tr: texel, td: texel, tex: texel, T, half }; };
 const patch = ({ at, r, half }) => { const a = 1 / (at.dens * r.k * r.fr), b = 1 / (at.dens * r.k * r.fu); return { right: r.right, down: r.up.map(v => -v), dir: r.dir, tr: a, td: b, tex: Math.sqrt(a * b), T: r.right, half }; };
 if (CAMS[name]) { const M = memory(G); ok(M.now - M.old <= 400, `${name}: the ground's maps with the tracer's pages ${M.old.toFixed(0)} -> ${M.now.toFixed(0)} MB, ${(M.now - M.old).toFixed(0)} more (limit 400); normals at half size: ${M.half.join(', ')}`); }
 /* triangles in view, picked by their share of the picture */
 const cand = []; let sum = 0;
 for (let k = 0; k < G.nt; k++) { const a = [0, 1, 2].map(m => I[k * 3 + m]); if (!plan.A[k] || k >= G.nK || (k < G.nC && (a.some(v => v % NV >= NC * NC) || G.skip(k)))) continue; /* the rock tiles keep their mesh relief */ const c = [0, 1, 2].map(m => (P[a[0] * 3 + m] + P[a[1] * 3 + m] + P[a[2] * 3 + m]) / 3), v = cam.map((q, m) => q - c[m]), d = Math.hypot(...v), F = [...plan.F.subarray(k * 3, k * 3 + 3)], cs = dot(F, v) / d; if (cs < 0.05 || dot(v, G.B.fwd) >= 0 || !vis(...c) || (k < G.nC && Math.max(Math.abs(c[0]), Math.abs(c[2])) < 450)) continue; cand.push([k, (sum += (plan.A[k] * cs) / d / d), D.findIndex(e => d < e) - 1]); }
 for (let b = 0; b < NAME.length; b++) {
  const C = cand.filter(c => c[2] === b); if (C.length < 20) continue;
  const pts = []; for (let i = 0; i < 700; i++) {
   const k = C[(rnd() * C.length) | 0][0], a = [0, 1, 2].map(m => I[k * 3 + m]); let u = rnd(), v = rnd(); if (u + v > 1) (u = 1 - u), (v = 1 - v); const W3 = [1 - u - v, u, v], at = A => [0, 1, 2].map(m => W3[0] * A[a[0] * 3 + m] + W3[1] * A[a[1] * 3 + m] + W3[2] * A[a[2] * 3 + m]), q = at(P), N0 = unit(at(N)), F = [...plan.F.subarray(k * 3, k * 3 + 3)], e = q.map((c, m) => c - cam[m]), d = Math.hypot(...e), ray = unit(e), s = own.get(k);
   const bi = bands.bands.findIndex(z => q[0] >= z.x0 && q[0] <= z.x1 && q[2] >= z.z0 && q[2] <= z.z1), wide = Math.max(Math.abs(e[0]), Math.abs(e[2])) < 1250 ? 2500 / 4096 : 1e4 / 4096;
   const m = s ? patch(s) : bi >= 0 ? top(N0, bands.bands[bi].texel, H[2 + bi]) : top(N0, wide, true), rx = unit(cross(ray, [0, 1, 0])), ry = cross(ray, rx), pr = G.pixRad * d;
   pts.push({ p: q, N: N0, F, d, m, dx: onFace(rx.map(c => c * pr), ray, F), dy: onFace(ry.map(c => c * pr), ray, F), other: s ? (bi >= 0 ? top(N0, bands.bands[bi].texel, H[2 + bi]) : null) : bi >= 0 && bi + 1 < bands.bands.length ? top(N0, bands.bands[bi + 1].texel, H[3 + bi]) : null, steep: !!s, win: k >= G.nC });
  }
  const R = evalAt(pic, pts), Rt = evalAt(pic, pts.map(q => ({ ...q, dx: q.dx.map((v, k) => v * 0.8 + q.dy[k] * 0.6), dy: q.dy.map((v, k) => v * 0.8 - q.dx[k] * 0.6) }))), K = bakeAt(pts); /* Rt: the camera rolled by 37 degrees */ pts.forEach((q, i) => per[b].push({ old: deg(q.N, R[i].nrm), now: deg(K[i].nrm, R[i].nrm), roll: deg(Rt[i].nrm, R[i].nrm), tilt: deg(q.N, K[i].nrm), dc: Math.abs(K[i].col[1] - R[i].col[1]), sc: K[i].col[1] - R[i].col[1], g: R[i].col[1], steep: q.steep }));
  /* the borders: the same points from the map on the other side (the next band; for a patch the band beside it) */
  const E = pts.map((q, i) => [q, i]).filter(([q]) => q.other && (!q.steep || q.F[1] > 0.55)), O = bakeAt(E.map(([q]) => ({ ...q, m: q.other })));
  for (const st of [false, true]) { const J = E.map(([q, i], j) => [q, K[i], O[j]]).filter(([q]) => q.steep === st); if (J.length < 60) continue; const n = J.length, mean = [0, 1, 2].map(k => J.reduce((s, x) => s + x[2].nrm[k] - x[1].nrm[k], 0) / n), g = J.reduce((s, x) => s + x[1].col[1], 0) / n, rough = x => J.reduce((s, y) => s + deg(y[x].nrm, y[0].N), 0) / n; seams.push({ at: `${name} ${NAME[b]} ${st ? 'patch / band' : 'band / next band'}`, n, tilt: (Math.hypot(...mean) * 180) / Math.PI, col: J.reduce((s, x) => s + x[2].col[1] - x[1].col[1], 0) / n / g, rough: rough(2) / rough(1) - 1 }); }
 }
}
console.log('by distance, all cameras: the angle to the picture shader\'s own normal (median, 90 %) of the bare mesh normal (Render until now) and of the baked one; colour difference.\nThe bump follows the height from a pixel to the next one, so the shader itself gives another normal at a point when the camera rolls: that is the floor for any bake');
per.forEach((L, b) => { if (!L.length) return; for (const st of [false, true]) { const A = L.filter(x => x.steep === st); if (A.length < 100) continue; const q = (k, u) => A.map(x => x[k]).sort((x, y) => x - y)[Math.floor(A.length * u)], g = A.reduce((s, x) => s + x.g, 0) / A.length, bias = A.reduce((s, x) => s + x.sc, 0) / A.length / g, r = q('now', 0.5) / q('old', 0.5);
 console.log(`  ${NAME[b].padEnd(12)} ${st ? 'steep patches' : 'top maps     '} ${String(A.length).padStart(5)} points: mesh ${q('old', 0.5).toFixed(1)} (${q('old', 0.9).toFixed(1)}), baked ${q('now', 0.5).toFixed(1)} (${q('now', 0.9).toFixed(1)}), the shader against itself rolled ${q('roll', 0.5).toFixed(1)} (${q('roll', 0.9).toFixed(1)}) degrees; relief ${q('tilt', 0.5).toFixed(1)}; colour ${((q('dc', 0.5) / g) * 100).toFixed(1)} % median, mean off by ${(bias * 100).toFixed(1)} %`);
 ok(q('now', 0.5) < 1 + 1.25 * q('roll', 0.5) && r < 0.8, `${NAME[b]} ${st ? 'steep' : 'top'}: the baked normal is as near the shader's as the shader is to itself in a rolled camera (${(r * 100).toFixed(0)} % of the mesh's angle)`); ok(Math.abs(bias) < 0.03, `${NAME[b]} ${st ? 'steep' : 'top'}: the mean colour is the shader's within 3 %`); } });
console.log('the two maps on either side of a border, at the same points: mean normal, mean colour, strength of the relief');
for (const s of seams) console.log(`  ${s.at} (${s.n}): ${s.tilt.toFixed(2)} degrees, ${(s.col * 100).toFixed(1)} %, ${(s.rough * 100).toFixed(0)} %`);
const mx = k => Math.max(...seams.map(s => Math.abs(s[k])));
ok(mx('tilt') < 2, `no seam in the normal: the mean turns by at most ${mx('tilt').toFixed(2)} degrees across a border`); ok(mx('col') < 0.03, `no seam in colour: at most ${(mx('col') * 100).toFixed(1)} %`);
console.log(fails.length ? 'FAILED: ' + fails.length : 'ALL OK'); process.exit(fails.length ? 1 : 0);
