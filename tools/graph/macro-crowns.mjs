/* node tools/graph/macro-crowns.mjs [--check] : the crowns of the macro forest's tree shapes, measured on the trees the species groups really grow (gen/treeForms.json forms, 3 seeds each), written to
   src/macro/presets/crowns.json; the far canopy (src/macro/canopy.js) and the forest checks read them. Run it after a change of the forms or of the species groups; --check fails when the file is more than 6 % off. */
import fs from 'fs';
import path from 'path';
import { pathToFileURL } from 'url';
import { loadNodes, rootDir } from './loadNodes.mjs';
await loadNodes();
const imp = p => import(pathToFileURL(path.join(rootDir, p)).href), { growGroup } = await imp('src/graph/lib/treeGroups.js'), { SP, SPECIES } = await imp('src/gen/forest.js');
const F = JSON.parse(fs.readFileSync(path.join(rootDir, 'src/gen/treeForms.json'), 'utf8')), file = path.join(rootDir, 'src/macro/presets/crowns.json'), SEEDS = [1, 18, 35], BANDS = 12, W = 420;
const stand = v => ({ ...F.stand.gp, silhouette: { ...F.stand.gp.silhouette, ...F.stand.byVariant[v].silhouette } });
const L = [...[0, 1, 2].map(v => [v, SP.spruce.preset, stand(v), SP.spruce.real, 0]), ...SPECIES.slice(1).map((k, i) => [(i + 1) * 3, SP[k].preset, {}, SP[k].real, 0]), [F.open.shape, SP.spruce.preset, F.open.gp, SP.spruce.real, 0], [F.young.shape, SP.spruce.preset, F.young.gp, F.young.height, F.young.height]];
const fill = (M, u, v) => { /* one triangle, u v in cells */
 const d = (u[1] - u[0]) * (v[2] - v[0]) - (u[2] - u[0]) * (v[1] - v[0]); if (Math.abs(d) < 1e-9) return;
 for (let j = Math.max(0, Math.floor(Math.min(...v))); j <= Math.min(W - 1, Math.max(...v)); j++) for (let i = Math.max(0, Math.floor(Math.min(...u))); i <= Math.min(W - 1, Math.max(...u)); i++) { const x = i + 0.5 - u[0], y = j + 0.5 - v[0], a = (x * (v[2] - v[0]) - (u[2] - u[0]) * y) / d, b = ((u[1] - u[0]) * y - x * (v[1] - v[0])) / d; if (a >= 0 && b >= 0 && a + b <= 1) M[j * W + i] = 1; }
};
const shapes = {};
for (const [shape, preset, gp, H, hh] of L) {
 let r = 0, side = 0; const w = new Array(BANDS).fill(0);
 for (const seed of SEEDS) {
  const g = growGroup({ preset, twigs: 1, branches: 1, gp, seed }, seed, hh), P = g.position, I = g.index, c = (1.25 * H) / W, A = new Uint8Array(W * W), B = new Uint8Array(W * W);
  for (let t = 0; t < I.length; t += 3) { const q = [I[t] * 3, I[t + 1] * 3, I[t + 2] * 3], x = q.map(k => P[k] / c + W / 2); fill(A, x, q.map(k => P[k + 2] / c + W / 2)); fill(B, x, q.map(k => P[k + 1] / c)); }
  r += Math.sqrt((A.reduce((a, b) => a + b, 0) * c * c) / Math.PI) / H / SEEDS.length;
  for (let j = 0; j < W; j++) { const b = Math.floor((((j + 0.5) * c) / H) * 10); let n = 0; for (let i = 0; i < W; i++) n += B[j * W + i]; side += (n * c * c) / H / H / SEEDS.length; if (b < BANDS) w[b] += (n * c * c) / (0.1 * H) / 2 / H / SEEDS.length; }
 }
 shapes[shape] = { r: +r.toFixed(3), side: +side.toFixed(3), w: w.map(v => +v.toFixed(3)) };
}
if (process.argv.includes('--check')) {
 const o = JSON.parse(fs.readFileSync(file, 'utf8')).shapes, off = Object.entries(shapes).map(([k, v]) => [k, Math.max(Math.abs(v.r / (o[k]?.r ?? 0) - 1), Math.abs(v.side / (o[k]?.side ?? 0) - 1))]).filter(([, d]) => !(d < 0.06));
 console.log(off.length ? `FAIL crowns.json is out of date (shape: share off ${off.map(([k, d]) => k + ': ' + d.toFixed(2)).join(', ')}): run node tools/graph/macro-crowns.mjs` : `ok   crowns.json fits the ${Object.keys(shapes).length} grown tree shapes`);
 process.exit(off.length ? 1 : 0);
}
const about = 'Written by tools/graph/macro-crowns.mjs from the grown trees, do not edit. Per macro tree shape (trees.js: species x 3 + variant, broadleaf species once at their first shape, 17 open grown, 18 young spruce), all in shares of the shape\'s height at scale 1: r = radius of the disc its crown covers from above, side = the area of its side view (over height squared), w = half its width per tenth of the height from the ground up.';
fs.writeFileSync(file, `{\n "about": ${JSON.stringify(about)},\n "shapes": {\n${Object.entries(shapes).map(([k, v]) => `  "${k}": ${JSON.stringify(v)}`).join(',\n')}\n }\n}\n`);
console.log(fs.readFileSync(file, 'utf8'));
