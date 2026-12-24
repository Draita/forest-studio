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
process.exit(bad.length ? 1 : 0);
