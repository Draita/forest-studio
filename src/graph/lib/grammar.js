/*
 * grammar.js - split / repeat / comp shape grammar over wall rectangles (pure, no three.js).
 * Semantics after cgajs (gromgull, Apache-2.0, src/cgaprocessor.js); no PegJS parser: rules are plain JS objects.
 *
 * A scope is a rectangle { u0, u1, y0, y1 } on a wall (u along the wall from its start point, y up). Rules are looked up by name in a map:
 *   { split: 'u' | 'y', parts: [[size, ruleName], ...] }   size: 1.2 absolute metres | '~2' floating (share of what is left, weight 2) | "'0.25" relative (fraction of the scope)
 *   { repeat: 'u' | 'y', tile: 2.4, rule: 'Name' }          n = max(1, round(len / tile)) equal tiles that fill the scope exactly (cga repeat)
 *   { pick: [[weight, ruleName], ...] }                      weighted choice with ctx.rng
 *   { emit(scope, ctx) }                                     terminal: the function receives the final rectangle
 *   { nop: true }                                            leaves the scope empty
 * run(rules, name, scope, ctx) expands recursively (depth capped at 12) and returns nothing: terminals push into whatever ctx collects.
 * comp(ring) is the cga comp(f) decomposition of a CCW ring into its wall edges: [{ i, a, b, len, nx, nz, ux, uz }] (outward normal n, direction u).
 */
import { edgeDir } from './poly.js';

/* sizes -> [{ a, b, i }] along a length; absolute and relative first, floating shares what remains (min 0) */
export const splitLen = (len, parts) => {
 const sz = parts.map(([s]) => {
  if (typeof s === 'number') return { k: 'abs', v: s };
  const t = String(s);
  if (t[0] === '~') return { k: 'flo', v: parseFloat(t.slice(1)) || 1 };
  if (t[0] === "'") return { k: 'abs', v: (parseFloat(t.slice(1)) || 0) * len };
  return { k: 'abs', v: parseFloat(t) || 0 };
 });
 const fixed = sz.reduce((s, q) => s + (q.k === 'abs' ? q.v : 0), 0);
 const fl = sz.reduce((s, q) => s + (q.k === 'flo' ? q.v : 0), 0);
 const left = Math.max(0, len - fixed);
 /* when the fixed parts do not fit, scale them down so the scope is never overrun */
 const sc = fixed > len ? len / fixed : 1;
 let p = 0;
 return sz.map((q, i) => {
  const l = q.k === 'abs' ? q.v * sc : fl ? left * q.v / fl : 0;
  const o = { a: p, b: p + l, i };
  p += l;
  return o;
 });
};

export const repeatLen = (len, tile) => {
 const n = Math.max(1, Math.round(len / Math.max(1e-3, tile)));
 return { n, w: len / n };
};

const sub = (s, ax, a, b) => (ax === 'y' ? { u0: s.u0, u1: s.u1, y0: s.y0 + a, y1: s.y0 + b } : { u0: s.u0 + a, u1: s.u0 + b, y0: s.y0, y1: s.y1 });

export function run(rules, name, scope, ctx, depth = 0) {
 const r = rules[name];
 if (!r || depth > 12) return;
 if (r.nop) return;
 if (r.emit) return r.emit(scope, ctx, name);
 if (r.pick) {
  let t = 0;
  for (const [w] of r.pick) t += w;
  let x = ctx.rng() * t;
  for (const [w, n] of r.pick) {
   x -= w;
   if (x <= 0) return run(rules, n, scope, ctx, depth + 1);
  }
  return run(rules, r.pick.at(-1)[1], scope, ctx, depth + 1);
 }
 if (r.split) {
  const ax = r.split;
  const len = ax === 'y' ? scope.y1 - scope.y0 : scope.u1 - scope.u0;
  const cut = splitLen(len, r.parts);
  for (const c of cut) if (c.b - c.a > 1e-4) run(rules, r.parts[c.i][1], sub(scope, ax, c.a, c.b), ctx, depth + 1);
  return;
 }
 if (r.repeat) {
  const ax = r.repeat;
  const len = ax === 'y' ? scope.y1 - scope.y0 : scope.u1 - scope.u0;
  const { n, w } = repeatLen(len, r.tile);
  for (let k = 0; k < n; k++) run(rules, r.rule, sub(scope, ax, k * w, (k + 1) * w), { ...ctx, tileIndex: k, tileCount: n }, depth + 1);
 }
}

export const comp = ring => ring.map((a, i) => {
 const b = ring[(i + 1) % ring.length];
 const e = edgeDir(ring, i);
 return { i, a, b, len: e.len, nx: e.nx, nz: e.nz, ux: e.x, uz: e.z };
});
