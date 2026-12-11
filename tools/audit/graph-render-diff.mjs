/*
 * L6 render diff, node half: compares the images of a graph-render.js capture with the stored references. No dependencies (own PNG reader / writer).
 *   py tools/audit/shot.py --graph r1                       capture (browser, one command)
 *   node tools/audit/graph-render-diff.mjs r1               compare <out>/shots/graph/r1/**.png with tools/audit/graph-ref/**.png
 *   node tools/audit/graph-render-diff.mjs r1 --update      store this capture as the references (after a change you looked at and accept)
 * options: --out=shots (same as shot.py --out)  --dir=<capture dir>  --ref=<reference dir>  --ssim=0.97 (fail below)  --px=2 (fail above this % of pixels changed)  --thr=24 (a pixel counts as changed above this 0-255 colour step)
 * Per image: SSIM (8x8 windows on luma, mean), % of changed pixels, and a heat map PNG (changed areas red over the dimmed reference) in <capture dir>/_diff/. Summary: <capture dir>/_diff/report.md.
 * Exit 1 when an image is below the SSIM floor, above the changed-pixel ceiling, a different size, or missing from either side.
 */
import { readFileSync, writeFileSync, mkdirSync, existsSync, readdirSync, copyFileSync } from 'node:fs';
import { join, dirname, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readPng, writePng } from './png.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const args = process.argv.slice(2);
const opt = (k, d) => (args.find(a => a.startsWith('--' + k + '=')) || '=' + d).split('=')[1];
const round = args.find(a => !a.startsWith('--'));
if (!round) {
 console.error('usage: node tools/audit/graph-render-diff.mjs <round> [--update] [--out=shots] [--dir=] [--ref=] [--ssim=0.97] [--px=2] [--thr=24]');
 process.exit(2);
}
const dir = resolve(ROOT, opt('dir', join(opt('out', 'shots'), 'shots', 'graph', round)));
const refDir = resolve(ROOT, opt('ref', 'tools/audit/graph-ref'));
const SSIM_MIN = +opt('ssim', 0.97);
const PX_MAX = +opt('px', 2);
const THR = +opt('thr', 24);

/* ---------- metrics ---------- */
const luma = ({ w, h, rgb }) => {
 const y = new Float32Array(w * h);
 for (let i = 0; i < w * h; i++) y[i] = 0.299 * rgb[i * 3] + 0.587 * rgb[i * 3 + 1] + 0.114 * rgb[i * 3 + 2];
 return y;
};
/* mean SSIM over non-overlapping 8x8 windows (Wang et al. constants for an 8-bit range) */
function ssim(a, b, w, h) {
 const C1 = (0.01 * 255) ** 2;
 const C2 = (0.03 * 255) ** 2;
 let sum = 0;
 let n = 0;
 for (let by = 0; by + 8 <= h; by += 8) {
  for (let bx = 0; bx + 8 <= w; bx += 8) {
   let ma = 0;
   let mb = 0;
   for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) ((ma += a[(by + y) * w + bx + x]), (mb += b[(by + y) * w + bx + x]));
   ma /= 64;
   mb /= 64;
   let va = 0;
   let vb = 0;
   let cov = 0;
   for (let y = 0; y < 8; y++) {
    for (let x = 0; x < 8; x++) {
     const da = a[(by + y) * w + bx + x] - ma;
     const db = b[(by + y) * w + bx + x] - mb;
     va += da * da;
     vb += db * db;
     cov += da * db;
    }
   }
   va /= 63;
   vb /= 63;
   cov /= 63;
   sum += ((2 * ma * mb + C1) * (2 * cov + C2)) / ((ma * ma + mb * mb + C1) * (va + vb + C2));
   n++;
  }
 }
 return n ? sum / n : 1;
}
function compare(A, B) {
 const { w, h } = A;
 let changed = 0;
 const heat = Buffer.alloc(w * h * 3);
 for (let i = 0; i < w * h; i++) {
  const d = Math.max(Math.abs(A.rgb[i * 3] - B.rgb[i * 3]), Math.abs(A.rgb[i * 3 + 1] - B.rgb[i * 3 + 1]), Math.abs(A.rgb[i * 3 + 2] - B.rgb[i * 3 + 2]));
  if (d > THR) changed++;
  const g = (A.rgb[i * 3] + A.rgb[i * 3 + 1] + A.rgb[i * 3 + 2]) / 3 / 3;
  const t = Math.min(1, d / 96);
  heat[i * 3] = Math.min(255, g + 255 * t);
  heat[i * 3 + 1] = g * (1 - t);
  heat[i * 3 + 2] = g * (1 - t);
 }
 return { ssim: ssim(luma(A), luma(B), w, h), px: (changed / (w * h)) * 100, heat };
}

/* ---------- run ---------- */
const walk = d => (existsSync(d) ? readdirSync(d, { withFileTypes: true }).flatMap(e => (e.name.startsWith('_') ? [] : e.isDirectory() ? walk(join(d, e.name)) : e.name.endsWith('.png') ? [join(d, e.name)] : [])) : []);
const got = walk(dir).map(f => relative(dir, f).replaceAll('\\', '/'));
if (!got.length) {
 console.error(`no images in ${dir}: run  py tools/audit/shot.py --graph ${round}  first`);
 process.exit(2);
}
if (args.includes('--update')) {
 for (const f of got) {
  mkdirSync(dirname(join(refDir, f)), { recursive: true });
  copyFileSync(join(dir, f), join(refDir, f));
 }
 console.log(`stored ${got.length} references in ${relative(ROOT, refDir)}`);
 process.exit(0);
}
const want = walk(refDir).map(f => relative(refDir, f).replaceAll('\\', '/'));
if (!want.length) {
 console.error(`no references in ${refDir}: store them once with  node tools/audit/graph-render-diff.mjs ${round} --update`);
 process.exit(2);
}
const rows = [];
let bad = 0;
for (const f of got) {
 if (!want.includes(f)) {
  rows.push([f, 'no reference (new scene? --update)']);
  bad++;
  continue;
 }
 const A = readPng(readFileSync(join(refDir, f)));
 const B = readPng(readFileSync(join(dir, f)));
 if (A.w !== B.w || A.h !== B.h) {
  rows.push([f, `size ${B.w}x${B.h} vs reference ${A.w}x${A.h}`]);
  bad++;
  continue;
 }
 const r = compare(A, B);
 const fail = r.ssim < SSIM_MIN || r.px > PX_MAX;
 if (fail || r.px > 0) {
  const o = join(dir, '_diff', f);
  mkdirSync(dirname(o), { recursive: true });
  writeFileSync(o, writePng(A.w, A.h, r.heat));
 }
 if (fail) bad++;
 rows.push([f, `SSIM ${r.ssim.toFixed(4)}  changed ${r.px.toFixed(2)}%`, fail]);
}
for (const f of want) if (!got.includes(f) && (!args.some(a => a.startsWith('--only')))) rows.push([f, 'missing from this capture']), bad++;
mkdirSync(join(dir, '_diff'), { recursive: true });
const md = [`# graph render diff ${round}`, `references ${relative(ROOT, refDir)}; fail below SSIM ${SSIM_MIN} or above ${PX_MAX}% changed pixels (colour step > ${THR})`, '', ...rows.map(r => `- ${r[2] || r[1].startsWith('no ') || r[1].startsWith('size') || r[1].startsWith('missing') ? 'FAIL' : 'ok  '} ${r[0]}: ${r[1]}`)].join('\n');
writeFileSync(join(dir, '_diff', 'report.md'), md + '\n');
console.log(md);
console.log(bad ? `graph-render-diff: ${bad} image(s) differ; heat maps in ${relative(ROOT, join(dir, '_diff'))}` : `graph-render-diff: ok (${got.length} images)`);
process.exit(bad ? 1 : 0);
