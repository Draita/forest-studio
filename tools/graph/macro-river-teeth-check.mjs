/* the bank ribbon of the e1 window (main course) as a row of lumps, not teeth: for every column of the ribbon (bed, toe, wall rows, cornice tip, roll, crest) the bend of its
   plan offset and of its height between neighbouring stations (second difference over 1 m, as an angle). Teeth show as angles over 25 degrees.
   node tools/graph/macro-river-teeth-check.mjs [--json] */
import { e1 } from './_e1build.mjs';
const r = e1(), m = r.group.children[0], P = m.geometry.attributes.position.array, n = m.geometry.attributes.position.count, M = 31, L = n / M | 0;
const names = ['far', 'far', 'far', 'far', 'far', 'far', 'far', 'crest', 'roll', 'tip', 'wall3', 'wall2', 'wall1', 'toe', 'bed0', 'centre'];
const q = (a, p) => { const s = [...a].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor(s.length * p))]; };
const res = [], deg = x => Math.atan(Math.abs(x)) * 180 / Math.PI;
for (let j = 0; j < M; j++) {
 const dev = [], hy = [];
 for (let i = 2; i < L - 2; i++) {
  const g = k => [P[(k * M + j) * 3], P[(k * M + j) * 3 + 1], P[(k * M + j) * 3 + 2]], a = g(i - 1), b = g(i), c = g(i + 1), cb = [P[(i * M + 15) * 3], P[(i * M + 15) * 3 + 2]], ca = [P[((i - 1) * M + 15) * 3], P[((i - 1) * M + 15) * 3 + 2]], cc = [P[((i + 1) * M + 15) * 3], P[((i + 1) * M + 15) * 3 + 2]];
  let tx = cc[0] - ca[0], tz = cc[1] - ca[1]; const tl = Math.hypot(tx, tz) || 1; tx /= tl; tz /= tl; const off = (p, c) => (p[0] - c[0]) * -tz + (p[2] - c[1]) * tx;
  dev.push(deg(off(a, ca) - 2 * off(b, cb) + off(c, cc))); hy.push(deg(a[1] - 2 * b[1] + c[1]));
 }
 res.push([j, q(dev, .99), q(hy, .99), Math.max(...dev), Math.max(...hy)]);
}
const row = x => x.map(v => v.toFixed(0).padStart(3)).join(' ');
console.log('column: p99 plan bend, p99 height bend, max plan, max height (degrees, 1 m stations)');
for (const [j, a, b, c, d] of res) if (j < 15 || j > 15) console.log(String(j).padStart(2), row([a, b, c, d]));
const worstPlan = Math.max(...res.filter(x => x[0] >= 7 && x[0] <= 23).map(x => x[1])), worstH = Math.max(...res.filter(x => x[0] >= 7 && x[0] <= 23).map(x => x[2]));
console.log(`worst p99 over the wall and lip columns: plan ${worstPlan.toFixed(0)} degrees, height ${worstH.toFixed(0)} degrees`);
if (process.argv.includes('--strict')) { if (worstPlan > 25 || worstH > 25) { console.log('FAIL teeth over 25 degrees'); process.exit(1); } console.log('ALL OK'); }
