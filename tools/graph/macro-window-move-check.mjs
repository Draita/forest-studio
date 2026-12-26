/* node tools/graph/macro-window-move-check.mjs : the window's edge before and after the window moves (plain node, no graphics card). For the default window and three moved ones, all round the border every 0.5 m
   (outside the river's sunk strip):
   1. border: height step and angle between the shading normals of the window's 3 m grid and of the apron strip on the same border point,
   2. hand-over: where the macro chunk (as drawn, 80 m chunks) rises through the apron, the angle between the two shading normals there,
   3. move: the ground drawn at the same world point before (default window) and after the move, along the new border: height and normal difference. A move is a full rebuild (world.js publish), so this is a change
      in time, never an edge on screen: printed, not judged.
   Limits for 1: 3 cm and 5 degrees, what the eye finds from 2 m. */
import './_docstub.mjs';
import * as THREE from 'three';
import { macroGrid } from '../../src/macro/height.js';
import { sampler, pickWindow } from '../../src/macro/sample.js';
import { windowRiver, windowRivers } from '../../src/macro/rivers.js';
import { MF } from '../../src/macro/field.js';
import * as AP from '../../src/macro/apron.js';
const { apronMesh, apronAt, APRON, AB, ROWS, SP } = AP;
import { fillMacro } from '../../src/macro/chunkFill.js';
import { NV, NC } from '../../src/macro/chunkgrid.js';
import { makeTerrain, decodeSculpt, TERRAIN_DEF } from '../../src/graph/lib/terrainH.js';
import { createNoise2D } from '../../src/graph/lib/noise.js';
import { mul } from '../../src/lib/util.js';
import { appGrid } from './_appgrid.mjs';
const { GT } = await import('../../src/gen/terrain.js');
const bad = [], ok = (c, m) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if (!c) bad.push(m); };
const N1 = 301, W = { seed: 1, size: 10000, mtnH: 1500, mtnScale: 1, erosion: 0.6 }, g = macroGrid(W), pw = pickWindow(g);
const nrm = v => { const l = Math.hypot(...v) || 1; return v.map(q => q / l); }, ang = (a, b) => Math.acos(Math.min(1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2])) * 180 / Math.PI, lerp3 = (a, b, f) => nrm(a.map((v, k) => v + (b[k] - v) * f));
const stat = l => { const s = Float64Array.from(l).sort(), q = p => s[Math.min(s.length - 1, Math.floor(p * s.length))] ?? 0; return { med: q(.5), p95: q(.95), max: s.at(-1) ?? 0 }; }, f2 = o => `median ${o.med.toFixed(2)}, 95 % ${o.p95.toFixed(2)}, worst ${o.max.toFixed(2)}`;
const make = (dx, dz) => {
 const wx = pw.wx + dx, wz = pw.wz + dz, L0 = sampler(g, { wx, wz, L0: 0 }).alt(0, 0), S = sampler(g, { wx, wz, L0 });
 MF.M = S.M; MF.key = 'move' + dx + ',' + dz; MF.riv = windowRiver(g, wx, wz); MF.rivs = windowRivers(g, wx, wz); MF.lyr = { treeline: 1150, snowline: 1300, cover: 0.6, L0, expo: () => 1, scree: S.scree };
 const T = { ...TERRAIN_DEF, seed: 5, stream: true, macro: true }, noise = createNoise2D(mul(T.seed * 7919)), SC = decodeSculpt('');
 GT.prep(T, noise, makeTerrain(T, { noise, SC, GT }).Hu);
 const t = makeTerrain(T, { noise, SC, GT }), HA = appGrid(T, noise, SC, GT), pos = new Float32Array(N1 * N1 * 3);
 for (let v = 0; v < N1 * N1; v++) { const x = (v % N1) * 3 - 450, z = Math.floor(v / N1) * 3 - 450; pos.set([x, HA(x, z), z], v * 3); }
 const Hg = t.Hg(pos), tCol = t.tCol(Hg);
 GT.build({ THREE, group: new THREE.Group(), Hg, tCol, snow: new THREE.MeshBasicMaterial(), base: pos, carve() {} }); APRON.sink = GT.sinkApron;
 const ix = []; for (let j = 0; j < N1 - 1; j++) for (let i = 0; i < N1 - 1; i++) { const a = j * N1 + i; ix.push(a, a + N1, a + 1, a + 1, a + N1, a + N1 + 1); }
 const G = new THREE.BufferGeometry(); G.setAttribute('position', new THREE.BufferAttribute(pos, 3)); G.setIndex(ix); G.computeVertexNormals();
 const A = apronMesh(Hg, S.M, tCol), ag = new THREE.BufferGeometry(); ag.setAttribute('position', new THREE.Float32BufferAttribute(A.P, 3)); ag.setIndex(A.I); ag.computeVertexNormals(); const aN = ag.attributes.normal.array; let down = 0; for (let v = 0; v < aN.length; v += 3) if (aN[v + 1] < 0) { down++; for (let k = 0; k < 3; k++) aN[v + k] *= -1; /* the double sided material turns it back */ }
 if (!process.argv.includes('--before')) AP.edgeNormals(aN, G.attributes.normal.array, (x, z) => S.top(x, z, 2.5));
 return { wx, wz, L0, S, Hg, tCol, gN: G.attributes.normal.array, A, aN, down, sink: (x, z) => GT.sinkApron(x, z) };
};
const edge = (e, a) => (e === 0 ? [a, -450, 0, -1] : e === 1 ? [450, a, 1, 0] : e === 2 ? [-a, 450, 0, 1] : [-450, -a, -1, 0]);
let old = null; /* --before: without the strip's edge normals */
for (const [dx, dz] of [[0, 0], [30, 0], [120, 90], [640, 2900]]) {
 const w = make(dx, dz), nm = dx || dz ? `moved (${dx}, ${dz})` : 'default', nR = ROWS.length, per = 900 / SP, step = [], an = [], hand = [], mh = [], mn = [];
 const sunk = (x, z) => [0, 4, -4].some(a => [0, 4, -4].some(b => w.sink(x + a, z + b) > 0));
 const E = { S: w.S, grid: g, world: { wx: w.wx, wz: w.wz, L0: w.L0 }, lyr: MF.lyr, Ht: w.Hg, apron: true }, out = { pos: new Float32Array(NV * 3), nor: new Float32Array(NV * 3), col: new Float32Array(NV * 3), uv: new Float32Array(NV * 2) }, cc = new Map();
 const chunk = (x, z) => { const s = 80, cx = Math.floor(x / s) * s, cz = Math.floor(z / s) * s, k = cx + ',' + cz; let c = cc.get(k); if (!c) { fillMacro(E, { x0: cx, z0: cz, size: s }, out); cc.set(k, (c = [out.pos.slice(), out.nor.slice()])); }
  const h = s / (NC - 1), fi = (x - cx) / h, fj = (z - cz) / h, i = Math.min(NC - 2, Math.floor(fi)), j = Math.min(NC - 2, Math.floor(fj)), u = fi - i, v = fj - j, at = (A, k) => { const q = (a, b) => A[(b * NC + a) * 3 + k]; return (q(i, j) * (1 - u) + q(i + 1, j) * u) * (1 - v) + (q(i, j + 1) * (1 - u) + q(i + 1, j + 1) * u) * v; }; return [at(c[0], 1), nrm([at(c[1], 0), at(c[1], 1), at(c[1], 2)])]; };
 let wa = [0];
 for (let e = 0; e < 4; e++) for (let i = 1; i < per; i++) {
  const a = -450 + i * SP, [x, z, ox, oz] = edge(e, a); if (sunk(x, z)) continue;
  /* the window grid's border vertices either side */
  const gx = (x + 450) / 3, gz = (z + 450) / 3, i0 = Math.min(N1 - 2, Math.floor(gx)), j0 = Math.min(N1 - 2, Math.floor(gz)), al = ox ? gz - j0 : gx - i0, v0 = ox ? j0 * N1 + (ox > 0 ? 300 : 0) : (oz > 0 ? 300 : 0) * N1 + i0, v1 = ox ? v0 + N1 : v0 + 1, N3 = (A, v) => [A[v * 3], A[v * 3 + 1], A[v * 3 + 2]];
  const nw = lerp3(N3(w.gN, v0), N3(w.gN, v1), al), av = ((e * per + i) * nR + 1), na = N3(w.aN, av), d = ang(nw, na);
  step.push(Math.abs(w.A.P[av * 3 + 1] - w.Hg(Math.max(-449.999, Math.min(449.999, x)), Math.max(-449.999, Math.min(449.999, z))))); an.push(d); if (d > wa[0]) wa = [d, x, z];
  if (i % 4 === 0) for (let o = 20; o <= AB + 4; o += .5) { const px = x + ox * o, pz = z + oz * o, [m, n] = chunk(px, pz); if (o < AB && m < apronAt(w.Hg, w.S.M, px, pz, false)) continue; let k = 0; while (k < nR - 2 && o >= ROWS[k + 1]) k++; const r = (e * per + i) * nR + k; hand.push(ang(lerp3(N3(w.aN, r), N3(w.aN, r + 1), Math.min(1, (o - ROWS[k]) / (ROWS[k + 1] - ROWS[k]))), n)); break; }
  if (old && i % 2 === 0) { const X = x + w.wx - old.wx, Z = z + w.wz - old.wz, ho = (p, q) => old.L0 + (Math.max(Math.abs(p), Math.abs(q)) < 450 ? old.Hg(p, q) : Math.max(Math.abs(p), Math.abs(q)) < 450 + AB ? apronAt(old.Hg, old.S.M, p, q, true) : old.S.M(p, q)), hn = (p, q) => w.L0 + (Math.max(Math.abs(p), Math.abs(q)) < 450 ? w.Hg(p, q) : apronAt(w.Hg, w.S.M, p, q, true)), N = h => (p, q) => nrm([h(p - 1.5, q) - h(p + 1.5, q), 3, h(p, q - 1.5) - h(p, q + 1.5)]); mh.push(Math.abs(ho(X, Z) - hn(x, z))); mn.push(ang(N(ho)(X, Z), N(hn)(x, z))); }
 }
 const s = stat(step), n = stat(an);
 ok(s.max <= .03, `${nm}: border height step, window ground to apron, ${step.length} points: ${f2({ med: s.med * 100, p95: s.p95 * 100, max: s.max * 100 })} cm (limit 3)`);
 ok(n.max <= 5, `${nm}: border normal step, window ground to apron: ${f2(n)} degrees (limit 5; ${an.filter(v => v > 5).length} points over, worst at (${wa[1]}, ${wa[2]}))`);
 console.log(`     ${nm}: hand-over apron to macro chunk, ${hand.length} points: normals ${f2(stat(hand))} degrees, ${hand.filter(v => v > 5).length} over 5 (steep rock; printed, not judged)`);
 if (old) console.log(`     ${nm}: same world point before and after the move, along the new border: height ${f2(stat(mh))} m, normal ${f2(stat(mn))} degrees`);
 ok(!w.down, `${nm}: ${w.down} of ${w.aN.length / 3} strip vertices have a normal that points down (triangles wound the wrong way)`);
 old ??= w;
}
console.log(bad.length ? bad.length + ' FAIL' : 'ALL OK'); process.exit(bad.length ? 1 : 0);
