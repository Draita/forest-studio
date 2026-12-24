/* node tools/graph/macro-tracer-pad-check.mjs : texel coverage of the Render steep atlases (src/macro/tracerSteep.js, baked by tracer.js). Every patch triangle is rasterised into its rect the way the bake does
   (texel centres inside the triangle, the nearest face winning, then the faces shifted 1.5 texels to four corners for the pad); then points over every triangle are read with the bilinear filter the tracer uses
   and the texels they touch must all be covered (an uncovered texel holds the clear colour, which shows as a white line along a crease). Prints the share of uncovered reads and which kind of triangle they belong to. */
import { macroGrid } from '../../src/macro/height.js';
import { planSteep, growPositions, CUT } from '../../src/macro/tracerSteep.js';
const PAD0 = 2, fails = [], ok = (c, m) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if (!c) fails.push(m); };
const g = macroGrid({ seed: 12345, size: 10000, mtnH: 1500, mtnScale: 1, erosion: .5 }), NF = 2001, W = 240, i0 = Math.round((-1180 + 5000) / 5) - W / 2, j0 = Math.round((2580 + 5000) / 5) - W / 2;
const n = W + 1, P = new Float32Array(n * n * 3), N = new Float32Array(n * n * 3), I = [], hf = g.hf, H = (i, j) => hf[Math.min(NF - 1, Math.max(0, j)) * NF + Math.min(NF - 1, Math.max(0, i))];
for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const ii = i0 + i, jj = j0 + j, k = j * n + i, gx = (H(ii + 1, jj) - H(ii - 1, jj)) / 10, gz = (H(ii, jj + 1) - H(ii, jj - 1)) / 10, l = Math.hypot(gx, 1, gz); P.set([ii * 5 - 5000, H(ii, jj), jj * 5 - 5000], k * 3); N.set([-gx / l, 1 / l, -gz / l], k * 3); if (i < n - 1 && j < n - 1) I.push(k, k + n, k + 1, k + 1, k + n, k + n + 1); }
const Iu = Uint32Array.from(I), nt = Iu.length / 3, cx = -1180, cz = 2580 - 300;
const plan = planSteep(P, N, Iu, nt, { cx, cz, tiers: [[70, 24, 24], [400, 60, 6], [Infinity, 240, 0.6]], PX: 4096 });
const old = process.argv[2] === 'old', SH = [[-1.5, -1.5], [1.5, 1.5], [-1.5, 1.5], [1.5, -1.5]];
let nearV = 0, reads = 0, bad = 0, tris = 0, badTris = 0; const badSamples = [];
for (const [ai, at] of plan.atlases.entries()) {
  const PX = at.PX; if (!at.patches.length) continue;
  const soup = new Float32Array(at.nv * 3); for (let i = 0; i < at.nv; i++) for (let m = 0; m < 3; m++) soup[i * 3 + m] = P[at.src[i] * 3 + m];
  const gp = growPositions(at, soup); /* grown triangles in pixel coordinates of their patch */
  const grownPx = (p, q) => [0, 1, 2].map(k => { const o = (q + k) * 3, dd = [gp[o] - p.origin[0], gp[o + 1] - p.origin[1], gp[o + 2] - p.origin[2]]; return [(p.rect.x - p.rect.x) + PAD0 + (dd[0] * p.right[0] + dd[1] * p.right[1] + dd[2] * p.right[2] - p.minR) * at.dens, PAD0 + (p.maxU - (dd[0] * p.up[0] + dd[1] * p.up[1] + dd[2] * p.up[2])) * at.dens]; });
  for (const p of at.patches) {
    const r = p.rect, w = r.w, h = r.h, cov = new Uint8Array(w * h), T = [];
    for (let j = 0; j < p.count; j++) { const q = (p.start + j) * 3, v = k => [at.uv[(q + k) * 2] * PX - r.x, at.uv[(q + k) * 2 + 1] * PX - r.y]; T.push([v(0), v(1), v(2), p.tris[j]]); }
    const inside = (t, x, y, e = 0) => { const [a, b, c] = t, d = (b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1]), l0 = ((b[0] - x) * (c[1] - y) - (c[0] - x) * (b[1] - y)) / d, l1 = ((c[0] - x) * (a[1] - y) - (a[0] - x) * (c[1] - y)) / d, l2 = 1 - l0 - l1; return l0 >= -e && l1 >= -e && l2 >= -e; };
    const GT = []; for (let j = 0; j < p.count; j++) GT.push([...grownPx(p, (p.start + j) * 3), 0]);
    for (const t of old ? T : T.concat(GT)) for (const [ox, oy] of old ? [[0, 0], ...SH] : [[0, 0]]) { const x0 = Math.max(0, Math.floor(Math.min(t[0][0], t[1][0], t[2][0]) - 3)), x1 = Math.min(w - 1, Math.ceil(Math.max(t[0][0], t[1][0], t[2][0]) + 3)), y0 = Math.max(0, Math.floor(Math.min(t[0][1], t[1][1], t[2][1]) - 3)), y1 = Math.min(h - 1, Math.ceil(Math.max(t[0][1], t[1][1], t[2][1]) + 3));
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) if (inside(t, x + 0.5 + ox, y + 0.5 + oy)) cov[y * w + x] = 1; }
    for (const t of T) { tris++; let tb = 0; const [a, b, c] = t, area = Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1])) / 2, ns = Math.max(3, Math.min(40, Math.ceil(Math.sqrt(area) * 3)));
      for (let i = 0; i <= ns; i++) for (let j = 0; i + j <= ns; j++) { const l0 = i / ns, l1 = j / ns, l2 = 1 - l0 - l1, x = l0 * a[0] + l1 * b[0] + l2 * c[0], y = l0 * a[1] + l1 * b[1] + l2 * c[1], fx = Math.floor(x - 0.5), fy = Math.floor(y - 0.5); reads++;
        let miss = 0; for (const [dx, dy] of [[0, 0], [1, 0], [0, 1], [1, 1]]) { const X = fx + dx, Y = fy + dy; if (X < 0 || Y < 0 || X >= w || Y >= h || !cov[Y * w + X]) miss++; }
        if (miss) { bad++; tb++; const dv = Math.min(...t.slice(0, 3).map(q => Math.hypot(q[0] - x, q[1] - y))); if (dv < 2.5) nearV++; else if (badSamples.length < 12) badSamples.push({ g: GT[T.indexOf(t)].slice(0, 3).map(q => q.map(v => +v.toFixed(1))), t3: t.slice(0, 3).map(q => q.map(v => +v.toFixed(1))), far: 1, atlas: ai, tri: t[3], at: [+x.toFixed(2), +y.toFixed(2)], dv: +dv.toFixed(2), rect: [r.x, r.y, w, h], tx: [fx, fy], area: +area.toFixed(1) }); } }
      if (tb) { badTris++; if (badSamples.length < 6) badSamples.push({ atlas: ai, tri: t[3], areaTexels: +area.toFixed(2), ny: +plan.F[t[3] * 3 + 1].toFixed(3), badReads: tb }); } }
  }
}
console.log(`uncovered near a vertex (< 2.5 texels): ${nearV}`);console.log(`triangles ${tris}, with an uncovered read ${badTris}, reads ${reads}, uncovered ${bad} (${(100 * bad / reads).toFixed(4)} %)`); console.log(JSON.stringify(badSamples));
ok(bad / reads < 1e-4, 'bilinear reads over steep triangles touch covered texels only');
console.log(fails.length ? `\nFAILED: ${fails.length}` : '\nall ok'); process.exit(fails.length ? 1 : 0);
