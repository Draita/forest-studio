/*
 * Fit the Pine / Oak group presets (Small, Medium, Large) to the legacy trees: crown width by the limb length, triangle count by foliage/branch density.
 *   node tools/graph/fitTrees.mjs        prints the presets and writes tools/graph/treePresets.json
 * Legacy numbers: tools/graph/legacyTrees.json (means over 8 seeds of src/gen/trees.js treeGeo, measured in the browser with tools/graph/legacyTrees.html).
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { rootDir } from './loadNodes.mjs';
import { pine, oak } from './treeGroups.mjs';
import { measure } from './treeStats.mjs';

const legacy = JSON.parse(readFileSync(join(rootDir, 'tools/graph/legacyTrees.json'), 'utf8'));
const SEEDS = Array.from({ length: 24 }, (_, i) => i + 1);
const out = {};
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const tot = m => m.bark + m.needles + m.leaves;

for (const [kind, build] of [['pine', pine], ['oak', oak]]) {
 for (const [size, L] of Object.entries(legacy[kind])) {
  let wk = kind === 'pine' ? 0.19 : 0.5;
  let dk = kind === 'pine' ? 32 : 0.3;
  let P;
  let m;
  for (let it = 0; it < 7; it++) {
   P = kind === 'pine' ? { height: L.H, whorls: { lengthRel: wk }, needles: { density: dk } } : { height: L.H, limbs: { lengthRel: wk }, boughs: { spacing: dk }, twigs: { spacing: dk } };
   m = measure(build(P), SEEDS).mean;
   wk = clamp(wk * (L.width / m.width) ** 0.9, 0.05, kind === 'pine' ? 0.5 : 1.5);
   dk = kind === 'pine' ? clamp(dk * (L.tris / tot(m)) ** 1.1, 1, 80) : clamp(dk * (tot(m) / L.tris) ** 0.55, 0.12, 1.5);
  }
  P = kind === 'pine' ? { height: L.H, whorls: { lengthRel: +wk.toFixed(3) }, needles: { density: +dk.toFixed(1) } } : { height: L.H, limbs: { lengthRel: +wk.toFixed(3) }, boughs: { spacing: +dk.toFixed(3) }, twigs: { spacing: +dk.toFixed(3) } };
  m = measure(build(P), SEEDS).mean;
  out[`${kind}-${size.toLowerCase()}`] = { params: P, got: { tris: Math.round(tot(m)), width: +m.width.toFixed(2), top: +m.top.toFixed(2), ms: +m.ms.toFixed(0) }, want: { tris: L.tris, width: L.width, top: L.top } };
  console.log(kind, size, JSON.stringify(out[`${kind}-${size.toLowerCase()}`]));
 }
}
writeFileSync(join(rootDir, 'tools/graph/treePresets.json'), JSON.stringify(out, null, 1) + '\n');
