/* node tools/graph/fog-weight-check.mjs : the weight of a fog segment (medium.wgsl.js sampleMediumDistance + getMediumSegmentWeight) in float32 over a million random segments.
   The weight times the throughput must stay bounded (<= 1/min albedo on the path's own scale); a spike there is a white dot. Every op is rounded to f32 as the shader does. */
const f = Math.fround, E = Infinity;
const exp = x => f(Math.exp(f(x))), log = x => f(Math.log(f(x)));
const fogE = x => (Math.abs(x) < 1e-3 ? f(1 - f(x * f(0.5 - f(x / 6)))) : f(f(1 - exp(-x)) / x));
let s = 12345; const rnd = () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
const FAR = 1e30;
function mk() {
 const mxOn = rnd() < 0.7, mxv = [0.00847, 0.0088, 0.0094].map(v => f(v * (0.5 + rnd())));
 const pocket = rnd() < 0.5 ? [0.004, 0.0042, 0.0046].map(v => f(v * rnd() * 2)) : [0, 0, 0];
 const hk = f((0.7 / 120 * 0.4) * (rnd() < 0.2 ? 0 : 0.2 + rnd() * 3)), dy = f(rnd() * 2 - 1);
 const oy = f(800 + rnd() * 1500), hy = 1000, hs = exp(Math.max(-60, Math.min(60, -hk * (oy - hy)))), hb = f(hk * dy);
 const mx = mxOn ? mxv : [0, 0, 0], ext = mx.map((v, i) => f(v + pocket[i]));
 const alb = ext.map((e, i) => (e > 0 ? f(f(0.995 * mx[i] + 0.9 * pocket[i]) / e) : 0.9));
 let mta = 0, mtb = -1;
 if (mxOn) { if (Math.abs(dy) < 1e-6) { if (oy >= 1000 && oy <= 1500) mtb = 20000; } else { const a = (1000 - oy) / dy, b = (1500 - oy) / dy; mta = Math.max(Math.min(a, b), 0); mtb = Math.min(Math.max(a, b), 20000); } mta = f(mta); mtb = f(mtb); }
 return { ext, mx, alb, hs, hb, mta, mtb };
}
const FIX = process.argv[3] !== 'old';
const depth = (m, d0) => m.ext.map((e, c) => { const d = FIX && m.hb < 0 ? Math.min(d0, f(-60 / m.hb)) : d0; const ao = f(Math.max(e - m.mx[c], 0) * m.hs); let v = f(ao * f(d * fogE(f(m.hb * d)))); const t1 = Math.min(d, m.mtb); if (t1 > m.mta) v = f(v + f(f(m.mx[c] * m.hs) * f(f(t1 * fogE(f(m.hb * t1))) - f(m.mta * fogE(f(m.hb * m.mta)))))); return v; });
const dens = (m, d) => m.ext.map((e, c) => f(f(Math.max(e - m.mx[c], 0) + (d >= m.mta && d <= m.mtb ? m.mx[c] : 0)) * f(m.hs * exp(-m.hb * d))));
function sample(m, pdf, u) {
 const ch = u[0] < pdf[0] ? 0 : u[0] < pdf[0] + pdf[1] ? 1 : 2, e = m.ext[ch]; if (e <= 0) return FAR;
 const ao = f(Math.max(e - m.mx[ch], 0) * m.hs), am = m.mtb > m.mta ? f(m.mx[ch] * m.hs) : 0, dp = f(-log(1 - u[1]));
 let y = f(dp / Math.max(ao, 1e-30));
 if (am > 0) { const fa = f(m.mta * fogE(f(m.hb * m.mta))), fb = f(m.mtb * fogE(f(m.hb * m.mtb)));
  if (dp < ao * fa) y = f(dp / ao); else if (dp < (ao + am) * fb - am * fa) y = f(f(dp + am * fa) / f(ao + am)); else if (ao > 0) y = f(f(dp - am * f(fb - fa)) / ao); else return FAR; }
 else if (ao <= 0) return FAR;
 const x = f(y * m.hb); if (x >= 1) return FAR;
 return f(y * (Math.abs(x) < 1e-3 ? f(1 + x * f(0.5 + x / 3)) : f(-log(1 - x) / x)));
}
const chPdf = (t, a) => { const w = t.map((v, i) => Math.abs(v * a[i])), sm = w[0] + w[1] + w[2]; return sm > 0 ? w.map(v => v / sm) : [1 / 3, 1 / 3, 1 / 3]; };
let nan = 0, worst = 0, worstW = 0, n = 0, zero = 0, info = null; const N = +process.argv[2] || 1e6;
for (let i = 0; i < N; i++) {
 const m = mk(), thr = [0, 0, 0].map(() => f(Math.pow(10, -3 * rnd()))), pdf = chPdf(thr, m.alb);
 const sd = sample(m, pdf, [rnd(), Math.min(rnd(), 1 - 1e-7)]), surf = rnd() < 0.5 ? FAR : f(rnd() * 5000);
 const scattered = sd < surf, seg = scattered ? sd : surf, dep = depth(m, seg), T = dep.map(v => exp(-v)), d = scattered ? dens(m, seg) : [1, 1, 1];
 const dpdf = T.map((t, c) => (scattered ? d[c] * t : t)); const D = pdf[0] * dpdf[0] + pdf[1] * dpdf[1] + pdf[2] * dpdf[2];
 if (T.some(Number.isNaN) || Number.isNaN(D)) { nan++; continue; }
 if (!(D > 0)) { zero++; continue; }
 const w = T.map((t, c) => f((scattered ? f(m.alb[c] * d[c] * t) : t) / D)), prod = w.map((v, c) => v * thr[c] / Math.max(...thr));
 n++; const pm = Math.max(...prod); if (!(pm <= 1e30)) { worst = Infinity; } if (pm > worst) { worst = pm; info = { thr, seg, scattered, m, w, D }; } if (Math.max(...w) > worstW) worstW = Math.max(...w);
}
console.log(`samples ${n} (pdf zero ${zero}, NaN ${nan}), worst weight x throughput / max throughput ${worst.toFixed(3)}, worst plain weight ${worstW.toExponential(2)}`);
if (worst > 3 || nan) { console.log(JSON.stringify(info)); process.exit(1); }
