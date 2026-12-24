/*
 * wfc-check - headless: the WFC solver (src/graph/lib/wfc.js) and its modern roof / facade presets (styles/modernWfc.json) over ~300 modern buildings.
 * Checks: solver determinism, fail rate (tries exhausted -> fallback fill) under 2 %, at most one penthouse per roof and its door side free, ducts and stacked balconies occur, same town twice gives the same modules.
 *   node tools/graph/wfc-check.mjs
 */
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { register } from 'node:module';
import { loadNodes, rootDir } from './loadNodes.mjs';

const stub = 'export class Float32BufferAttribute { constructor(a, n) { this.array = Float32Array.from(a); this.itemSize = n; this.count = a.length / n; } }\nexport class BufferGeometry { constructor() { this.attributes = {}; } setAttribute(k, a) { this.attributes[k] = a; return this; } setIndex(i) { this.index = i; return this; } computeBoundingSphere() {} }';
const hook = `export async function resolve(s, c, n) { return s === 'three/webgpu' || s === 'three' ? { url: 'data:text/javascript,' + encodeURIComponent(${JSON.stringify(stub)}), shortCircuit: true } : n(s, c); }`;
register('data:text/javascript,' + encodeURIComponent(hook));
const imp = p => import(pathToFileURL(join(rootDir, p)).href);
await loadNodes();
const { runTown } = await imp('src/graph/sinks/townRun.js');
const { TiledField } = await imp('src/graph/core/tiles.js');
const { setExternal } = await imp('src/graph/lib/externals.js');
const { specFromLot } = await imp('src/graph/lib/buildingPipeline.js');
const { buildingMesh } = await imp('src/gen/buildings.js');

const height = (x, z) => 3 * Math.sin(x / 70) * Math.cos(z / 90);
const field = fn => {
 const f = new TiledField({ nx: 400, nz: 400, x0: -800, z0: -800, cell: 4, tile: 32 });
 f.fill(fn);
 f.takeDirty();
 return f;
};
setExternal('height', field(height));
setExternal('river', field(() => 0));
const ground = { sample: height };
const P = (era, seed, radius) => ({ seed, era, radius, cells: 125, wall: false, gates: 4, lanes: 0.4, streetW: 6, coreR: radius * 0.4 });
const run = p => runTown(p, { H: height, wet: () => false, at: [0, 0] });
const { solve } = await imp('src/graph/lib/wfc.js');
const { wfcStats } = await imp('src/graph/nodes/building/styles/modernModules.js');
let bad = 0;
const ok = (c, m) => {
 if (!c) {
  bad++;
  console.error('FAIL ' + m);
 } else console.log('ok   ' + m);
};
/* solver: duct tiles must connect, same seed same grid */
const T = [
 { id: 'e', w: 4, sock: ['_', '_', '_', '_'] },
 { id: 'h', w: 1, sock: ['d', 'd', '_', '_'] },
 { id: 'p', w: 1, sock: ['d', '_', '_', '_'] },
 { id: 'q', w: 1, sock: ['_', 'd', '_', '_'] }
];
const mk = s => { let a = s; return () => { a = (a * 1664525 + 1013904223) >>> 0; return a / 4294967296; }; };
const s1 = solve({ w: 9, h: 3, tiles: T, rng: mk(5), edge: '_', fallback: 'e' });
const s2 = solve({ w: 9, h: 3, tiles: T, rng: mk(5), edge: '_', fallback: 'e' });
ok(JSON.stringify(s1.cells) === JSON.stringify(s2.cells), 'solver deterministic');
let linked = s1.ok;
for (let y = 0; y < 3; y++) for (let x = 0; x < 9; x++) {
 const t = s1.cells[y * 9 + x];
 const right = x < 8 ? s1.cells[y * 9 + x + 1] : null;
 const left = x > 0 ? s1.cells[y * 9 + x - 1] : null;
 if ((t === 'h' || t === 'p') && !(right === 'h' || right === 'q')) linked = false;
 if ((t === 'h' || t === 'q') && !(left === 'h' || left === 'p')) linked = false;
}
ok(linked, 'solver: every duct end meets a duct or port');
const impossible = solve({ w: 3, h: 1, tiles: [{ id: 'a', w: 1, sock: ['x', 'y', '_', '_'] }], rng: mk(1), tries: 3, fallback: 'a' });
ok(!impossible.ok && impossible.cells.every(c => c === 'a'), 'solver: impossible grid takes the fallback fill');

const t = run(P('modern', 4, 250));
let nb = 0;
let pent2 = 0;
let door = 0;
let ducts = 0;
let stack = 0;
const sig = [];
for (const l of t.specs) {
 const s = specFromLot(l, ground);
 if (!s) continue;
 nb++;
 const pents = s.modules.filter(m => m.type === 'rooftop' && m.pent);
 if (pents.length > 1) pent2++;
 for (const p of pents) {
  const ox = -Math.sin(p.rot);
  const oz = Math.cos(p.rot);
  const fx = p.pos[0] + ox * (p.d / 2 + 1.2);
  const fz = p.pos[1] + oz * (p.d / 2 + 1.2);
  if (s.modules.some(m => m.type === 'rooftop' && m !== p && Math.hypot(m.pos[0] - fx, m.pos[1] - fz) < Math.max(m.w, m.d) / 2 + 0.3)) door++;
 }
 ducts += s.modules.filter(m => m.var === 'duct').length;
 const bs = s.modules.filter(m => m.type === 'balcony');
 if (bs.some(a => bs.some(b => b.wall === a.wall && Math.abs(a.u - b.u) < 0.01 && b.y > a.y))) stack++;
 sig.push(s.modules.length + ':' + s.modules.reduce((a, m) => a + (m.u || 0) + (m.pos ? m.pos[0] : 0), 0).toFixed(3));
}
const rate = (wfcStats.roof.fail + wfcStats.facade.fail) / (wfcStats.roof.n + wfcStats.facade.n);
console.log(`${nb} modern buildings, roof solves ${wfcStats.roof.n} (${wfcStats.roof.fail} fallback), facade solves ${wfcStats.facade.n} (${wfcStats.facade.fail} fallback), ducts ${ducts}, balcony stacks ${stack}`);
ok(nb >= 250, 'about 300 buildings');
ok(rate < 0.02, `solver fallback rate ${(rate * 100).toFixed(2)} % (< 2 %)`);
ok(pent2 === 0, 'one penthouse per roof at most');
ok(door === 0, 'nothing in front of a penthouse door');
ok(ducts > 0, 'duct runs placed');
ok(stack > 0, 'balconies stack in columns');
const sig2 = [];
for (const l of run(P('modern', 4, 250)).specs) {
 const s = specFromLot(l, ground);
 if (s) sig2.push(s.modules.length + ':' + s.modules.reduce((a, m) => a + (m.u || 0) + (m.pos ? m.pos[0] : 0), 0).toFixed(3));
}
ok(JSON.stringify(sig) === JSON.stringify(sig2), 'same town twice: same modules');
console.log(bad ? `wfc-check: ${bad} failed` : 'wfc-check: ok');
process.exit(bad ? 1 : 0);
