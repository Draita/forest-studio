/* node tools/graph/macro-tracer-relief-check.mjs : Render mode's far rock (chunks.js reliefK), without a graphics card. A wall turned from the sun gets no sunlight in the tracer (its cells are 40-110 m), so the baked colour must hold what Live's light on the ledges and
   ribs is of the even sky light left there, or the peak is one smooth grey shape. Camera k, the towers at 3 km, sun behind them (the real shader source on the processor, tracerPicture.mjs). The state before the fix (the factor taken out) is measured beside it. */
import { picture } from './tracerPicture.mjs';
const cam = [[0, 60, 0], [-67, 240, -2275], 35], crop = [420, 295, 560, 400], unit = v => { const l = Math.hypot(...v) || 1; return v.map(c => c / l); }, dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], lum = c => c[0] * 0.2126 + c[1] * 0.7152 + c[2] * 0.0722;
let bad = 0; const ok = (c, t) => { console.log((c ? 'ok   ' : 'FAIL ') + t); bad += !c; };
const scene = intensity => ({ s: { sun: { azim: 340, elev: 40, intensity }, world: { treeline: 1000, snowline: 1150 } } }); /* 340: this tool's compass; 200 on the app's slider */
const q = (a, p) => a.slice().sort((x, y) => x - y)[Math.floor(p * (a.length - 1))], corr = (a, b) => { const m = v => v.reduce((s, x) => s + x, 0) / v.length, ma = m(a), mb = m(b); let s = 0, u = 0, w = 0; a.forEach((x, i) => { s += (x - ma) * (b[i] - mb); u += (x - ma) ** 2; w += (b[i] - mb) ** 2; }); return s / Math.sqrt(u * w); };
const run = async (intensity, step, patch) => { const { res, w } = await picture(cam, crop, { scene: scene(intensity), step, patch, terms: ['rockD', 'reliefK'] }); return [...res.values()].filter(r => r.T[0][1][0] > 0.95 && dot(r.mesh, w.sun) < 0).map(r => ({ r, w })); };
/* Live: its colour (light terms in it) under the sun and the sky; Render: the bake under the sky alone (the mesh is turned from the sun) */
const stat = L => { const live = L.map(({ r, w }) => Math.log(lum(r.col[0]) * (1.1 * Math.max(0, dot(unit(r.nrm[0]), w.sun)) + 0.2))), pt = L.map(({ r }) => Math.log(lum(r.col[1]) * (0.65 + 0.35 * r.nrm[1][1]))); return { n: L.length, range: Math.exp(q(pt, 0.95) - q(pt, 0.05)), liveRange: Math.exp(q(live, 0.95) - q(live, 0.05)), corr: corr(live, pt), mid: Math.exp(q(pt, 0.5)) }; };
const now = stat(await run(2, 2, [])), old = stat(await run(2, 2, [['tr ? reliefK.mul(', 'tr ? float(1).mul(']]));
for (const [n, s] of [['Live / Render now', now], ['before the fix', old]]) console.log(`${n}: ${s.n} pixels of shaded rock, brightest to darkest twentieth ${s.range.toFixed(1)} x (Live ${s.liveRange.toFixed(1)} x), follows Live's picture with r = ${s.corr.toFixed(2)}, median ${s.mid.toFixed(3)}`);
ok(now.n > 800, 'the towers are in the picture');
ok(now.range > 5, `light and dark faces: ${now.range.toFixed(1)} x (at least 5; before ${old.range.toFixed(1)})`);
ok(now.corr > 0.65, `where Live has them: r = ${now.corr.toFixed(2)} (at least 0.65; before ${old.corr.toFixed(2)})`);
ok(now.mid < 0.6 * old.mid, `the shaded rock is darker than the even sky light made it: ${(now.mid / old.mid).toFixed(2)} x (at most 0.6)`);
ok(old.range < 4 && old.corr < 0.55, 'the check tells the old state apart');
const dull = (await run(0, 6, [])).map(({ r }) => Math.max(...r.T[1][1].map(v => Math.abs(v - 1))));
ok(dull.length > 50 && Math.max(...dull) < 1e-6, `no sun: the factor is 1 (${Math.max(...dull).toExponential(1)} off)`);
console.log(bad ? `${bad} FAILED` : 'ALL OK'); process.exit(+!!bad);
