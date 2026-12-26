/* One macro chunk into caller arrays (chunks.js fillChunk, chunkWorker.js). Pure: no three.js, no DOM, so a worker can run it.
   E = { S: sampler, grid, world: { wx, wz, L0 }, lyr: MF.lyr, Ht }. Ht is the editable window ground (main thread only): without it a chunk must stay clear of the window (inWindow). */
import { AB, bandMacro, apronH, APRON } from './apron.js';
import { buildChunkG, NC } from './chunkgrid.js';
import { COARSE } from './sample.js';
import { N, HALF, CELL } from './height.js';
import { lakeSurf, lakeIce, bankLimit } from './lakeSurf.js';
import LOOK from './presets/look.json' with { type: 'json' };

const ICE = LOOK.ice;
/* lakes (grid.lakes and grid.lakeId per cell, water grid 0 inside lakes and on rivers): the lake level under (x, z), or null; river cells by the outlet stay at their own height */
export function lakeLevel(E, x, z) {
 const w = E.world;
 const gx = x + w.wx;
 const gz = z + w.wz;
 if (E.S.water(x, z) > 0.5) return null;
 const id = E.grid.lakeId;
 const u = Math.min(Math.max((gx + HALF) / CELL, 0), N - 1.001);
 const v = Math.min(Math.max((gz + HALF) / CELL, 0), N - 1.001);
 const c = (v | 0) * N + (u | 0);
 const l = Math.max(id[c], id[c + 1], id[c + N], id[c + N + 1]);
 return l >= 0 ? E.grid.lakes[l].level - w.L0 : null;
}
/* does the chunk read the window ground? Its samples reach c + 24 m (layer slope) past its edge */
export const inWindow = c => {
 const p = c.size / 32 + EDGE_BAND + 30;
 return c.x0 - p < 450 && c.x0 + c.size + p > -450 && c.z0 - p < 450 && c.z0 + c.size + p > -450;
};
/* the window's edge: outside it the macro takes the window ground's own height at the border and returns to its own over EDGE_BAND m (smoothstep), inside it rises from 3 m under the window ground
   to the window ground itself over the last EDGE_IN m. A step of a metre or more (the river bed and bank the window carves, the 3 m grid against the macro's own samples) stood there as a wall
   between the two (tools/graph/macro-window-edge-check.mjs); now both sides meet at the same height and the slope eases */
export const EDGE_BAND = 70, EDGE_IN = 12; /* the tracer's way (no apron mesh there): ramp over 70 m; Live uses the apron */
const sst = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
export const edgeGround = (Ht, x, z, m, ap, c, band = bandMacro) => {
 const d = Math.max(Math.abs(x), Math.abs(z));
 if (ap) { /* Live: the apron (apron.js) is the ground over the 20 m past the border, the macro lies under it there and 3 m under the window */
  if (d >= 450 + AB) return m;
  if (d >= 450) { const lo = band(Ht, ap, x, z, c); return Number.isFinite(lo) ? Math.min(m, lo) : m; }
  const h = Ht(x, z);
  return Number.isFinite(h) ? Math.min(m, h - 3) : m;
 }
 if (d >= 450 + EDGE_BAND) return m;
 if (d < 450 - EDGE_IN) { const h = Ht(x, z); return Number.isFinite(h) ? Math.min(m, h - 3) : m; }
 const hw = Ht(Math.max(-449.99, Math.min(449.99, x)), Math.max(-449.99, Math.min(449.99, z)));
 if (!Number.isFinite(hw)) return m;
 if (d < 450) { const u = sst(450 - EDGE_IN, 450, d), lo = Math.min(m, hw - 3); return lo + (hw - lo) * u; }
 return hw + (m - hw) * sst(450, 450 + EDGE_BAND, d);
};
/* f(x, z) worked out once per point (the very same doubles) for as long as the caller keeps it */
const once = f => {
 const A = new Map(); let lx = NaN, L = null;
 return (x, z) => {
  if (x !== lx) { L = A.get(x); if (!L) A.set(x, L = new Map()); lx = x; }
  let v = L.get(z); if (v === undefined) L.set(z, v = f(x, z));
  return v;
 };
};
/* bandMacro for one chunk's build: its 49 taps of the apron fall on the neighbouring vertices' taps, and the window's edge under them is one line; each is asked for once (the same numbers bit for bit) */
const bandOf = (Ht, M, c) => { const edge = once(Ht), A = once((x, z) => apronH(edge, M, x, z)), lo = once((x, z) => bandMacro(edge, M, x, z, c, A)); return (_, m, x, z) => lo(x, z); };
const noHt = () => { throw new Error('chunk reads the window ground without Ht'); };
/* nowin: placeholders only (the coarse cover): the window ground is taken as not there (the macro height itself) */
export function fillMacro(E, c, o, nowin) {
 const g = fillMacroG(E, c, o, nowin);
 for (;;) { const r = g.next(); if (r.done) return r.value; }
}
/* a chunk on the window ground in a worker: Ht (and the sink under a river's ribbon) live on the main thread. Which points a build asks for, and in what order, depends on the chunk alone, never on the heights, so
   askGround runs it once with a stand-in ground and keeps the points { hp, sp } (x, z pairs), giveGround (main thread) reads them, and fillGround builds the chunk from the answers in the same order: the same numbers bit for bit */
const asked = (E, c, Ht, sink, o) => { const s = APRON.sink; APRON.sink = sink; try { return fillMacro({ ...E, Ht, apron: true }, c, o); } finally { APRON.sink = s; } };
export function askGround(E, c, o, sink) {
 const h = [], s = [];
 asked(E, c, (x, z) => (h.push(x, z), 0), sink ? (x, z) => (s.push(x, z), 0) : null, o);
 return { hp: Float64Array.from(h), sp: Float64Array.from(s) };
}
export function giveGround({ hp, sp }, Ht, sink) {
 const read = (P, f) => { const v = new Float64Array(P.length / 2); for (let i = 0; i < v.length; i++) v[i] = f(P[2 * i], P[2 * i + 1]); return v; };
 return { hv: read(hp, Ht), sv: read(sp, (x, z) => sink?.(x, z) ?? 0) };
}
export function fillGround(E, c, o, { hv, sv }) {
 let i = 0, j = 0;
 const r = asked(E, c, () => hv[i++], sv.length ? () => sv[j++] : null, o);
 if (i !== hv.length || j !== sv.length) throw new Error('chunk ' + c.k + ': the window ground was asked for ' + i + ' of ' + hv.length + ' heights');
 return r;
}
/* as fillMacro, a generator that yields between rows (for a caller that builds a few ms at a time); fillMacro drives it to the end, so the result is the same bit for bit */
export function* fillMacroG(E, c, o, nowin) {
 const { S } = E, dtl = c.size <= 640, dres = c.size / 32, wide = dres > 30, hw = dres * .35;
 const Ht = nowin ? () => Infinity : E.Ht || noHt, ap = E.apron && !nowin ? S.M : null, cell = c.size / 32, band = ap ? bandOf(Ht, ap, cell) : undefined;
 const own = (x, z) => {
  const m = wide ? (S.Mc(x - hw, z - hw) + S.Mc(x + hw, z - hw) + S.Mc(x - hw, z + hw) + S.Mc(x + hw, z + hw)) * .25 /* cells of 39 m (3-5 km away): the mean over the cell. One point per 39 m of a blunt summit block 60 m wide drew a row of black saw teeth on the skyline */
   : dres > COARSE ? S.Mc(x, z) : S.M(x, z); /* cells of 6.5 m and more read the low-passed grid (no top, side, top, side on a one-cell crest) */
  const d = Math.max(Math.abs(x), Math.abs(z));
  /* under the window the macro lies 3 m below the window ground, so depth hides it: no discard (a discarded macro fragment left a sky-coloured hole over window crests) */
  if (d < 450) return m;
  const ls = lakeSurf(E, x, z, m);
  if (ls !== m) return ls;
  /* near chunks (<= 160 m): 5 m rock detail on steep faces, faded in over 450-520 m so it meets the window edge */
  return dtl ? bankLimit(E, x, z, m, S.top(x, z, dres)) : m;
 };
 const Mice = (x, z) => edgeGround(Ht, x, z, (Mice.raw = own(x, z)), ap, cell, band);
 /* Live's strip: the vertices under it are sunk out of sight, and normals taken from the sunk heights lit the first cells past it as a wall that is not there. The normals read the ground's own heights */
 if (ap) Mice.nor = own;
 Mice.base = (x, z) => {
  const m = S.M(x, z), d = Math.max(Math.abs(x), Math.abs(z));
  if (d < 450) return edgeGround(Ht, x, z, m, ap, cell, band);
  return edgeGround(Ht, x, z, lakeSurf(E, x, z, m), ap, cell, band);
 };
 const r = yield* buildChunkG(Mice, E.lyr, c.x0, c.z0, c.size, o);
 const { pos, col } = o;
 for (let p = 0; p < NC * NC; p++) {
  if (p % NC === 0) yield;
  const x = pos[p * 3];
  const z = pos[p * 3 + 2];
  if (Math.max(Math.abs(x), Math.abs(z)) < 450) continue;
  const ik = lakeIce(E, x, z, () => (dres > COARSE ? S.Mc(x, z) : S.M(x, z)));
  if (ik > 0) for (let i = 0; i < 3; i++) col[p * 3 + i] += (ICE[i] - col[p * 3 + i]) * ik;
  else if (S.flow(x, z) >= 400) for (let i = 0; i < 3; i++) col[p * 3 + i] *= LOOK.river;
 }
 return r;
}
