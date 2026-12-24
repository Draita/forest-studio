/* The contact shade under the near trees (forest.js ringAdd / footShade / ringDone), run from the real source on an empty start: the first tree must not write into arrays that are not there yet.
   Usage: node tools/graph/macro-treefoot-check.mjs */
import { readFileSync } from 'node:fs';
const src = readFileSync(new URL('../../src/macro/forest.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const cut = n => { const a = src.indexOf(`function ${n}(`), b = src.indexOf('\n}', a); if (a < 0 || b < 0) throw new Error(n + ' not found'); return src.slice(a, b + 2); };
const RG = 5, RV = RG * RG, RT = 2 * (RG - 1) * (RG - 1), RMAX = 8, RING = { R: 1.5 }, RNG = { n: 0, mesh: null, pos: null, uv: null, rg: null }, ST = { tracing: false };
const footShade = () => {
 RNG.pos = new Float32Array(RMAX * RV * 3); RNG.uv = new Float32Array(RMAX * RV * 2); RNG.rg = new Float32Array(RMAX * RV);
 return (RNG.mesh = { visible: false, geometry: { r: 0, setDrawRange(a, n) { this.r = n; }, attributes: { position: {}, uv: {}, sd: {} } } });
};
const { ringAdd, ringDone } = new Function('RG', 'RV', 'RT', 'RMAX', 'RING', 'RNG', 'ST', 'footShade', `${cut('ringAdd')}\n${cut('ringDone')}\nreturn { ringAdd, ringDone };`)(RG, RV, RT, RMAX, RING, RNG, ST, footShade);
const bad = [], ok = (c, m) => (console.log((c ? 'ok   ' : 'FAIL ') + m), c || bad.push(m));
const G = (x, z) => 3 + 0.1 * x;
try { ringAdd(G, 10, 20, 1, 0.5); ok(true, 'the first tree on an empty start'); } catch (e) { ok(false, 'the first tree on an empty start: ' + e.message); }
ringDone();
ok(RNG.mesh?.visible && RNG.mesh.geometry.r === RT * 3, 'one tree draws one patch');
ok(Math.abs(RNG.pos[1] - (G(8.5, 18.5) + 0.04)) < 1e-4, 'the patch lies 4 cm over the ground');
for (let i = 0; i < 20; i++) ringAdd(G, i, i, 1, 0);
ok(RNG.n === RMAX, 'no more patches than the buffer holds');
process.exit(bad.length ? 1 : 0);
