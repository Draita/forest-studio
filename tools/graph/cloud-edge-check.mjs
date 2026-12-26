/* cloud-edge-check - the low-cloud layer in the Live view as a CPU picture over the REAL 10 km terrain (macroGrid), for the scene v.json camera and two more:
   the froxel's share (96 exponential slices to view depth 1500 m, the cloud density at each point through boundsAt) + what pipe.js carries on past the grid.
     node tools/graph/cloud-edge-check.mjs [--mode old|249|new] [--png dir]
   Fails when a row of the picture stands out from its neighbours (a ruler line: the same optical-depth step across a long run of one row) or a term depends on the ray's elevation alone. */
import './_docstub.mjs';
import { macroGrid } from '../../src/macro/height.js';
import { pickWindow } from '../../src/macro/sample.js';
import { horizonGrid, ringH } from '../../src/macro/horizon.js';
import { makeCoverData, coverAt, boundsAt, tailOD, bandRange, coverMean, WAVE, buildFar, FARK, farAt, farW, tex, CLT, CL0, CL1 } from '../../src/macro/cloudLayer.js';
import { writeFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
const arg = k => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : null; };
const MODE = arg('--mode') ?? 'new', PNG = arg('--png');
const WORLD = { seed: 1, size: 10000, mtnH: 1500, mtnScale: 1, erosion: 0.6, horizonH: 2800 }, g = macroGrid(WORLD), pw = pickWindow(g), hz = horizonGrid(WORLD, g, pw.wx, pw.wz);
const N = 501, CELL = 20, HALF = 5000, D = makeCoverData();
const bil = (a, x, z) => { const u = Math.min(N - 1.0001, Math.max(0, (x + HALF) / CELL)), v = Math.min(N - 1.0001, Math.max(0, (z + HALF) / CELL)), i = u | 0, j = v | 0, fx = u - i, fz = v - j, c = j * N + i; return (a[c] * (1 - fx) + a[c + 1] * fx) * (1 - fz) + (a[c + N] * (1 - fx) + a[c + N + 1] * fx) * fz; };
const inW = (x, z) => Math.abs(x + pw.wx) <= 59000 && Math.abs(z + pw.wz) <= 59000; /* the macro square and the horizon ring out to 60 km (macro/horizon.js ringH, what the ring mesh draws) */
const ground = (x, z) => (inW(x, z) ? ringH(hz, g, x + pw.wx, z + pw.wz) - pw.L0 : -1e9);
/* the low-pass of atmos.js lowPass(): 20 m grid -> 128^2 by area average, 3 box passes of radius 3 */
const VN = 128, lp = (() => { const o = new Float32Array(VN * VN), s = (N - 1) / VN; for (let j = 0; j < VN; j++) for (let i = 0; i < VN; i++) { let a = 0, c = 0; for (let y = Math.floor(j * s); y <= Math.min(N - 1, Math.ceil((j + 1) * s)); y++) for (let x = Math.floor(i * s); x <= Math.min(N - 1, Math.ceil((i + 1) * s)); x++) (a += g.h[y * N + x]), c++; o[j * VN + i] = a / c; } const t = new Float32Array(VN * VN); for (let p = 0; p < 3; p++) for (const [dx, dy] of [[1, 0], [0, 1]]) { for (let j = 0; j < VN; j++) for (let i = 0; i < VN; i++) { let a = 0, c = 0; for (let k = -3; k <= 3; k++) { const x = i + dx * k, y = j + dy * k; if (x >= 0 && y >= 0 && x < VN && y < VN) (a += o[y * VN + x]), c++; } t[j * VN + i] = a / c; } o.set(t); } return o; })();
const lowp = (x, z) => { const u = Math.min(VN - 1, Math.max(0, ((x + pw.wx + HALF) / (2 * HALF)) * VN - 0.5)), v = Math.min(VN - 1, Math.max(0, ((z + pw.wz + HALF) / (2 * HALF)) * VN - 0.5)), i = Math.min(VN - 2, u | 0), j = Math.min(VN - 2, v | 0), fx = u - i, fz = v - j, q = j * VN + i; return (lp[q] * (1 - fx) + lp[q + 1] * fx) * (1 - fz) + (lp[q + VN] * (1 - fx) + lp[q + VN + 1] * fx) * fz - pw.L0; };
const far = buildFar(hz, g, pw.wx, pw.wz), CMEAN = coverMean(D);
let NLO = 1e9, NHI = -1e9, FLO = 1e9, FHI = -1e9; for (const h of lp) (NLO = Math.min(NLO, h - pw.L0)), (NHI = Math.max(NHI, h - pw.L0)); for (const h of far) (FLO = Math.min(FLO, h - pw.L0)), (FHI = Math.max(FHI, h - pw.L0));
/* the valley offset as atmos.js cloudVo: the near low-pass inside the square, the far one (horizon ring) beyond; old / 249 had the near texture only (clamped at its edge) */
let VO0 = 0; /* the near low-pass at the camera target (FVO), set per view */
const voAbs = (x, z) => (MODE === 'new' || MODE === 'b2f' ? lowp(x, z) * (1 - farW(x + pw.wx, z + pw.wz)) + ((farAt(far, x + pw.wx, z + pw.wz) - pw.L0 - VO0) * FARK + VO0) * farW(x + pw.wx, z + pw.wz) : lowp(x, z));
const SNOW = 1150, c0 = SNOW - pw.L0 + CL0, c1 = SNOW - pw.L0 + CL1, CLD = 0.0025 * 0.3; /* lowCloud default 0.3 (state.js) */
const cl = (v, a, b) => Math.min(b, Math.max(a, v)), sstep = (a, b, x) => { const t = cl((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const Fc = t => 2 * t * t - (4 / 3) * t * t * t;
const FLAT = MODE === 'old', FAR = 1500;
if (MODE === '249') Object.assign(WAVE, { vb: 0.6, vt: 0.4 }); /* the wavy planes of 249fba2 */
const view = (cam, yawDeg, pitchDeg, W = 300, H = 200) => {
 const yaw = yawDeg * Math.PI / 180, pit = pitchDeg * Math.PI / 180, fx = 1200 / 36 * 35 * (W / 1200);
 const fwd = [Math.sin(yaw) * Math.cos(pit), Math.sin(pit), -Math.cos(yaw) * Math.cos(pit)], right = [Math.cos(yaw), 0, Math.sin(yaw)], up = [-Math.sin(yaw) * Math.sin(pit), Math.cos(pit), Math.cos(yaw) * Math.sin(pit)];
 const vo0 = (VO0 = lowp(cam[0], cam[2])), yr = bandRange(c0, c1, Math.min(NLO - vo0, (FLO - vo0) * FARK), Math.max(NHI - vo0, (FHI - vo0) * FARK)), /* FVO: the near low-pass at the camera */ img = new Float32Array(W * H), mask = new Uint8Array(W * H), tl = new Float32Array(W * H), dist = new Float32Array(W * H), elev = new Float32Array(W * H);
 for (let py = 0; py < H; py++) for (let px = 0; px < W; px++) {
  const a = (px + 0.5 - W / 2) / fx, b = (H / 2 - py - 0.5) / fx;
  let d = [fwd[0] + right[0] * a + up[0] * b, fwd[1] + up[1] * b, fwd[2] + right[2] * a + up[2] * b]; const dl = Math.hypot(...d); d = d.map(v => v / dl);
  const cz = d[0] * fwd[0] + d[1] * fwd[1] + d[2] * fwd[2];
  let t = 10, hit = false;
  for (; t < 59000; t += Math.max(8, t * 0.003)) { const x = cam[0] + d[0] * t, z = cam[2] + d[2] * t; if (!inW(x, z)) break; if (cam[1] + d[1] * t < ground(x, z)) { hit = true; break; } }
  const sky = !hit; if (sky) t = 30000;
  const wp = [cam[0] + d[0] * t, cam[1] + d[1] * t, cam[2] + d[2] * t];
  /* the froxel: view depth 1500 m, 96 slices; density = CLD x profile x cover at each slice mid */
  const lenF = FAR / Math.max(cz, 1e-3), tf = Math.min(t, lenF); let fod = 0;
  for (let k = 0; k < 96; k++) { const s0 = 0.5 * Math.pow(3000, k / 96) / Math.max(cz, 1e-3), s1 = 0.5 * Math.pow(3000, (k + 1) / 96) / Math.max(cz, 1e-3); if (s0 >= tf) break; const sm = Math.min(s1, tf), mm = (s0 + sm) / 2, X = cam[0] + d[0] * mm, Y = cam[1] + d[1] * mm, Z = cam[2] + d[2] * mm; const [q0, q1] = boundsAt(D, X, Z, c0, c1, voAbs(X, Z) - vo0, FLAT), tt = cl((Y - q0) / (q1 - q0), 0, 1); fod += CLD * 4 * tt * (1 - tt) * coverAt(D, X, Z) * (sm - s0); }
  /* past the grid. old / 249: pipe.js's mean profile over the ray's height span (the planes crossing taken at the ray's middle crossing); new: tailOD, the same density integrated in segments along the ray */
  let tail;
  if (MODE === 'new' || MODE === 'b2f') tail = tailOD(D, cam, d, Math.min(t, lenF), sky ? 60000 : t, c0, c1, (x, z) => voAbs(x, z) - vo0, CLD, MODE === 'b2f' ? [-1e9, 1e9] : yr, false, CMEAN, MODE === 'b2f');
  else {
   const dy = wp[1] - cam[1], m = (cam[1] + wp[1]) / 2, hh = Math.max(Math.abs(dy) / 2, 0.5), mid = (c0 + c1) / 2, den = (dy < 0 ? -1 : 1) * Math.max(Math.abs(dy), 1e-3), tc = cl((mid - cam[1]) / den, 0, 1);
   const xc = cam[0] + (wp[0] - cam[0]) * tc, zc = cam[2] + (wp[2] - cam[2]) * tc, [b0, b1] = boundsAt(D, xc, zc, c0, c1, voAbs(xc, zc) - vo0, FLAT), bw = b1 - b0;
   const ta = cl((m - hh - b0) / bw, 0, 1), tb = cl((m + hh - b0) / bw, 0, 1);
   let cod = CLD * (Fc(tb) - Fc(ta)) * bw / (hh * 2) * coverAt(D, xc, zc);
   if (sky) { const hd = Math.hypot(d[0], d[2]), fx0 = cam[0] + d[0] / hd * 9000, fz0 = cam[2] + d[2] / hd * 9000, e0 = -0.01 + 0.07 * tex(D, fx0 / (CLT * 0.37), fz0 / (CLT * 0.37)); cod *= sstep(e0, e0 + 0.05, d[1]); }
   tail = (sky ? 30000 : Math.max(0, t - lenF)) * cod;
  }
  img[py * W + px] = 1 - Math.exp(-(fod + tail)); mask[py * W + px] = sky ? 0 : 1; dist[py * W + px] = sky ? 60000 : t; tl[py * W + px] = 1 - Math.exp(-tail);
  elev[py * W + px] = Math.asin(d[1]) * 180 / Math.PI;
 }
 return { img, W, H, elev, mask, tl, dist, band: { D, cld: CLD, c0, c1, voAt: (x, z) => voAbs(x, z) - vo0, yr, cmean: CMEAN } };
};
const rowStats = ({ img, W, H }) => { /* a ruler line: one row whose mean vertical gradient stands out from the rows around it */
 const rg = new Float32Array(H); for (let py = 1; py < H - 1; py++) { let a = 0, n = 0; for (let px = 0; px < W; px++) { const v = Math.abs(img[(py + 1) * W + px] - img[(py - 1) * W + px]) / 2; if (v === v) (a += v), n++; } rg[py] = n > W / 4 ? a / n : 0; }
 let best = 0, at = 0; for (let py = 6; py < H - 6; py++) { let b = 0; for (let k = -5; k <= 5; k++) if (k) b += rg[py + k]; b /= 10; const r = (rg[py] - b) / (b + 0.004); if (r > best) (best = r), (at = py); }
 /* longest run along one row where the step across it repeats (within 25 %): px at the 1200 px view */
 /* a ruler line: a localized step (the vertical gradient is a peak against the rows 3 above and below, at least 0.01 of full) on the same row for a run of pixels */
 let run = 0, ra = '', cur = 0; const gy = (px, py) => { const a = img[(py + 1) * W + px], b = img[(py - 1) * W + px]; return a === a && b === b ? Math.abs(a - b) / 2 : 0; };
 for (let py = 4; py < H - 4; py++) { cur = 0; for (let px = 0; px < W; px++) { let e = false; for (let dy = 0; dy <= 0 && !e; dy++) { const y = py + dy, G = gy(px, y); e = G > 0.01 && G > 2 * Math.max(gy(px, y - 3), gy(px, y + 3)); } if (e) { cur++; if (cur > run) (run = cur), (ra = `row ${py} x ${px - cur + 1}..${px}`); } else cur = 0; } }
 return { spike: best, at, run: run * (1200 / W), ra };
};
/* sky rays only: a pillar is cloud that changes along a row (across azimuths) but not along a column (across elevations); real low cloud is layered, wider than high */
const skyStats = ({ img, mask, elev, tl, W, H }) => {
 let vx = 0, vy = 0, n = 0, top = -90, hi = 0, hiC = 0;
 for (let py = 1; py < H - 1; py++) for (let px = 1; px < W - 1; px++) { const i = py * W + px; if (mask[i] || mask[i - 1] || mask[i + 1] || mask[i - W] || mask[i + W]) continue; if (elev[i] > 3.5) { hi++; if (tl[i] > 0.05) hiC++; } if (tl[i] > 0.05) top = Math.max(top, elev[i]); /* the far part alone (past the 1.5 km grid) */ if (img[i] < 0.02) continue; vx += Math.abs(img[i + 1] - img[i - 1]); vy += Math.abs(img[i + W] - img[i - W]); n++; }
 return { ratio: n ? vx / Math.max(vy, 1e-9) : 0, n, top, hiShare: hi ? hiC / hi : 0 };
};
const png = (f, { img, W, H }) => { const raw = Buffer.alloc((W * 3 + 1) * H); for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const v = Number.isNaN(img[y * W + x]) ? 90 : Math.round(255 * img[y * W + x]); raw.set([v, v, v], y * (W * 3 + 1) + 1 + x * 3); } const t = []; for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } const crc = b => { let r = 0xffffffff; for (const x of b) r = t[(r ^ x) & 255] ^ (r >>> 8); return (r ^ 0xffffffff) >>> 0; }; const ch = (ty, d) => { const l = Buffer.alloc(4); l.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(ty), d]), c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([l, td, c]); }; const ih = Buffer.alloc(13); ih.writeUInt32BE(W, 0); ih.writeUInt32BE(H, 4); ih[8] = 8; ih[9] = 2; writeFileSync(f, Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), ch('IHDR', ih), ch('IDAT', deflateSync(raw)), ch('IEND', Buffer.alloc(0))])); };
export { view, rowStats, png, c0, c1, ground, pw };
if (process.argv[1].endsWith('cloud-edge-check.mjs')) {
 const yaw = Math.atan2(-800, -680) * 180 / Math.PI * 0 + (Math.atan2(-800, 680) * 180 / Math.PI); /* the v.json target (-800, 0, 680) seen from (0, 420, 0): three.js looks down -z, yaw about y */
 console.log(`window ${pw.wx},${pw.wz} L0 ${pw.L0.toFixed(0)}; band scene y ${c0.toFixed(0)} .. ${c1.toFixed(0)}; camera y 420`);
 const cams = [['v', [0, 420, 0], Number(arg('--yaw') ?? -130.3), Number(arg('--pitch') ?? -6)], ['k', [0, 60, 0], -1.7, 4.5], ['inside', [0, c0 + 250, 0], 20, -2], ['above', [0, c1 + 500, 0], 40, -6]];
 let bad = 0;
 for (const [n, cam, ya, pi] of cams) {
  const r = view(cam, ya, pi, Number(arg('--w') ?? 600), Number(arg('--h') ?? 400)), ter = { ...r, img: r.img.map((v, i) => (r.mask[i] ? v : NaN)) }, st = rowStats(ter), sa = rowStats(r);
  if (PNG) png(`${PNG}/${n}_${MODE}.png`, ter);
   const sk = skyStats(r), under = n === 'v' || n === 'k', okK = sk.ratio < 1.0 && (under || sk.hiShare < (n === 'inside' ? 0.4 : 0.05)); if (!okK) bad++; console.log(`${okK ? 'ok  ' : 'FAIL'} ${MODE} ${n} (sky, ${sk.n} cloudy pixels): variation along rows / along columns ${sk.ratio.toFixed(2)} (limit 1.0: a pillar is high), highest elevation with over 5 % cloud from the far part ${sk.top.toFixed(1)} deg ; share of the sky above 3.5 deg with over 5 % far cloud ${(sk.hiShare * 100).toFixed(1)} % (limit 5 % above the band, 40 % inside it, where hills 1.5 - 5 km away lift the band legitimately; ${under ? 'under it: printed only' : 'applies'})`);
  for (const [lab, q] of [['terrain', st], ['all', sa]]) { const ok = q.run < 100 || lab === 'all'; /* 'all' includes the layered sky, whose streaks are meant to be flat: printed only */ /* a straight run over 100 px at 1200 wide: a far range's own flat crest reaches ~90, the old planes 166 - 416 */ if (!ok) bad++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${MODE} ${n} (${lab}): row spike ${q.spike.toFixed(2)} at row ${q.at}/400, longest repeated edge ${q.run.toFixed(0)} px (${q.ra})`); }
 }
 /* the density between two neighbouring samples of a column (20 m apart; a froxel slice at 1.5 km is ~125 m) and the amount of cloud against the flat band */
 { const vo0 = lowp(0, 0); let worst = 0; for (let i = 0; i < 3000; i++) { const x = (i * 37.7) % 9000 - 4500, z = (i * 91.3) % 9000 - 4500; let prev = null; const [b0, b1] = boundsAt(D, x, z, c0, c1, lowp(x, z) - vo0, FLAT); for (let y = b0 - 300; y < b1 + 300; y += 20) { const t = cl((y - b0) / (b1 - b0), 0, 1), v = 4 * t * (1 - t) * coverAt(D, x, z); if (prev !== null) worst = Math.max(worst, Math.abs(v - prev)); prev = v; } }
  const okS = worst < 0.3; if (!okS) bad++; console.log(`${okS ? 'ok  ' : 'FAIL'} ${MODE}: density step between samples 20 m apart in a column at most ${worst.toFixed(3)} of full (limit 0.3)`);
  let fl = 0, wv = 0, mv = 0; const pts = []; for (let i = 0; i < 1500; i++) { const x = ((i * 137.3) % 9000) - 4500, z = ((i * 71.7) % 9000) - 4500; pts.push([x, z, lowp(x, z)]); mv += pts[i][2]; } mv /= pts.length;
  for (const [x, z, l] of pts) { const c = coverAt(D, x, z), [f0, f1] = boundsAt(D, x, z, c0, c1, 0, true), [w0, w1] = boundsAt(D, x, z, c0, c1, l - mv, FLAT); fl += c * (f1 - f0); wv += c * (w1 - w0); }
  const r = wv / fl, okA = Math.abs(r - 1) < 0.1; if (!okA) bad++; console.log(`${okA ? 'ok  ' : 'FAIL'} ${MODE}: mean cloud amount (cover x band thickness) against the flat band ${r.toFixed(3)} (limit 0.9 .. 1.1)`); }
 if (bad) { console.error('cloud-edge-check: ' + bad + ' failure(s)'); process.exit(1); }
 console.log('cloud-edge-check: ok');
}
