/* node tools/graph/macro-tracer-ring-check.mjs : the far ring in Render mode (past 5 km; ringPlan.js, ring.js), without a graphics card. Camera v, the massifs at 6 to 13 km: ribs, crests and rock edges as Live draws them, against the state before (two maps of 4096 px round the whole circle,
   no normal), and the cut itself: every triangle once, each inside its map, within the memory. */
import { ringPicture, detail, compare } from './ringPicture.mjs';
import { CAMS, NEAR_CAMS, ptGround } from './ptGround.mjs';
import { ringPlan, RING_TEXELS, REST_PX } from '../../src/macro/ringPlan.js';
let bad = 0; const ok = (c, t) => { console.log((c ? 'ok   ' : 'FAIL ') + t); bad += !c; };
const { res, cw, ch, w, geo } = await ringPicture(CAMS.v, [200, 230, 500, 380], { scene: { s: { sun: { azim: 240, elev: 40, intensity: 2 }, world: { treeline: 1000, snowline: 1150 } } } }), live = detail(res.live, cw, ch), old = compare(live, detail(res.old, cw, ch)), now = compare(live, detail(res.new, cw, ch));
ok(now.n > 10000, `the massifs are in the picture (${now.n} pixels)`);
ok(now.ratio > 0.85 && now.ratio < 1.15, `their detail of 1 to 7 pixels is ${now.ratio.toFixed(2)} of Live's (0.85 to 1.15; before ${old.ratio.toFixed(2)})`);
ok(now.r > old.r + 0.07, `it lies where Live has it: r = ${now.r.toFixed(2)} (before ${old.r.toFixed(2)}, at least 0.07 more)`);
ok(old.ratio < 0.8, 'the check tells the old state apart');
const P = geo.attributes.position.array, N = geo.attributes.normal.array, I = geo.index.array;
for (const [n, cam] of Object.entries({ ...CAMS, ...NEAR_CAMS })) {
 const G = ptGround(...cam, { splits: 0 }), r = ringPlan(P, N, I, G.p, G.vis, G.Wp, { split: 16000, cx: -w.wx, cz: -w.wz, fwd: G.B.fwd }), sum = [...r.bands.map(b => b.index), ...r.rest].reduce((q, x) => q + x.length, 0), key = new Set(); let out = 0, twice = 0;
 for (const ix of [...r.bands.map(b => b.index), ...r.rest]) for (let t = 0; t < ix.length; t += 3) { const k = ix[t] * 1e7 + ix[t + 1] + ix[t + 2] * 0.0000001, s = `${k},${ix[t + 2]}`; twice += key.has(s); key.add(s); }
 for (const b of r.bands) for (const v of b.index) out += P[v * 3] < b.x0 + b.texel || P[v * 3] > b.x1 - b.texel || P[v * 3 + 2] < b.z0 + b.texel || P[v * 3 + 2] > b.z1 - b.texel;
 const mb = (r.texels * 16 + REST_PX.reduce((q, v) => q + v * v * 8, 0)) / 1048576;
 ok(sum === I.length && !twice && !out && r.texels <= RING_TEXELS, `${n}: ${r.bands.length} bands${r.bands.length ? `, ${Math.min(...r.bands.map(b => b.texel)).toFixed(1)} m a texel at the nearest` : ' (no far ground in view)'}, every triangle once and a texel inside its map; ${mb.toFixed(0)} MB (two maps of 4096: 256)`);
}
console.log(bad ? `${bad} FAILED` : 'ALL OK'); process.exit(+!!bad);
