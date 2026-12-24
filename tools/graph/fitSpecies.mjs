/*
 * fitSpecies - fits the per-size numbers of every species group to the legacy trees (tools/graph/legacyTrees.json) and writes src/graph/lib/treeFit.json.
 *   node tools/graph/fitSpecies.mjs [species ...]     (no argument: all; existing entries of other species are kept)
 * Knobs: trunk height (top), limb length (width), branch / twig spacing or needle density (triangles). Measured through growGroup (the live path) over seeds 1..24, twigs 1, branches 1, the same seeds as tree-group-check.
 * Spruce and Fir have no legacy tree of their own: they are fitted to the Pine numbers. Trellis has none: its template stays as it is.
 */
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { loadNodes, rootDir } from './loadNodes.mjs';

const imp = p => import(pathToFileURL(join(rootDir, p)).href);
await loadNodes();
const { growGroup, groupOf } = await imp('src/graph/lib/treeGroups.js');
const legacy = JSON.parse(readFileSync(join(rootDir, 'tools/graph/legacyTrees.json'), 'utf8'));
const fitPath = join(rootDir, 'src/graph/lib/treeFit.json');
const FIT = existsSync(fitPath) ? JSON.parse(readFileSync(fitPath, 'utf8')) : {};
const SEEDS = Array.from({ length: 24 }, (_, i) => i + 1);
const CON = new Set(['pine', 'spruce', 'fir']);
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const PRESET = { pine: 'Pine', spruce: 'Spruce', fir: 'Fir', oak: 'Oak', ash: 'Ash', aspen: 'Aspen', birch: 'Birch', alder: 'Alder', beech: 'Beech', hornbeam: 'Hornbeam' };

export function stats(preset, gp) {
 const m = { tris: 0, width: 0, top: 0 };
 const N = SEEDS.length;
 for (const s of SEEDS) {
  const geo = growGroup({ preset, twigs: 1, branches: 1, snow: 0, gp }, s, 0);
  const lo = [1e9, 1e9, 1e9];
  const hi = [-1e9, -1e9, -1e9];
  for (let k = 0; k < geo.position.length; k += 3)
   for (let d = 0; d < 3; d++) {
    lo[d] = Math.min(lo[d], geo.position[k + d]);
    hi[d] = Math.max(hi[d], geo.position[k + d]);
   }
  m.tris += geo.index.length / 3 / N;
  m.width += Math.max(hi[0] - lo[0], hi[2] - lo[2]) / N;
  m.top += hi[1] / N;
 }
 return m;
}

const only = process.argv.slice(2);
for (const sp of Object.keys(PRESET).concat(['bush'])) {
 if (only.length && !only.includes(sp)) continue;
 const con = CON.has(sp);
 const src = legacy[con ? 'pine' : sp];
 for (const [size, L] of Object.entries(src)) {
  const preset = sp === 'bush' ? `Bush ${size}` : `${PRESET[sp]} ${size}`;
  /* start from the template: its limb length, spacing / density, height at the Medium REAL height */
  const base = JSON.parse(readFileSync(join(rootDir, `src/graph/groups/${sp}.json`), 'utf8')).nodes;
  const by = id => base.find(n => n.id === id).params;
  const lvl = con ? 'whorls' : 'limbs';
  let H = L.H * (by('trunk').height / (sp === 'bush' ? 2.2 : { pine: 16, spruce: 16, fir: 16, oak: 12, ash: 14, aspen: 12, birch: 14, alder: 12, beech: 16, hornbeam: 11 }[sp]));
  let wk = by(lvl).lengthRel;
  let dk = con ? by('needles').density : by('boughs').spacing;
  /* hanging sprays (tree.needles hang) grow with the size of the preset, as in growConifer (F) */
  const F = Math.max(1, L.H / 16) ** 0.7;
  const spray = con && by('needles').hang > 0 ? { length: +(by('needles').length * F).toFixed(3), width: +(by('needles').width * F).toFixed(3) } : {};
  /* whorls stand closer on small trees (growConifer: (H / 16) ^ .3) */
  const ring = spray.length ? { spacing: +(by('whorls').spacing * (L.H / 16) ** 0.3).toFixed(3) } : {};
  const mk = () => ({ trunk: { height: H }, [lvl]: { lengthRel: wk, ...ring }, ...(con ? { needles: { density: dk, ...spray } } : { boughs: { spacing: dk }, twigs: { spacing: dk } }) });
  let m;
  /* damped steps, and the best round wins (the broadleaf knobs interact and can ring) */
  let best = { e: 9, H, wk, dk };
  for (let it = 0; it < (+process.env.FIT_IT || 8); it++) {
   m = stats(preset, mk());
   const e = Math.abs(m.tris / L.tris - 1) * 0.3 + Math.abs(m.width / L.width - 1) + Math.abs(m.top / L.top - 1);
   if (e < best.e) best = { e, H, wk, dk };
   H = clamp(H * (L.top / m.top) ** 0.8, 0.5, 80);
   wk = clamp(wk * (L.width / m.width) ** 0.7, 0.05, con ? 0.6 : 2);
   dk = con ? clamp(dk * (L.tris / m.tris) ** 1, 1, 200) : clamp(dk * (m.tris / L.tris) ** 0.5, 0.1, 3);
  }
  ({ H, wk, dk } = best);
  const P = { height: +H.toFixed(2), [lvl]: { lengthRel: +wk.toFixed(3), ...ring }, ...(con ? { needles: { density: +dk.toFixed(1), ...spray } } : { boughs: { spacing: +dk.toFixed(3) }, twigs: { spacing: +dk.toFixed(3) } }) };
  const gp = { trunk: { height: P.height }, [lvl]: P[lvl], ...(con ? { needles: P.needles } : { boughs: P.boughs, twigs: P.twigs }) };
  m = stats(preset, gp);
  FIT[`${sp}-${size.toLowerCase()}`] = P;
  const dev = k => ((m[k] / L[k] - 1) * 100).toFixed(1);
  console.log(`${sp}-${size}`.padEnd(14), `tris ${dev('tris')}%  width ${dev('width')}%  top ${dev('top')}%`, JSON.stringify(P));
  /* read-modify-write: several species may be fitted in parallel processes */
  const cur = JSON.parse(readFileSync(fitPath, 'utf8'));
  /* the shoot-spray size (leaves) is not fitted here: keep it */
  const key = `${sp}-${size.toLowerCase()}`;
  cur[key] = cur[key]?.leaves ? { ...P, leaves: cur[key].leaves } : P;
  writeFileSync(fitPath, JSON.stringify(cur, null, 1) + '\n');
 }
}
void groupOf;
