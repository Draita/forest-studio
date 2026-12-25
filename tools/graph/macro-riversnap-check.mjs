/* The window's river lies on the drawn line of its OWN river (rivers.js snapToLines). Usage: node tools/graph/macro-riversnap-check.mjs [seeds, default 1,2,7,1234]
   Made-up maps: a wide river with a narrow one 6 m beside it, and a tributary that joins a river halfway: no point may lie on the neighbour, nor on the reach above the junction.
   Real maps, a grid of window positions plus the moved windows of macro-window-edge-check: every point that some drawn line of the course passes within 8 m lies on such a line, the point order never turns back, and the two
   ends keep their border. A river of the map counts as the window's own when its raw points are neighbours on the course, worked out here from the raw rivers alone. */
import { macroGrid } from '../../src/macro/height.js';
import { pickWindow } from '../../src/macro/sample.js';
import { riverLines, makeHAt } from '../../src/macro/riverLine.js';
import { windowRiver, windowRivers, WIN, EXT } from '../../src/macro/rivers.js';
const bad = [], ok = (c, m) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if (!c) bad.push(m); };
const segD = (p, a, b, wx, wz) => { const ax = a[0] - wx, az = a[1] - wz, dx = b[0] - a[0], dz = b[1] - a[1], t = Math.max(0, Math.min(1, ((p[0] - ax) * dx + (p[1] - az) * dz) / (dx * dx + dz * dz || 1))); return Math.hypot(p[0] - ax - dx * t, p[1] - az - dz * t); };
const lineD = (p, l, wx = 0, wz = 0) => { let b = 1e9; for (let i = 0; i + 1 < l.length; i++) b = Math.min(b, segD(p, l[i], l[i + 1], wx, wz)); return b; };

/* made-up maps on a steep plane (no meanders) */
const n = 101, cell = 20, half = 1000, h = Float32Array.from({ length: n * n }, (_, c) => -0.3 * (c % n) * cell), mk = rivers => ({ h, n, cell, half, rivers, rl: riverLines(rivers, makeHAt(h, n, cell, half)) });
const row = (x0, x1, z, w) => { const o = []; for (let x = x0; x <= x1; x += 20) o.push([x, typeof z === 'function' ? z(x) : z, w]); return o; };
{
 const g = mk([row(-800, 800, x => 40 * Math.sin(x / 130), 20), row(-800, 800, x => 40 * Math.sin(x / 130) + 6, 4)]), r = windowRiver(g, 0, 0);
 const off = Math.max(...r.path.map(p => lineD(p, g.rl[0])));
 ok(off < 0.11, `two rivers 6 m apart: every point on the wide one, at most ${off.toFixed(2)} m off`);
}
for (const k of [2, 5]) {
 /* the wide tributary comes in from the left at a small angle (1 in k), the river it joins is narrow above the junction at x = 100 and wide below it */
 const main = [...row(-800, 80, 0, 4), ...row(100, 800, 0, 24)], trib = [...row(-700, 80, x => (x - 100) / k, 20), [100, 0, 20]], g = mk([main, trib]), r = windowRiver(g, 0, 0);
 const J = 100, up = r.path.filter(p => p[0] < J - 45), wrong = up.filter(p => lineD(p, g.rl[1]) > 0.11).length, dn = r.path.filter(p => p[0] > J + 45), wd = dn.filter(p => lineD(p, g.rl[0]) > 0.11).length;
 let back = 0; for (let i = 1; i < r.path.length; i++) if (r.path[i][0] < r.path[i - 1][0] - 0.11) back++;
 ok(up.length > 20 && dn.length > 20 && !wrong && !wd && !back, `a tributary joins at 1 in ${k}: ${wrong} of ${up.length} points above the junction off the tributary, ${wd} of ${dn.length} below off the river, ${back} steps back`);
}

/* real maps */
for (const seed of (process.argv[2] ?? '1,2,7,1234').split(',').map(Number)) {
 const g = macroGrid({ seed, size: 10000, mtnH: 1500, mtnScale: 1, erosion: 0.6 }), pw = pickWindow(g), W = [[0, 0], [1500, -900], [-2300, 1700], [640, 2900]].map(d => [pw.wx + d[0], pw.wz + d[1]]);
 for (let z = -4000; z <= 4000; z += 800) for (let x = -4000; x <= 4000; x += 800) W.push([x, z]);
 const raws = g.rivers.filter(l => l.length > 2), K = p => p[0] + ',' + p[1], next = new Map(); for (const l of g.rivers) for (let i = 0; i + 1 < l.length; i++) next.set(K(l[i]), K(l[i + 1]));
 let nW = 0, nP = 0, other = 0, turn = 0, ends = 0, far = 0, joint = 0, worst = '';
 for (const [wx, wz] of W) {
  const r = windowRiver(g, wx, wz); if (!r) continue; nW++;
  /* the course downstream of the window river's first point, plus the drawn lines it uses: the raw steps nearest to its points */
  const cells = new Set(); { let b = null, bd = 1e9; for (const l of raws) l.forEach((p, i) => { if (i + 1 < l.length) { const d = Math.hypot(p[0] - wx - r.path[0][0], p[1] - wz - r.path[0][1]); if (d < bd) { bd = d; b = K(p); } } }); for (let c = b; c && !cells.has(c); c = next.get(c)) cells.add(c); }
  const own = [], rest = []; raws.forEach((l, q) => { for (let i = 0; i + 1 < g.rl[q].length; i++) { const a = g.rl[q][i], k = Math.min(l.length - 2, Math.floor(a[4])); (cells.has(K(l[k])) && cells.has(K(l[k + 1])) ? own : rest).push([a, g.rl[q][i + 1]]); } });
  const near = (S, p) => { let b = 1e9; for (const [a, c] of S) if (Math.abs(a[0] - wx - p[0]) < 60 && Math.abs(a[1] - wz - p[1]) < 60) b = Math.min(b, segD(p, a, c, wx, wz)); return b; };
  r.path.forEach((p, i) => {
   if (i < 8 && r.src) return; /* round its source the first raw point can be the next river's */
   nP++; const o = near(own, p), t = near(rest, p);
   if (t < 0.11 && o > 0.11 && i > 7) { other++; worst = `window ${wx} ${wz} point ${i} at ${p}: own ${o.toFixed(2)}, other ${t.toFixed(2)}`; }
   if (o > 0.11 && o < 7.5 && i > 7) far++;
   if (t < 8) joint++;
   if (i && i + 1 < r.path.length) { const a = r.path[i - 1], c = r.path[i + 1], u = [p[0] - a[0], p[1] - a[1]], v = [c[0] - p[0], c[1] - p[1]], lu = Math.hypot(...u), lv = Math.hypot(...v); if (lu > 0.5 && lv > 0.5 && (u[0] * v[0] + u[1] * v[1]) / lu / lv < -0.2) { turn++; worst = `window ${wx} ${wz} turns back at ${p}`; } }
  });
  const e = p => Math.max(Math.abs(p[0]), Math.abs(p[1])), end = (p, src) => src || Math.abs(e(p) - WIN) < 0.2 || Math.abs(e(p) - WIN - EXT) < 0.2; if (!end(r.path[0], r.src || raws.some(l => Math.hypot(l[0][0] - wx - r.path[0][0], l[0][1] - wz - r.path[0][1]) < 0.2))) { ends++; worst = `window ${wx} ${wz} starts at ${r.path[0]}`; }
  windowRivers(g, wx, wz);
 }
 ok(nW > 10 && !other && !turn && !ends && far <= nP * 0.002, `seed ${seed}: ${nW} windows, ${nP} points (${joint} with another river within 8 m): ${other} on another river, ${far} off their own line though it is within 7.5 m, ${turn} turns back, ${ends} starts off the border ${worst}`);
}
console.log(bad.length ? `FAILED: ${bad.length}` : 'macro river snap ok');
process.exit(bad.length ? 1 : 0);
