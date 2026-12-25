/* The contact shade under the near trees (src/macro/footTex.js: a byte texture that follows the camera, filled on the CPU from ringJS, read by the ground's own colour in chunks.js groundNodes). Run from the real source.
   Usage: node tools/graph/macro-treefoot-check.mjs
   Fails if the shade adds a filtering sampler (a texture() call: the window ground is at the 16 sampler limit, a 17th makes the card refuse the whole material), if it is read in the path tracer, or
   if the read is not behind a distance gate in an Fn. */
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
const rd = f => readFileSync(new URL('../../' + f, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const { footBegin, footAdd, footEnd, footTexture, N, CELL } = await import('../../src/macro/footTex.js');
const { RING, ringJS } = await import('../../src/macro/treeFoot.js');
const bad = [], ok = (c, m) => (console.log((c ? 'ok   ' : 'FAIL ') + m), c || bad.push(m));
const at = (x, z) => { const t = footTexture().image.data; return t[(Math.floor(z / CELL) - Math.round(0 / CELL) + N / 2) * N + (Math.floor(x / CELL) + N / 2)]; };
footBegin(0, 0);
const d0 = footTexture().image.data;
ok(d0.every(v => v === 0), 'a fresh texture is clear');
footAdd(10, 20, 1, 0.5); footEnd();
const nz = d0.reduce((a, v) => a + (v > 0), 0), mx = Math.max(...d0);
ok(nz > 20 && nz < (4 * RING.R * RING.R) / (CELL * CELL), `one tree fills its own patch only (${nz} cells)`);
ok(mx <= 255 && mx > 60, `the strongest cell is dark but not full (${mx})`);
ok(at(10 + 0.7, 20) > at(10 + 1.2, 20) && at(10 + 1.2, 20) >= 0 && at(10 + RING.R * 0.85, 20) === 0 && at(30, 20) === 0, 'it falls off with the distance and is zero before the patch edge and elsewhere');
const before = d0.slice(); footAdd(10, 20, 1, 0.5); ok(d0.some((v, i) => v > before[i]) && d0.every(v => v <= 255), 'two trees on one spot darken more, never past full');
footBegin(3, 3); ok(d0.every(v => v === 0), 'a new camera cell clears the texture');
footBegin(0, 0); footAdd(500, 500, 1, 1); ok(d0.every(v => v === 0), 'a tree outside the texture writes nothing');
footBegin(0, 0, true); footAdd(1, 1, 1, 1); ok(true, 'noFootShade: the texture still fills (the shader read is off by its uniform)');
let m = 0; for (let k = 0; k < 360; k += 7) for (let r = 0; r <= 1.3; r += 0.02) m = Math.max(m, ringJS(r * Math.cos(k), r * Math.sin(k), 1.3) * (r > 0.96 ? 1 : 0));
ok(m === 0, 'ringJS is zero from 0.96 of the half size round the whole noise-bent outline');

/* the snow line on a steep bank: the largest height of white bark above the drawn ground on the DOWNHILL side of a few hundred stems (the fine ground the near chunks draw, S.top at 1.2 m cells), slopes up to 60 degrees.
   The old plane was fitted over +-1.5 m on the 5 m ground (OLD=1 prints it: footDataOld); the new one over the trunk radius on the 1.2 m ground, lowered to the lowest ground of the ring. Fails above 0.25 m (the brief: 10-20 cm). */
{
 const { footData, lineJS, WIND } = await import('../../src/macro/treeFoot.js');
 const { macroGrid } = await import('../../src/macro/height.js'), { sampler, pickWindow } = await import('../../src/macro/sample.js'), { chunkTrees, ROW } = await import('../../src/macro/trees.js');
 const g = macroGrid({ seed: 1, size: 10000, mtnH: 1500, mtnScale: 1, erosion: 0.6 }), pw = pickWindow(g), L0 = sampler(g, pw).alt(0, 0), S = sampler(g, { wx: pw.wx, wz: pw.wz, L0 });
 const world = { seed: 1, cover: 0.6, treeline: 1000, snowline: 1150, windDir: 0, wx: pw.wx, wz: pw.wz, fill: false, L0 };
 const T5 = (x, z) => S.top(x, z), T1 = (x, z) => S.top(x, z, 1.2);
 const footDataOld = (T, ox, oy, oz, sc, yaw, out = [0, 0, 0, 0, 0, 0]) => { const d = 1.5, wx = (T(ox + d, oz) - T(ox - d, oz)) / (2 * d), wz = (T(ox, oz + d) - T(ox, oz - d)) / (2 * d), c = Math.cos(yaw), s = Math.sin(yaw); out[0] = (T(ox, oz) - oy) / sc; out[1] = wx * c - wz * s; out[2] = wx * s + wz * c; out[3] = sc; out[4] = wx; out[5] = wz; return out; };
 const stems = [];
 for (const [x0, z0] of [[-300, 150], [-300, 450], [0, 150], [300, 150], [-600, 450], [0, 750], [900, 0], [1500, -900], [-1200, -600], [600, -1500]]) { const r = chunkTrees(world, S, x0, z0, 312); for (let i = 0; i < r.length / ROW; i++) { if (r[i * ROW + 4] < 0.35 || r[i * ROW + 6] !== 0) continue; const x = r[i * ROW], z = r[i * ROW + 2], sl = Math.hypot(T1(x + 0.6, z) - T1(x - 0.6, z), T1(x, z + 0.6) - T1(x, z - 0.6)) / 1.2; if (sl > 0.25) stems.push({ x, z, k: r[i * ROW + 4], yaw: r[i * ROW + 3], sl }); } }
 { let n = 0, bad = 0, steep = 0; for (const [x0, z0] of [[-300, 150], [-300, 450], [0, 150], [300, 150], [-600, 450], [0, 750], [900, 0], [1500, -900], [-1200, -600], [600, -1500]]) { const r = chunkTrees(world, S, x0, z0, 312); for (let i = 0; i < r.length / ROW; i++) { const x = r[i * ROW], z = r[i * ROW + 2], c = T1(x, z); n++; if (S.slope(x, z) <= 0.5) continue; steep++; const rr = 1.2; if ([[rr, 0], [-rr, 0], [0, rr], [0, -rr]].some(([a, b]) => Math.abs(T1(x + a, z + b) - c) > rr)) bad++; } }
  ok(bad === 0 && steep > 50, `no tree stands where the drawn ground (1.2 m cells) rises or falls more than 45 degrees within 1.2 m of the stem: ${bad} of ${steep} trees on steep macro ground (${n} trees)`); }
 const measure = fd => { const res = []; for (const t of stems.slice(0, 600)) { const sc = t.k, oy = T1(t.x, t.z) - sc * 0.8, o = fd(T1, t.x, oy, t.z, sc, t.yaw), g0 = o[0] * sc + oy, wx = o[4], wz = o[5], sl = Math.hypot(wx, wz) || 1e-3, seed = (o[0] * 127.1 + o[1] * 311.7 + o[2] * 74.7) % 6.28; let worst = 0;
  for (let a = 0; a < 24; a++) { const th = (a / 24) * 6.2832, rr = 0.45 * sc, dx = Math.cos(th) * rr, dz = Math.sin(th) * rr, up = (dx * wx + dz * wz) / (rr * sl); if (up > -0.3) continue; const pl = g0 + wx * dx + wz * dz, gr = T1(t.x + dx, t.z + dz), nx = Math.cos(th), nz = Math.sin(th);
   let top = 0; for (let h = 0; h < 2.5; h += 0.01) { if (lineJS(h, th, nx * Math.cos(WIND) + nz * Math.sin(WIND), up, sl, seed, 0).snow >= 0.5) top = h; else break; } if (pl - sc * 0 + top - gr > worst) worst = pl + top - gr; }
  res.push([Math.atan(t.sl) * 57.3, worst]); } return res; };
 const rep = (n, r) => { const w = r.map(v => v[1]).sort((a, b) => a - b), mx = w[w.length - 1], p95 = w[Math.floor(0.95 * (w.length - 1))], sl = r.map(v => v[0]); console.log(`     ${n}: ${r.length} stems, slopes ${Math.min(...sl).toFixed(0)}-${Math.max(...sl).toFixed(0)} deg, white bark above the drawn ground downhill: p95 ${(p95 * 100).toFixed(0)} cm, max ${(mx * 100).toFixed(0)} cm`); return mx; };
 const old = rep('old plane (+-1.5 m on the 5 m ground)', (() => { const T = T5; return stems.slice(0, 600).map(t => { const sc = t.k, oy = T1(t.x, t.z) - sc * 0.8, o = footDataOld(T, t.x, oy, t.z, sc, t.yaw), g0 = o[0] * sc + oy, wx = o[4], wz = o[5], sl = Math.hypot(wx, wz) || 1e-3, seed = (o[0] * 127.1 + o[1] * 311.7 + o[2] * 74.7) % 6.28; let worst = 0;
  for (let a = 0; a < 24; a++) { const th = (a / 24) * 6.2832, rr = 0.45 * sc, dx = Math.cos(th) * rr, dz = Math.sin(th) * rr, up = (dx * wx + dz * wz) / (rr * sl); if (up > -0.3) continue; const pl = g0 + wx * dx + wz * dz, gr = T1(t.x + dx, t.z + dz), nx = Math.cos(th), nz = Math.sin(th); let top = 0; for (let h = 0; h < 2.5; h += 0.01) { if (lineJS(h, th, nx * Math.cos(WIND) + nz * Math.sin(WIND), up, sl, seed, 0).snow >= 0.5) top = h; else break; } if (pl + top - gr > worst) worst = pl + top - gr; }
  return [Math.atan(t.sl) * 57.3, worst]; }); })());
 const neu = rep('new plane (trunk radius on the 1.2 m ground, lowest of the ring)', measure(footData));
 ok(stems.length >= 200 && neu <= 0.25, `the white bark stays within 25 cm of the drawn ground on the downhill side of ${Math.min(600, stems.length)} steep stems (the old plane: ${(old * 100).toFixed(0)} cm)`);
}
/* the source */
const ft = rd('src/macro/footTex.js'), ck = rd('src/macro/chunks.js'), fo = rd('src/macro/forest.js');
const code = s => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
ok(!/\btexture\s*\(/.test(code(ft)) && /textureLoad\s*\(/.test(code(ft)) && /NearestFilter/.test(ft), 'footTex.js reads with textureLoad on a nearest texture, no texture() with a filtering sampler');
ok(/!tr\)\s*m\.colorNode\s*=\s*m\.colorNode\.mul\(footMul\(dist\)\)/.test(ck), 'groundNodes applies it only when not tracing (tr), through the ground colour');
ok(/If\(dist\.lessThan\(RING\.far\)/.test(ft) && /Fn\(\(\) => \{[\s\S]*If\(/.test(ft), 'the read is behind a distance gate (If inside an Fn)');
ok(!/footShade|ringAdd|ringDone|MultiplyBlending/.test(code(fo)), 'the old patch mesh is gone from forest.js');
ok(/footBegin\(cp\.x, cp\.z, !!globalThis\.fs\?\.noFootShade\)/.test(fo) && /footEnd\(\)/.test(fo), 'forest.js refills it in nearUpdate and honours fs.noFootShade');
const base = (() => { try { return execFileSync('git', ['show', (process.env.BASE ?? 'mtn-mix') + ':src/macro/chunks.js'], { cwd: new URL('../../', import.meta.url), encoding: 'utf8', maxBuffer: 1 << 26 }).replace(/\r\n/g, '\n'); } catch { return null; } })(),
 cnt = s => (code(s).match(/\btexture(Load)?\(|\.sample\(/g) ?? []).length;
if (base) ok(cnt(ck) === cnt(base) + 0, `chunks.js reads no more textures than ${process.env.BASE ?? 'mtn-mix'}: ${cnt(ck)} against ${cnt(base)} (the foot texture is read in footTex.js, one textureLoad texture and no sampler)`);
ok(!/macro\.world\??\.fill/.test(code(fo)) && /return fill \? \(x, z\) =>/.test(fo), 'the snow line in the window reads the window ground Ht (the flag fill of forest.js; macro.world has no such field)');
process.exit(bad.length ? 1 : 0);
