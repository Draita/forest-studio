/*
 * Triangle counts and bounding box of a tree graph over several seeds (mean), used by the L3 check and by hand when tuning the groups.
 *   node tools/graph/treeStats.mjs pine 16 8
 */
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { loadNodes, rootDir } from './loadNodes.mjs';
import { pine, oak } from './treeGroups.mjs';

const imp = p => import(pathToFileURL(join(rootDir, p)).href);
const { Evaluator } = await imp('src/graph/core/eval.js');
const reg = await loadNodes();

export function measure(graph, seeds) {
 const rows = [];
 for (const seed of seeds) {
  const t0 = performance.now();
  const r = new Evaluator(graph, { reg }).evaluate({ seed });
  const ms = performance.now() - t0;
  if (r.errors && Object.keys(r.errors).length) throw new Error('graph errors ' + JSON.stringify(r.errors));
  const geo = r.out.get('out').geometry;
  const part = geo.attrs.part;
  const tri = [0, 0, 0];
  for (let k = 0; k < geo.index.length; k += 3) tri[part[geo.index[k]]]++;
  const lo = [1e9, 1e9, 1e9];
  const hi = [-1e9, -1e9, -1e9];
  for (let k = 0; k < geo.position.length; k += 3) for (let d = 0; d < 3; d++) {
   lo[d] = Math.min(lo[d], geo.position[k + d]);
   hi[d] = Math.max(hi[d], geo.position[k + d]);
  }
  const cv = [...r.out.values()].map(o => o.curves).filter(Boolean).pop();
  const lvc = [0, 0, 0, 0, 0];
  const lvl = [0, 0, 0, 0, 0];
  for (let c = 0; cv && c < cv.count; c++) {
   const lv = cv.attrs.level[c];
   let L = 0;
   for (let k = cv.offsets[c] + 1; k < cv.offsets[c + 1]; k++) L += Math.hypot(cv.P[3 * k] - cv.P[3 * k - 3], cv.P[3 * k + 1] - cv.P[3 * k - 2], cv.P[3 * k + 2] - cv.P[3 * k - 1]);
   lvc[lv]++;
   lvl[lv] += L;
  }
  rows.push({ lvc: lvc.join('/'), lvl: lvl.map((x, i) => (lvc[i] ? (x / lvc[i]).toFixed(2) : 0)).join('/'), seed, bark: tri[0], needles: tri[1], leaves: tri[2], width: Math.max(hi[0] - lo[0], hi[2] - lo[2]), height: hi[1] - lo[1], top: hi[1], ms });
 }
 const mean = k => rows.reduce((a, r) => a + r[k], 0) / rows.length;
 return { rows, mean: Object.fromEntries(['bark', 'needles', 'leaves', 'width', 'height', 'top', 'ms'].map(k => [k, mean(k)])) };
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
 const [kind, h, n, ov] = process.argv.slice(2);
 const g = (kind === 'oak' ? oak : pine)({ height: +h, ...JSON.parse(ov || '{}') });
 const res = measure(g, Array.from({ length: +(n || 8) }, (_, i) => i + 1));
 for (const r of res.rows) console.log(JSON.stringify(r));
 console.log('MEAN ' + JSON.stringify(res.mean));
}
