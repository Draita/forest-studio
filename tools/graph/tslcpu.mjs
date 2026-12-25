/* A numeric stand-in for three.js TSL: the node functions the macro ground shader uses (chunks.js groundNodes, riverPaint.js, farShadow.js), evaluated on the CPU over blocks of pixels, so a check or a picture runs the
   shader's own source and not a copy of its formulas. No GPU, no browser.
   Three lanes per pixel (the pixel, its right and its lower neighbour) give dFdx / dFdy and the texture footprint: reads are trilinear and anisotropic as on the card. If() branches are evaluated and selected (no gating).
   Not modelled: bumpMap (three's BumpMapNode shifts only texture uvs, so noise heights add nothing; aerialGround.mjs has it for the rock photo), nor anything a stub in the caller leaves out.
   mxNoise is a CPU twin of three.js' mx_perlin_noise_float (src/nodes/materialx/MaterialXNoise.js, MIT, Copyright (c) 2010-2026 three.js authors), itself converted from MaterialX (Apache-2.0, Copyright Contributors to the
   MaterialX Project), which takes its hash from Bob Jenkins' public domain lookup3. */
import * as T3 from 'three';
const rot = (x, k) => (x << k) | (x >>> (32 - k));
const hash = (x, y, z) => {
 let a = (0xdeadbeef + 12 + 13 + x) | 0, b = (0xdeadbeef + 12 + 13 + y) | 0, c = (0xdeadbeef + 12 + 13 + z) | 0;
 c ^= b; c = (c - rot(b, 14)) | 0; a ^= c; a = (a - rot(c, 11)) | 0; b ^= a; b = (b - rot(a, 25)) | 0; c ^= b; c = (c - rot(b, 16)) | 0; a ^= c; a = (a - rot(c, 4)) | 0; b ^= a; b = (b - rot(a, 14)) | 0; c ^= b; c = (c - rot(b, 24)) | 0;
 return c;
};
const grad = (h, x, y, z) => { h &= 15; const u = h < 8 ? x : y, v = h < 4 ? y : h === 12 || h === 14 ? x : z; return (h & 1 ? -u : u) + (h & 2 ? -v : v); };
const fade = t => t * t * t * (t * (t * 6 - 15) + 10);
export const mxNoise = (x, y, z) => {
 const X = Math.floor(x), Y = Math.floor(y), Z = Math.floor(z), a = x - X, b = y - Y, c = z - Z, u = fade(a), v = fade(b), w = fade(c), s = 1 - u;
 const e = (j, k) => s * grad(hash(X, Y + j, Z + k), a, b - j, c - k) + u * grad(hash(X + 1, Y + j, Z + k), a - 1, b - j, c - k);
 return 0.982 * ((1 - w) * ((1 - v) * e(0, 0) + v * e(1, 0)) + w * ((1 - v) * e(0, 1) + v * e(1, 1)));
};
const worley2 = (x, y) => { // jittered cells (mx_cell_noise_vec3 replaced by the same hash family): the statistics of mx_worley_noise_vec2, not its exact points
 const X = Math.floor(x), Y = Math.floor(y); let d1 = 1e9, d2 = 1e9;
 for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) { const h = hash(X + i, Y + j, 0) >>> 0, g = hash(X + i, Y + j, 1) >>> 0, d = Math.hypot(X + i + h / 4294967296 - x, Y + j + g / 4294967296 - y); if (d < d1) (d2 = d1), (d1 = d); else if (d < d2) d2 = d; }
 return [d1, d2];
};
const COMP = { x: 0, y: 1, z: 2, w: 3, r: 0, g: 1, b: 2, a: 3 };
const RAW = Symbol('raw');
let gate = [], ID = 0;
const isN = v => v != null && (typeof v === 'object' || typeof v === 'function') && v[RAW] !== undefined;
const raw = v => { if (isN(v)) { const r = v[RAW]; return r.cur ?? r; } if (typeof v === 'number') return { id: ID++, op: 'const', v: [v], n: 1, a: [] }; if (typeof v === 'boolean') return raw(+v); const c = comps(v); if (c) return { id: ID++, op: 'const', v: c, n: c.length, a: [] }; throw new Error('tslcpu: not a node: ' + v); };
const comps = v => (v?.isColor ? [v.r, v.g, v.b] : v?.isVector2 ? [v.x, v.y] : v?.isVector3 ? [v.x, v.y, v.z] : v?.isVector4 ? [v.x, v.y, v.z, v.w] : Array.isArray(v) ? v : null);
const mk = (op, a, n, x = {}) => { const r = { id: ID++, op, a: a.map(raw), ...x }; r.n = n ?? Math.max(...r.a.map(q => q.n)); return wrap(r); };
const F1 = { abs: Math.abs, sin: Math.sin, cos: Math.cos, floor: Math.floor, fract: v => v - Math.floor(v), sign: Math.sign, sqrt: Math.sqrt, exp: Math.exp, exp2: v => 2 ** v, log2: Math.log2, negate: v => -v, oneMinus: v => 1 - v, not: v => (v ? 0 : 1), toFloat: v => v, tan: Math.tan, acos: Math.acos };
const F2 = { add: (a, b) => a + b, sub: (a, b) => a - b, mul: (a, b) => a * b, div: (a, b) => a / b, max: (a, b) => (a > b ? a : b), min: (a, b) => (a < b ? a : b), pow: Math.pow, mod: (a, b) => a - b * Math.floor(a / b), step: (a, b) => (b < a ? 0 : 1), atan: Math.atan2,
 lessThan: (a, b) => +(a < b), greaterThan: (a, b) => +(a > b), lessThanEqual: (a, b) => +(a <= b), greaterThanEqual: (a, b) => +(a >= b), equal: (a, b) => +(a === b), and: (a, b) => +(!!a && !!b), or: (a, b) => +(!!a || !!b) };
const F3 = { mix: (a, b, t) => a + (b - a) * t, smoothstep: (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); }, clamp: (x, a, b) => Math.min(b, Math.max(a, x)), select: (c, a, b) => (c ? a : b) };
const fns = {};
for (const k in F1) fns[k] = a => mk('f1', [a], undefined, { k });
for (const k in F2) fns[k] = (a, ...r) => r.reduce((p, b) => mk('f2', [p, b], undefined, { k }), a);
fns.mix = (a, b, t) => mk('f3', [a, b, t], undefined, { k: 'mix' });
fns.smoothstep = (a, b, x) => mk('f3', [a, b, x], undefined, { k: 'smoothstep' });
fns.clamp = (x, a = 0, b = 1) => mk('f3', [x, a, b], undefined, { k: 'clamp' });
fns.select = (c, a, b) => mk('f3', [c, a, b], undefined, { k: 'select' });
fns.dot = (a, b) => mk('dot', [a, b], 1);
fns.length = a => mk('len', [a], 1);
fns.normalize = a => mk('norm', [a]);
fns.cross = (a, b) => mk('cross', [a, b], 3);
fns.dFdx = a => mk('dd', [a], undefined, { l: 1 });
fns.dFdy = a => mk('dd', [a], undefined, { l: 2 });
fns.fwidth = a => fns.abs(fns.dFdx(a)).add(fns.abs(fns.dFdy(a)));
fns.mx_noise_float = (p, amp = 1, piv = 0) => { const q = mk('noise', [p], 1); return amp === 1 && piv === 0 ? q : q.mul(amp).add(piv); };
fns.mx_worley_noise_float = p => mk('worley', [p], 1);
fns.mx_worley_noise_vec2 = p => mk('worley', [p], 2);
const join = n => (...a) => (a.length === 0 ? mk('join', Array(n).fill(0), n) : a.length === 1 && raw(a[0]).n === 1 ? mk('join', Array(n).fill(a[0]), n) : mk('join', a, n));
fns.vec2 = join(2); fns.vec3 = join(3); fns.vec4 = join(4);
fns.float = a => mk('join', [a], 1);
fns.uniform = v => { if (isN(v)) { const k = raw(v).a.map(q => q.v[0]); v = k.length === 2 ? new T3.Vector2(...k) : new T3.Vector3(...k); } const r = { id: ID++, op: 'uni', a: [], value: v }; Object.defineProperty(r, 'n', { get: () => comps(r.value)?.length ?? 1 }); return wrap(r); };
fns.texture = (T, uv, level) => (isN(T) ? T.sample(uv) : mk('tex', uv === undefined ? [[0, 0]] : level === undefined ? [uv] : [uv, level], 4, { T, lv: level !== undefined }));
fns.If = (c, f) => { gate.push(raw(c)); f(); gate.pop(); let not = fns.not(c); const o = { ElseIf: (d, g) => { gate.push(raw(not.and(d))); g(); gate.pop(); not = not.and(fns.not(d)); return o; }, Else: g => { gate.push(raw(not)); g(); gate.pop(); return o; } }; return o; };
fns.Fn = f => { const g = (...a) => f(a.length === 1 && !isN(a[0]) && typeof a[0] === 'object' ? a[0] : a); return g; };
const gated = (v, old) => (gate.length ? fns.select(wrap(gate.reduce((p, c) => raw(wrap(p).and(wrap(c))))), wrap(v), wrap(old)) : wrap(v));
const wrap = r => new Proxy(function () {}, {
 get(_, p, self) {
  if (p === RAW) return r;
  if (typeof p === 'symbol') return p === Symbol.toPrimitive ? () => NaN : undefined;
  if (p === 'value') return r.value;
  if (p === 'then') return undefined;
  if (p.length <= 4 && [...p].every(c => c in COMP)) return new Proxy(function () {}, { get: (_, q) => { const now = () => ({ id: ID++, op: 'swz', a: [r.cur ?? r], ix: [...p].map(c => COMP[c]), n: p.length }); if (q === RAW) return r.op === 'var' ? now() : (r['s_' + p] ??= now()); if (q === 'assign') return v => { const o = r.cur, parts = Array.from({ length: o.n }, (_, i) => { const k = [...p].findIndex(c => COMP[c] === i); return k < 0 ? wrap({ id: ID++, op: 'swz', a: [o], ix: [i], n: 1 }) : wrap({ id: ID++, op: 'swz', a: [raw(v)], ix: [k], n: 1 }); }); r.cur = raw(gated(raw(join(o.n)(...parts)), o)); }; return wrap(r.op === 'var' ? now() : (r['s_' + p] ??= now()))[q]; } });
  if (p === 'toVar') return () => wrap({ id: ID++, op: 'var', n: r.n, a: [], cur: r.cur ?? r });
  if (p === 'assign') return v => { r.cur = raw(gated(raw(v), r.cur)); return self; };
  if (p.endsWith('Assign')) return v => self.assign(fns[p.slice(0, -6)](wrap(r.cur), v));
  if (p === 'onRenderUpdate' || p === 'onObjectUpdate' || p === 'setGroup') return () => self;
  if (p === 'sample') return uv => mk('tex', [uv], 4, { T: r.T });
  if (p === 'level') return l => mk('tex', [wrap(r.a[0]), l], 4, { T: r.T, lv: true });
  if (p === 'grad') return (dx, dy) => mk('tex', [wrap(r.a[0]), dx, dy], 4, { T: r.T, gr: true });
  if (p in fns) return (...a) => fns[p](self, ...a);
  return undefined;
 },
 set(_, p, v) { if (p === 'value') { r.value = v; return true; } return false; },
});
export const input = (name, n) => wrap({ id: ID++, op: 'in', name, n, a: [] });
export const tsl = fns;
/* ---- textures: a Float32 mip pyramid of a DataTexture's level 0 (bytes / 255, half floats decoded), trilinear with up to `anisotropy` taps along the long axis of the footprint */
const pyr = new WeakMap();
const mips = T => {
 let m = pyr.get(T); if (m) return m;
 const { width: w, height: h, data } = T.image, half = data instanceof Uint16Array, by = data instanceof Uint8Array, C = data.length / (w * h), a = new Float32Array(data.length);
 for (let i = 0; i < a.length; i++) a[i] = half ? T3.DataUtils.fromHalfFloat(data[i]) : by ? data[i] / 255 : data[i];
 m = [{ w, h, a, C }];
 if (T.generateMipmaps) for (let p = m[0]; p.w > 1 || p.h > 1; p = m.at(-1)) {
  const W = Math.max(1, p.w >> 1), H = Math.max(1, p.h >> 1), b = new Float32Array(W * H * C);
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) { const i0 = Math.min(p.w - 1, i * 2), i1 = Math.min(p.w - 1, i * 2 + 1), j0 = Math.min(p.h - 1, j * 2) * p.w, j1 = Math.min(p.h - 1, j * 2 + 1) * p.w; for (let c = 0; c < C; c++) b[(j * W + i) * C + c] = (p.a[(j0 + i0) * C + c] + p.a[(j0 + i1) * C + c] + p.a[(j1 + i0) * C + c] + p.a[(j1 + i1) * C + c]) / 4; }
  m.push({ w: W, h: H, a: b, C });
 }
 pyr.set(T, m);
 return m;
};
export const texDirty = T => pyr.delete(T);
const REP = T3.RepeatWrapping, wrap01 = v => v - Math.floor(v);
const bil = (m, u, v, o, k) => { const x = Math.min(m.w - 1, Math.max(0, u * m.w - 0.5)), y = Math.min(m.h - 1, Math.max(0, v * m.h - 0.5)), i = Math.min(m.w - 2, x | 0), j = Math.min(m.h - 2, y | 0), a = m.w > 1 ? x - i : 0, b = m.h > 1 ? y - j : 0, p = (Math.max(0, j) * m.w + Math.max(0, i)) * m.C, q = m.w > 1 ? m.C : 0, r = m.h > 1 ? m.w * m.C : 0; for (let c = 0; c < m.C; c++) o[c] += k * ((m.a[p + c] * (1 - a) + m.a[p + q + c] * a) * (1 - b) + (m.a[p + r + c] * (1 - a) + m.a[p + r + q + c] * a) * b); };
const tri0 = (M, l, u, v, o, k) => { l = Math.min(M.length - 1, Math.max(0, l)); const i = Math.floor(l), f = l - i; bil(M[i], u, v, o, k * (1 - f)); if (f > 0) bil(M[i + 1], u, v, o, k * f); };
/* ---- evaluation: outs = { name: node }, ins = { name: [Float64Array(3 B) per component] }; lanes laid out B pixels, B right neighbours, B lower neighbours */
export function compile(outs) {
 const order = [], seen = new Map(), visit = r => { const st = [[r, 0]]; while (st.length) { const t = st.at(-1), [q, i] = t; if (i === 0 && seen.has(q)) { st.pop(); continue; } if (i < q.a.length) { t[1]++; if (!seen.has(q.a[i])) st.push([q.a[i], 0]); } else { st.pop(); if (!seen.has(q)) { seen.set(q, order.length); order.push(q); } } } };
 const names = Object.keys(outs), O = names.map(k => raw(outs[k]));
 O.forEach(visit);
 const last = new Int32Array(order.length); order.forEach((q, i) => q.a.forEach(p => (last[seen.get(p)] = i))); O.forEach(q => (last[seen.get(q)] = 1e9));
 const free = order.map(() => []); last.forEach((l, i) => l < 1e9 && free[l].push(i));
 /* swizzles and joins alias their sources' buffers, so those are never given back */
 const alias = []; order.forEach(q => { if (q.op === 'swz' || q.op === 'join') q.a.forEach(p => (alias[seen.get(p)] = true)); });
 return Object.assign((ins, B) => {
  const L = 3 * B, pool = [], get = () => pool.pop() ?? new Float64Array(L), V = new Array(order.length);
  for (let id = 0; id < order.length; id++) {
   const q = order[id], A = q.a.map(p => V[seen.get(p)]), c = (k, i) => A[k][A[k].length === 1 ? 0 : i], R = [];
   if (q.op === 'in') { V[id] = ins[q.name]; continue; }
   if (q.op === 'swz') { V[id] = q.ix.map(i => c(0, i)); }
   else if (q.op === 'join') { for (let k = 0; k < A.length; k++) for (const v of A[k]) R.push(v); V[id] = R.slice(0, q.n); }
   else {
    const nn = q.op === 'dot' || q.op === 'len' || q.op === 'noise' ? 1 : q.n;
    for (let i = 0; i < nn; i++) R.push(get());
    switch (q.op) {
     case 'const': for (let i = 0; i < nn; i++) R[i].fill(q.v[i]); break;
     case 'uni': { const v = typeof q.value === 'number' ? [q.value] : comps(q.value); if (!v) throw new Error('uniform value'); for (let i = 0; i < nn; i++) R[i].fill(v[i]); break; }
     case 'f1': { for (let i = 0; i < nn; i++) K1[q.k](A[0][i], R[i], L); break; }
     case 'f2': { for (let i = 0; i < nn; i++) K2[q.k](c(0, i), c(1, i), R[i], L); break; }
     case 'f3': { for (let i = 0; i < nn; i++) K3[q.k](c(0, i), c(1, i), c(2, i), R[i], L); break; }
     case 'dot': case 'len': { const o = R[0], a = A[0], b = A[1] ?? A[0], n = a.length; for (let e = 0; e < L; e++) { let s = 0; for (let i = 0; i < n; i++) s += a[i][e] * b[i][e]; o[e] = q.op === 'len' ? Math.sqrt(s) : s; } break; }
     case 'norm': { const a = A[0]; for (let e = 0; e < L; e++) { let s = 0; for (const v of a) s += v[e] * v[e]; s = 1 / (Math.sqrt(s) || 1e-9); for (let i = 0; i < nn; i++) R[i][e] = a[i][e] * s; } break; }
     case 'cross': { const [a, b] = A; for (let e = 0; e < L; e++) for (let i = 0; i < 3; i++) R[i][e] = a[(i + 1) % 3][e] * b[(i + 2) % 3][e] - a[(i + 2) % 3][e] * b[(i + 1) % 3][e]; break; }
     case 'dd': { for (let i = 0; i < nn; i++) for (let e = 0; e < B; e++) R[i][e] = R[i][e + B] = R[i][e + 2 * B] = A[0][i][e + q.l * B] - A[0][i][e]; break; }
     case 'noise': { const [x, y, z] = A[0], o = R[0]; if (!z) throw new Error('2D noise'); for (let e = 0; e < L; e++) o[e] = mxNoise(x[e], y[e], z[e]); break; }
     case 'worley': { const [x, y] = A[0]; for (let e = 0; e < L; e++) { const d = worley2(x[e], y[e]); for (let i = 0; i < nn; i++) R[i][e] = d[i]; } break; }
     case 'tex': {
      if (!q.T.image?.data) { const k = q.T.stub ?? [0.5, 0.5, 0.5, 1]; for (let i = 0; i < 4; i++) R[i].fill(k[i]); break; }
      const rep = q.T.wrapS === REP, tri = rep ? (M, l, u, v, o, k) => tri0(M, l, wrap01(u), wrap01(v), o, k) : tri0; /* a repeating photo: only the half texel at its rim is not blended round */
      const M = mips(q.T), [u, v] = A[0], o = [0, 0, 0, 0], w = M[0].w, h = M[0].h, an = q.T.anisotropy ?? 1;
      for (let e = 0; e < L; e++) {
       o.fill(0);
       if (q.lv) tri(M, A[1][0][e], u[e], v[e], o, 1);
       else if (M.length === 1) bil(M[0], u[e], v[e], o, 1);
       else {
        const b = e % B, X = q.gr ? [A[1][0][e] * w, A[1][1][e] * h] : [(u[b + B] - u[b]) * w, (v[b + B] - v[b]) * h], Y = q.gr ? [A[2][0][e] * w, A[2][1][e] * h] : [(u[b + 2 * B] - u[b]) * w, (v[b + 2 * B] - v[b]) * h];
        const lx = Math.hypot(...X), ly = Math.hypot(...Y), mj = Math.max(lx, ly, 1e-6), mn = Math.max(Math.min(lx, ly), 1e-6), n = Math.min(an, Math.ceil(mj / mn)), l = Math.log2(Math.max(mj / n, mn, 1e-6)), D = lx > ly ? X : Y;
        for (let k = 0; k < n; k++) { const t = (k + 0.5) / n - 0.5; tri(M, l, u[e] + D[0] * t / w, v[e] + D[1] * t / h, o, 1 / n); }
       }
       for (let i = 0; i < 4; i++) R[i][e] = o[i];
      }
      break;
     }
     default: throw new Error('tslcpu: op ' + q.op);
    }
    V[id] = R; R.own = true;
   }
   for (const f of free[id]) if (V[f].own && !alias[f]) pool.push(...V[f]);
  }
  const res = {}; names.forEach((k, i) => (res[k] = V[seen.get(O[i])])); return res;
 }, { size: order.length, ops: order });
}
const gen = (n, f) => new Function('f', n === 1 ? 'return (a,o,L)=>{for(let e=0;e<L;e++)o[e]=f(a[e]);}' : n === 2 ? 'return (a,b,o,L)=>{for(let e=0;e<L;e++)o[e]=f(a[e],b[e]);}' : 'return (a,b,c,o,L)=>{for(let e=0;e<L;e++)o[e]=f(a[e],b[e],c[e]);}')(f);
const mapK = (F, n) => Object.fromEntries(Object.entries(F).map(([k, f]) => [k, gen(n, f)]));
const K1 = mapK(F1, 1), K2 = mapK(F2, 2), K3 = mapK(F3, 3);
