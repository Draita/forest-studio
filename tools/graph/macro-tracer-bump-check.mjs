/* node tools/graph/macro-tracer-bump-check.mjs : the relief Render mode bakes on far steep rock is as strong as Live's at the texel size it is baked at (tracerNormal.js BUMP_LIM), without a graphics card. Two walls, in the bank view (1 km) and view k (1.3 km),
   have 1.5 to 3.5 texels to a pixel: both are baked at 0.4 of a pixel a texel, under the old upper limit (1.5) and the present one. Relief = the mean angle between the rule's normal and the mesh's.
   Only printed: how far the wall's mean normal is from Live's. The new limit brings it nearer on k's wall and not on the bank's, so it is no measure of this change. */
import { picture } from './tracerPicture.mjs';
import { NEAR_CAMS, CAMS } from './ptGround.mjs';
import { BUMP_LIM } from '../../src/macro/tracerNormal.js';
let bad = 0; const ok = (c, t) => { console.log((c ? 'ok   ' : 'FAIL ') + t); bad += !c; }, now = BUMP_LIM[1], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], deg = (a, b) => (Math.acos(Math.min(1, dot(a, b))) * 180) / Math.PI, mean = L => L.reduce((s, v) => s + v, 0) / L.length;
for (const [name, cam, crop] of [['bank', NEAR_CAMS.bank, [645, 130, 770, 220]], ['k', NEAR_CAMS.k ?? CAMS.k, [800, 290, 1000, 450]]]) {
 const run = async (lim, live) => { BUMP_LIM[1] = lim; const { res } = await picture(cam, crop, { step: 4, texel: 0.4, live, terms: ['rockD'] }); return new Map([...res].filter(([, r]) => r.T[0][1][0] > 0.95 && Math.abs(r.fn[1]) < 0.64)); };
 const A = await run(now, true), O = await run(1.5, false), ids = [...A.keys()].filter(k => O.has(k)), rel = (L, m) => mean(ids.map(k => deg(L.get(k).nrm[m], A.get(k).mesh))), live = rel(A, 0), n = rel(A, 1) / live, o = rel(O, 1) / live;
 const mn = (L, m) => { const v = [0, 1, 2].map(c => mean(ids.map(k => L.get(k).nrm[m][c]))), l = Math.hypot(...v); return v.map(c => c / l); }, off = L => deg(mn(L, 1), mn(A, 0)).toFixed(1);
 console.log(`${name}: ${ids.length} points, Live's relief ${live.toFixed(1)} degrees; mean normal off Live's by ${off(A)} (before ${off(O)})`);
 ok(ids.length > 250, 'the wall is in the picture');
 ok(Math.abs(n - 1) < 0.05, `the baked relief is ${n.toFixed(3)} of Live's (within 5 %; before ${o.toFixed(3)})`);
 ok(o < 0.93, 'the check tells the old state apart');
}
console.log(bad ? `${bad} FAILED` : 'ALL OK'); process.exit(+!!bad);
