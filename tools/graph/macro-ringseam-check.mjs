/* Ring / macro seam at 5 km (node, no GPU): ring mesh height and slope on both sides of the border at 200 points. Usage: node tools/graph/macro-ringseam-check.mjs
   The ring's vertices lie RAD apart (1.8 % of the radius, <= 350 m), so the mesh normal at the border comes from points ~90 m out; the macro's own ground from its 5 m... cell grid. */
import { macroGrid, HALF } from '../../src/macro/height.js';
import { horizonGrid, ringH } from '../../src/macro/horizon.js';
const W = { seed: 12345, size: 10000, mtnH: 1500, mtnScale: 1, erosion: 0.5, horizonH: 2800 };
const bad = [], ok = (c, m) => (console.log((c ? 'ok   ' : 'FAIL ') + m), c || bad.push(m));
const g = macroGrid(W), hz = horizonGrid(W, g, 300, -200);
let dh = 0, kink = 0, sIn = 0, sOut = 0, n = 0, worst = 0;
const L = 90; /* the ring's first vertex step */
for (let k = 0; k < 400; k++) {
 const t = -4900 + ((k % 200 >> 1) / 99) * 9800, e = k & 1 ? -1 : 1, ax = k < 200 ? 0 : 1, x = ax ? e * HALF : t, z = ax ? t : e * HALF; /* k < 200: the +-z edges, the rest the +-x edges */
 const h = d => ringH(hz, g, x + (ax ? e * d : 0), z + (ax ? 0 : e * d));
 dh = Math.max(dh, Math.abs(h(0.5) - h(-0.5)));
 const sin = (h(-0) - h(-L)) / L * e, sout = (h(L) - h(0)) / L * e; /* slope along +outward */
 kink = Math.max(kink, Math.abs(sout - sin)); sIn += Math.abs(sin); sOut += Math.abs(sout); n++;
 worst = Math.max(worst, Math.abs(Math.atan(sout) - Math.atan(sin)) * 180 / Math.PI);
}
console.log(`border height step (1 m across): ${dh.toFixed(2)} m; mean |slope| in ${(sIn / n).toFixed(3)}, out ${(sOut / n).toFixed(3)}; max slope change ${kink.toFixed(2)} (${worst.toFixed(0)} deg) over ${L} m (info)`);
ok(dh < 1, `ring and macro height agree at the border within 1 m (${dh.toFixed(2)} m)`);
process.exit(bad.length ? 1 : 0);
