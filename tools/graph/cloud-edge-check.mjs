/* cloud-edge-check - the low-cloud layer seen through the analytic fog law (live/pipe.js), as a CPU picture over synthetic far mountains, for three cameras (inside the
   layer, below it, above it): the longest straight horizontal edge of the cloud's optical depth must stay under 60 px, and neighbouring samples along a ray must not step.
     node tools/graph/cloud-edge-check.mjs [--old]     --old: the former flat planes (shows the fault; fails)
   The picture is the pipe.js formula copied to the CPU (ta/tb mean profile over the ray's height span, cover at the band-middle crossing) with boundsAt() of
   macro/cloudLayer.js for the band: the same function the TSL mirror in atmos.js uses (the froxel grid reads the density through it at each point). */
import { makeCoverData, coverAt, boundsAt, tex, CLT, CL0, CL1 } from '../../src/macro/cloudLayer.js';
const OLD = process.argv.includes('--old');
const D = makeCoverData();
const rnd = (s => () => ((s = (s * 16807) % 2147483647) / 2147483647))(4242);
const { createNoise2D } = await import('../../src/graph/lib/noise.js');
const nz = createNoise2D(rnd);
const ground = (x, z) => { let h = 0, a = 1, f = 1 / 5000; for (let o = 0; o < 6; o++) { h += a * (1 - Math.abs(nz(x * f, z * f))); a *= 0.5; f *= 2; } return 250 + 2300 * h * h * 0.9; };
/* valley offset: a 1.2 km low-pass of the ground minus its value at the camera target (the cloud clings to it) */
const lowp = (x, z) => { let s = 0; for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) s += ground(x + i * 500, z + j * 500); return s / 25; };
const SNOW = 1150, c0 = SNOW + CL0, c1 = SNOW + CL1, CLD = 0.0025 * 0.5;
const Fc = t => 2 * t * t - (4 / 3) * t * t * t, cl = (v, a, b) => Math.min(b, Math.max(a, v));
const sstep = (a, b, x) => { const t = cl((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const W = 320, H = 180;
const cams = [['inside', [0, 1150, 0]], ['below', [0, 700, 0]], ['above', [0, 1900, 0]]];
let bad = 0;
/* the cameras stand over the lowest ground of a 40 km patch (a valley floor), so the far mountains are what the rays meet */
let bx = 0, bz = 0, bh = 1e9; for (let i = -20; i <= 20; i++) for (let j = -20; j <= 20; j++) { const h = ground(i * 500, j * 500); if (h < bh) (bh = h), (bx = i * 500), (bz = j * 500); }
for (const c of cams) { c[1][0] = bx; c[1][2] = bz; }
const vo0 = lowp(bx, bz);
for (const [name, cam] of cams) {
 const img = new Float32Array(W * H), stepMax = { v: 0 };
 for (let py = 0; py < H; py++) for (let px = 0; px < W; px++) {
  const yaw = ((px / W) - 0.5) * 1.0 + 0.4, pitch = (0.5 - py / H) * 0.5 - 0.05;
  const d = [Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch)];
  let t = 20, hit = false;
  for (; t < 60000; t += Math.max(20, t * 0.004)) { const x = cam[0] + d[0] * t, z = cam[2] + d[2] * t; if (cam[1] + d[1] * t < ground(x, z)) { hit = true; break; } }
  const sky = !hit; if (sky) t = 30000;
  const wp = [cam[0] + d[0] * t, cam[1] + d[1] * t, cam[2] + d[2] * t];
  const dy = wp[1] - cam[1], m = (cam[1] + wp[1]) / 2, hh = Math.max(Math.abs(dy) / 2, 0.5);
  const mid = (c0 + c1) / 2, den = Math.abs(dy) * (dy < 0 ? -1 : 1) || 1e-3, tc = cl((mid - cam[1]) / (Math.abs(den) < 1e-3 ? 1e-3 : den), 0, 1);
  const xc = cam[0] + (wp[0] - cam[0]) * tc, zc = cam[2] + (wp[2] - cam[2]) * tc;
  const [b0, b1] = boundsAt(D, xc, zc, c0, c1, OLD ? 0 : lowp(xc, zc) - vo0, OLD), bw = b1 - b0;
  const ta = cl((m - hh - b0) / bw, 0, 1), tb = cl((m + hh - b0) / bw, 0, 1);
  const cover = coverAt(D, xc, zc);
  let cod = CLD * (Fc(tb) - Fc(ta)) * bw / (hh * 2) * cover;
  /* the froxel's share: the band's density (boundsAt at each point, the TSL mirror in atmos.js) integrated over 96 exponential slices out to view depth 1500 m (froxel.js FAR) or to the hit; pipe.js then carries the analytic cod over the ray length past it */
  const fwd = [Math.sin(0.4) * Math.cos(-0.05), Math.sin(-0.05), -Math.cos(0.4) * Math.cos(-0.05)], cz = d[0] * fwd[0] + d[1] * fwd[1] + d[2] * fwd[2], lenF = 1500 / Math.max(cz, 1e-3), tf = Math.min(t, lenF);
  let fod = 0; for (let k = 0; k < 96; k++) { const s0 = 0.5 * Math.pow(3000, k / 96) / Math.max(cz, 1e-3), s1 = 0.5 * Math.pow(3000, (k + 1) / 96) / Math.max(cz, 1e-3); if (s0 >= tf) break; const sm = Math.min(s1, tf), mm = (s0 + sm) / 2, px2 = cam[0] + d[0] * mm, py2 = cam[1] + d[1] * mm, pz2 = cam[2] + d[2] * mm; const [q0, q1] = boundsAt(D, px2, pz2, c0, c1, OLD ? 0 : lowp(px2, pz2) - vo0, OLD), tt = cl((py2 - q0) / (q1 - q0), 0, 1); fod += CLD * 4 * tt * (1 - tt) * coverAt(D, px2, pz2) * (sm - s0); }
  if (sky) { const far = [cam[0] + d[0] / Math.hypot(d[0], d[2]) * 9000, cam[2] + d[2] / Math.hypot(d[0], d[2]) * 9000]; const e0 = -0.01 + 0.07 * tex(D, far[0] / (CLT * 0.37), far[1] / (CLT * 0.37)); cod *= sstep(e0, e0 + 0.05, d[1]); }
  img[py * W + px] = 1 - Math.exp(-(fod + Math.max(0, (sky ? Math.min(t, 30000) : t - Math.min(t, lenF))) * cod));
 }
 /* longest straight horizontal edge: along a row (horizontal) or column the same edge strength repeating in one place for a run of pixels (a ruler line: the gradient across it is large and does not vary along it) */
 if (process.env.DUMPIMG) { const { writeFileSync } = await import('node:fs'); const { deflateSync } = await import('node:zlib'); const raw = Buffer.alloc((W * 3 + 1) * H); for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const v = Math.round(255 * img[y * W + x]); raw.set([v, v, v], y * (W * 3 + 1) + 1 + x * 3); } const crc = b => { let c, t = []; for (let n = 0; n < 256; n++) { c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } let r = 0xffffffff; for (const x of b) r = t[(r ^ x) & 255] ^ (r >>> 8); return (r ^ 0xffffffff) >>> 0; }; const ch = (ty, d) => { const l = Buffer.alloc(4); l.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(ty), d]), c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([l, td, c]); }; const ih = Buffer.alloc(13); ih.writeUInt32BE(W, 0); ih.writeUInt32BE(H, 4); ih[8] = 8; ih[9] = 2; writeFileSync(process.env.DUMPIMG + name + (OLD ? '_old' : '_new') + '.png', Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), ch('IHDR', ih), ch('IDAT', deflateSync(raw)), ch('IEND', Buffer.alloc(0))])); }
 const TH = Number(process.env.TH ?? 0.01);
 let best = 0, at = '';
 /* ruler lines show as a row whose mean vertical gradient (over the cloudy part of the picture) stands out from the rows around it */
 { const rg = new Float32Array(H); for (let py = 1; py < H - 1; py++) { let a = 0; for (let px = 0; px < W; px++) a += Math.abs(img[(py + 1) * W + px] - img[(py - 1) * W + px]) / 2; rg[py] = a / W; } globalThis.SPIKE = 0; for (let py = 6; py < H - 6; py++) { let b = 0; for (let k = -5; k <= 5; k++) if (k) b += rg[py + k]; b /= 10; const r = (rg[py] - b) / (b + 0.002); if (r > globalThis.SPIKE) globalThis.SPIKE = r; } }
 for (let py = 1; py < H - 1; py++) { let run = 0; for (let px = 0; px < W; px++) { const g = Math.abs(img[(py + 1) * W + px] - img[(py - 1) * W + px]) / 2, g2 = px ? Math.abs(img[(py + 1) * W + px - 1] - img[(py - 1) * W + px - 1]) / 2 : g; if (g > TH && Math.abs(g - g2) < g * 0.25) { run++; if (run > best) { best = run; at = `row ${py}, x ${px - run + 1}..${px}`; } } else run = 0; } }
 const px60 = best * (1280 / W); /* the picture is 4x narrower than the 1280 px view */
 let mean = 0; for (const v of img) mean += v; mean /= img.length;
 const ok = px60 < 60 && globalThis.SPIKE < 1.5;
 if (!ok) bad++;
 console.log(`${ok ? 'ok  ' : 'FAIL'} ${OLD ? 'old' : 'new'} ${name}: longest straight horizontal edge ${best} samples = ${px60.toFixed(0)} px at 1280 wide (${at}), row spike ${globalThis.SPIKE.toFixed(2)}, mean cloud ${mean.toFixed(3)}`);
}
/* the step between two neighbouring samples along one ray (the froxel's 1 sample, ~8 m near .. 300 m far): the density of the band at the nominal 100 m grid, worst relative step */
{ let worst = 0; for (let i = 0; i < 4000; i++) { const x = (i * 37.7) % 9000 - 4500, z = (i * 91.3) % 9000 - 4500; let prev = null; for (let y = c0 - 400; y < c1 + 400; y += 20) { const [b0, b1] = boundsAt(D, x, z, c0, c1, 0, OLD), t = cl((y - b0) / (b1 - b0), 0, 1), v = 4 * t * (1 - t) * coverAt(D, x, z); if (prev !== null) worst = Math.max(worst, Math.abs(v - prev)); prev = v; } }
 console.log(`${worst < 0.3 ? 'ok  ' : 'FAIL'} density step between samples 20 m apart in a column: at most ${worst.toFixed(3)} of full (profile 0..1)`); if (worst >= 0.3) bad++; }
/* the amount of cloud: the cover-weighted column optical thickness (integral of the profile, 2/3 of the thickness) against the flat band, over a 12 km patch with the camera target at the land's mean height */
{ let flat = 0, wavy = 0, n = 0, mv = 0; const pts = []; for (let i = 0; i < 1500; i++) { const x = ((i * 137.3) % 12000) - 6000, z = ((i * 71.7) % 12000) - 6000; pts.push([x, z, lowp(x, z)]); mv += pts[pts.length - 1][2]; } mv /= pts.length;
 for (const [x, z, l] of pts) { const c = coverAt(D, x, z), [f0, f1] = boundsAt(D, x, z, c0, c1, 0, true), [w0, w1] = boundsAt(D, x, z, c0, c1, l - mv); flat += c * (f1 - f0); wavy += c * (w1 - w0); n++; }
 const r = wavy / flat; console.log(`${Math.abs(r - 1) < 0.1 ? 'ok  ' : 'FAIL'} mean cloud amount (cover x band thickness) new / old = ${r.toFixed(3)} (limit 0.9 .. 1.1)`); if (Math.abs(r - 1) >= 0.1) bad++; }
if (bad) { console.error('cloud-edge-check: ' + bad + ' failure(s)'); process.exit(1); }
console.log('cloud-edge-check: ok');
