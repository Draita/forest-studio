/* far tree shadows (src/macro/farShadowCore.js): direction, length, fade at the box edge, overcast, cost */
import { FS, farShadow, shadowLength, COST, ss } from '../../src/macro/farShadowCore.js';
import { readFileSync } from 'node:fs';
let bad = 0;
const ok = (c, m) => { if (!c) { bad++; console.log('FAIL', m); } };
const elev = e => { const r = e * Math.PI / 180; return [Math.cos(r) * Math.sin(0.6), Math.sin(r), Math.cos(r) * Math.cos(0.6)]; };
const flat = [0, 1, 0], sk = 0.45, boxC = [0, 0];
/* one stand: a 40 m square of full cover at (300, 300) */
const cover = (x, z) => (Math.abs(x - 300) < 20 && Math.abs(z - 300) < 20 ? 1 : 0);
const at = (d, x, z, o = {}) => farShadow({ cover, p: [x, z], d, n: flat, dist: Math.hypot(x, z), boxC, shadowK: sk, ...o });
/* direction: ground down-sun of the stand darkens, up-sun does not */
const d = elev(20), hl = Math.hypot(d[0], d[2]), s = [d[0] / hl, d[2] / hl];
const L = shadowLength(d[1] / hl, 0);
ok(Math.abs(L - FS.h / Math.tan(20 * Math.PI / 180)) < 0.5, 'length h/tan(elev): ' + L);
const down = at(d, 300 - s[0] * 45, 300 - s[1] * 45), up = at(d, 300 + s[0] * 45, 300 + s[1] * 45);
ok(down < 0.9 && up === 1, `down-sun ${down.toFixed(3)} up-sun ${up}`);
/* length: dark out to ~L past the stand edge, clear well past it */
const edge = 20 / Math.max(Math.abs(s[0]), Math.abs(s[1]));
ok(at(d, 300 - s[0] * (edge + L * 0.5), 300 - s[1] * (edge + L * 0.5)) < 0.95, 'shadow reaches L/2');
ok(at(d, 300 - s[0] * (edge + L * 1.3), 300 - s[1] * (edge + L * 1.3)) === 1, 'shadow ends past L');
/* a lower sun gives a longer one, capped */
ok(shadowLength(Math.tan(10 * Math.PI / 180), 0) > L && shadowLength(0.06, 0) <= FS.maxL, 'lower sun longer, capped');
/* slope: ground rising to the sun (a face turned from it) lengthens it, falling to the sun shortens it */
ok(shadowLength(0.36, 0.2) > shadowLength(0.36, 0) && shadowLength(0.36, -0.1) < shadowLength(0.36, 0), 'slope');
/* fade in at the box edge: no shadow inside the box (the real one is there), whole past box[1], monotone between */
const pt = r => [300 - s[0] * 0, 300]; void pt;
const cv2 = () => 1; /* all-cover up-sun so only the box weight varies */
const w = r => 1 - farShadow({ cover: (x, z) => (z > 5 ? 1 : 0), p: [r, 0], d: [0, 0.6, 0.8], n: flat, dist: 100, boxC, shadowK: 0 });
void cv2;
ok(w(40) === 0 && w(FS.box[0] - 1) === 0, 'nothing inside the box');
ok(w(FS.box[1] + 5) > 0.2, 'whole past the box: ' + w(FS.box[1] + 5));
let prev = 0, mono = true;
for (let r = FS.box[0]; r <= FS.box[1]; r += 1) { const v = w(r); if (v + 1e-9 < prev) mono = false; prev = v; }
ok(mono, 'monotone fade in the box edge band');
/* far: gone by far[1] */
ok(at(d, 300 - s[0] * 45 + 0, 300 - s[1] * 45, { dist: FS.far[1] + 1 }) === 1, 'gone far away');
/* overcast: shadowK 1 -> no shadow at all; sun at the horizon -> none */
ok(at(d, 300 - s[0] * 45, 300 - s[1] * 45, { shadowK: 1 }) === 1, 'overcast: none');
ok(at(elev(1), 300 - 100, 300 - 100) === 1, 'horizon sun: none');
/* cost: reads counted in the node file, no new sampler */
const src = readFileSync(new URL('../../src/macro/farShadow.js', import.meta.url), 'utf8');
const reads = (src.match(/\.sample\(/g) || []).length;
ok(reads === 2 && COST.reads === FS.taps + 1 && COST.newSamplers === 0, `reads in source ${reads} (loop adds ${FS.taps}), samplers 0`);
const ch = readFileSync(new URL('../../src/macro/chunks.js', import.meta.url), 'utf8');
ok((ch.match(/farTreeShadow\(/g) || []).length === 1 && /tr \? float\(1\) : shade/.test(ch), 'one call, off in the tracer');
console.log(`L at 20 deg ${L.toFixed(1)} m, down-sun ${down.toFixed(3)}, reads ${COST.reads}/pixel, ${bad ? bad + ' FAILED' : 'ok'}`);
process.exit(bad ? 1 : 0);
