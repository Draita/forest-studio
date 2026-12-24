/* 1+ Final check: the still's size caps (finalMax, the device's largest 2D texture, the GPU-memory estimate) and the Good-run gate.
   Usage: node tools/graph/quick-final-check.mjs */
import { stillScale, finalOk } from '../../src/live/quick.js';
import LQ from '../../src/live/quality.json' with { type: 'json' };
const bad = [];
const ok = (c, m) => (console.log((c ? 'ok   ' : 'FAIL ') + m), c || bad.push(m));
const [FW, FH] = LQ.quick.finalMax;
const MB = LQ.quick.finalMemMB;
let worst = 0;
for (const [cw, ch] of [[640, 360], [1280, 720], [1600, 900], [1920, 1080], [2560, 1440], [3840, 2160], [1080, 1920]])
 for (const mt of [2048, 4096, 8192, 16384]) {
  const z = stillScale('final', cw, ch, mt);
  worst = Math.max(worst, z.w / Math.min(FW, mt), z.h / Math.min(FH, mt), z.mb / MB);
 }
ok(worst <= 1.001, `Final never exceeds finalMax ${FW}x${FH}, the device max texture or ${MB} MB of targets (worst ${worst.toFixed(3)} of the cap)`);
const a = stillScale('final', 1280, 720, 8192);
ok(a.w === 2560 && a.h === 1440 && !a.capped, `Final from 1280x720 on an 8192 device: ${a.w}x${a.h} (2x, ~${a.mb} MB)`);
const b = stillScale('final', 1280, 720, 2048);
ok(b.w === 2048 && b.capped, `Final on a 2048 device: ${b.w}x${b.h}, capped`);
const c = stillScale('good', 1280, 720, 8192), d = stillScale('draft', 1280, 720, 8192);
ok(c.s === 1 && d.s === 0.5 && !c.capped, 'Good and Draft keep their size where it fits');
const e = stillScale('good', 1280, 720, 8192, 4000);
ok(e.w === 4000, `an explicit width is kept where it fits (${e.w}x${e.h})`);
ok(!finalOk(), 'Final not offered before a Good run');
process.exit(bad.length ? 1 : 0);
