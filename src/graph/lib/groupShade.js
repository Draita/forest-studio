/* groupShade.js - the array half of sinks/groupGeo.js groupVariant, without three.js, so the tree worker (treeWorker.js) can shade a grown shape too:
 *   shadeGroup(geo, p, tint, o) -> [part 0..3: { m, pos, nor, uv, col, ix, wl, nw, cardV } | null]   tint = bark tint [r, g, b] or null, o = { top } (see groupVariant)
 * groupVariant wraps the parts in BufferGeometry; the values are the ones it computed itself before.
 */
import { foliageOf } from './treeGroups.js';
import { SPECIES, speciesOf } from './species.js';
import { hfOf } from './barkTex.js';

const sst = (a, b, x) => {
 const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
 return t * t * (3 - 2 * t);
};

const WIND = 0.52; /* gen/trees.js WIND: the prevailing wind, snow plastered on the windward side of the foot */
const vh = (a, b) => {
 const q = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
 return q - Math.floor(q);
};
const vn = (a, b) => {
 const i = Math.floor(a);
 const j = Math.floor(b);
 const u = (a - i) ** 2 * (3 - 2 * (a - i));
 const v = (b - j) ** 2 * (3 - 2 * (b - j));
 return (vh(i, j) * (1 - u) + vh(i + 1, j) * u) * (1 - v) + (vh(i, j + 1) * (1 - u) + vh(i + 1, j + 1) * u) * v;
};
const hs = q => (Math.imul(q + 1, 2654435761) >>> 0) / 4294967296;
/* smooth value noise at spray scale (about 1 m): neighbouring cards of one bough share a value, so brightness, browning and snow come in units of sprays and boughs, not card by card (a cloud of separate leaves) */
const hv3 = (i, j, k) => hs(Math.imul(i, 73856093) ^ Math.imul(j, 19349663) ^ Math.imul(k, 83492791));
const coh = (x, y, z, o) => {
 x = x / 0.9 + o;
 y = y / 0.9 + o * 0.7;
 z = z / 0.9 - o;
 const i = Math.floor(x),
  j = Math.floor(y),
  k = Math.floor(z),
  u = (t => t * t * (3 - 2 * t))(x - i),
  v = (t => t * t * (3 - 2 * t))(y - j),
  w = (t => t * t * (3 - 2 * t))(z - k),
  L = (a, b, t) => a + (b - a) * t;
 return L(L(L(hv3(i, j, k), hv3(i + 1, j, k), u), L(hv3(i, j + 1, k), hv3(i + 1, j + 1, k), u), v), L(L(hv3(i, j, k + 1), hv3(i + 1, j, k + 1), u), L(hv3(i, j + 1, k + 1), hv3(i + 1, j + 1, k + 1), u), v), w);
};
/* a bough value in 0..1 spread like a hash: the noise is bell-shaped, so it is stretched, and 30 % of the card's own hash stays in */
const bough = (cx, cy, cz, q, o, s = 1.7) => Math.min(1, Math.max(0, 0.5 + (0.8 * coh(cx, cy, cz, o) + 0.2 * hs((q * 7 + o) | 0) - 0.5) * s));
const cardCols = { 6: [0, 0, 0, 1, 1, 1], 4: [0, 0, 1, 1] };

export function shadeGroup(geo, p, tint0, o = {}) {
 const snow = p.snow ?? 0.5;
 const con = foliageOf(p) === 'needle';
 const n = geo.position.length / 3;
 const part = geo.attrs.part;
 const col = new Float32Array(n * 3);
 const tint = tint0 ?? [1, 1, 1];
 const ST = tint0 ? 2.3 : 7; /* bark snow white, as gen/trees.js treeGeo ST: the scan bark's vertex colour is a multiplier on a bright map, 1 would not show */
 let top0 = o.top ?? 1;
 if (!o.top) for (let i = 0; i < n; i++) if (part[i] === 0) top0 = Math.max(top0, geo.position[3 * i + 1]);
 /* a conifer trunk is its own tree: tone +-18 %, a lichen patch or two on one side, the upper trunk of a pine ochre (Pinus sylvestris), a dark contact shade at the foot and snow plastered on
    the windward side of the lowest metre, kept off the bark's cracks (the photo's height field). All hashed from the grown shape: a seed keeps its tree, no rng */
 let tk = 0;
 if (con) for (let i = 0; i < n; i += 97) tk += geo.position[3 * i] * 7.1 + geo.position[3 * i + 1] * 3.3 + geo.position[3 * i + 2] * 11.7;
 const rk = k => hs(((tk * 1e4) | 0) + k * 7919);
 const tone = 0.82 + 0.36 * rk(1);
 const lA = rk(2) * 6.283;
 const lN = rk(3) * 50;
 const lichen = rk(4) < 0.6;
 const pine = /^Pine/.test(p.preset ?? '');
 const hf = con ? hfOf('Pine') : null;
 const cur = geo.attrs.curve;
 for (let i = 0; i < n; i++) {
  let w = snow * sst(0.2, 0.75, geo.normal[3 * i + 1]) * (part[i] === 0 ? 0.85 : 0.7);
  const c = [tint[0], tint[1], tint[2]];
  if (con && part[i] === 0) {
   for (let d = 0; d < 3; d++) c[d] *= tone;
   if (cur[i] === 0) {
    const x = geo.position[3 * i];
    const y = geo.position[3 * i + 1];
    const z = geo.position[3 * i + 2];
    const nx = geo.normal[3 * i];
    const nz = geo.normal[3 * i + 2];
    if (pine) {
     const oc = 0.85 * sst(0.45, 0.9, y / top0);
     c[0] *= 1 + 0.2 * oc;
     c[1] *= 1 + 0.01 * oc;
     c[2] *= 1 - 0.3 * oc;
    }
    const az = Math.atan2(z, x);
    const lm = lichen ? sst(0.5, 0.75, vn(y * 0.8 + lN, Math.cos(az) * 1.6 + Math.sin(az) * 1.6 + lN)) * sst(0, 0.8, Math.cos(az - lA)) * sst(0.8, 2, y) * sst(9, 5, y) : 0;
    c[0] *= 1 - 0.1 * lm;
    c[1] *= 1 + 0.28 * lm;
    c[2] *= 1 - 0.12 * lm;
    const f = 0.5 + 0.5 * sst(0.2, 1.5, y); /* contact shade: the snow and the foot's own shadow darken the lowest metre */
    for (let d = 0; d < 3; d++) c[d] *= f;
    if (hf) {
     const h = hf(geo.uv[2 * i], geo.uv[2 * i + 1] * 0.25);
     const pl = sst(0.1, 0.65, nx * Math.cos(WIND) + nz * Math.sin(WIND)) * (1 - sst(0.45, 1.15, y)) * (0.25 + 0.75 * sst(0.3, 0.65, h)) * (0.7 + 0.3 * vn(y * 6, az * 3));
     w = Math.max(w, Math.min(1, pl * Math.min(1, snow * 1.4) * 0.95));
    }
   }
  }
  for (let d = 0; d < 3; d++) col[3 * i + d] = part[i] === 0 ? c[d] * (1 - w) + ST * w : 1;
 }
 const idx = [[], [], [], []];
 const PART = [0, 1, 1, 2, 3];
 for (let k = 0; k < geo.index.length; k += 3) idx[PART[part[geo.index[k]] | 0] ?? 1].push(geo.index[k], geo.index[k + 1], geo.index[k + 2]);
 const top = top0;
 /* each part gets its own compact vertex set (the LOD, the far stand-in and the bounds read every vertex of a geometry) */
 return idx.map((I, q) => {
  const map = new Int32Array(n).fill(-1);
  let m = 0;
  for (const v of I) if (map[v] < 0) map[v] = m++;
  /* inv: the source vertex of each new one, so a copy walks this part's vertices only (not the whole tree's per attribute) */
  const inv = new Int32Array(m);
  for (let v = 0; v < n; v++) if (map[v] >= 0) inv[map[v]] = v;
  const take = (src, k) => {
   const a = new Float32Array(m * k);
   for (let j = 0; j < m; j++) for (let e = 0, o = inv[j] * k; e < k; e++) a[j * k + e] = src[o + e];
   return a;
  };
  const r = { m, pos: take(geo.position, 3), nor: take(geo.normal, 3), uv: take(geo.uv, 2), col: take(col, 3), ix: null, wl: null, nw: null, cardV: 0 };
  /* the Tree Output wind attributes ride along for sinks/windsway.js bakeTreeWind (lib/windbake.js bakeAttrs) */
  if (q === 0 && geo.attrs.pivot) r.nw = { pivot: take(geo.attrs.pivot, 3), level: take(geo.attrs.level, 1), stiffness: take(geo.attrs.stiffness, 1), phase: take(geo.attrs.phase, 1), curve: take(geo.attrs.curve, 1) };
  if (m) {
   const ix = (r.ix = new Uint32Array(I.length));
   for (let k = 0; k < I.length; k++) ix[k] = map[I[k]];
  }
  if (m && q === 0 && geo.attrs.level) {
   /* woodLOD: branch level + a per-tube hash in [0, 1) per vertex */
   const lv = take(geo.attrs.level, 1);
   const cu = take(geo.attrs.curve, 1);
   const wl = (r.wl = new Float32Array(lv.length));
   for (let i = 0; i < lv.length; i++) wl[i] = Math.min(9, Math.round(lv[i])) + hs(cu[i] | 0) * 0.999;
  }
  if (m && q === 1) r.nw = { curve: take(geo.attrs.curve, 1) }; /* the cards' own curve: windsway.js bakeCards hangs each card on that curve's wood */
  if (m && q === 1) r.cardV = shadeCards(r, con ? 6 : 4, con, snow, top, SPECIES[speciesOf(p.preset)]?.tint);
  if (m && q === 2) {
   /* snow cover: shade by facing, soft cool underside and a bright top (the path tracer reads it as albedo) */
   const N = r.nor;
   const P = r.pos;
   const c = r.col;
   for (let i = 0; i < m; i++) {
    const k = ((con ? 0.5 : 0.62) + (con ? 0.5 : 0.38) * sst(-0.5, 0.5, N[3 * i + 1])) * (0.93 + 0.07 * Math.sin(P[3 * i] * 37 + P[3 * i + 1] * 23 + P[3 * i + 2] * 29));
    const v = con ? [k * 0.93, k * 0.96, k] : [k * 0.96, k * 0.975, k];
    c[3 * i] = v[0];
    c[3 * i + 1] = v[1];
    c[3 * i + 2] = v[2];
   }
  }
  if (m && q === 3) r.col = null;
  return r;
 });
}
/* the array buffers of shadeGroup's parts, for a worker's postMessage transfer list */
export const shadeBufs = s => s.flatMap(r => (r ? [r.pos, r.nor, r.uv, r.col, r.ix, r.wl, ...Object.values(r.nw ?? {})] : [])).filter(Boolean).map(a => a.buffer);

/* the card colours of gen/trees.js treeGeo: dark inside the crown, pale at the tips, a few older sprays browner; conifer sprays of the exposed, up-facing outer crown take the dusted half of the atlas
   (frostTex: UV x halved, +.5 dusted), the share by the layer's snow. Card q = vertices q * Q .. q * Q + Q - 1 (a card's vertices are consecutive) */
/* tint: the species' "tint" (gen/trees.js TWIG tints of the broadleaf shoot sprays: cool greys darker than the fog, the crown reads as a haze, not a white smear) */
function shadeCards(r, Q, con, snow, top, tint = [0.74, 0.76, 0.86]) {
 const P = r.pos;
 const U = r.uv;
 const C = r.col;
 const NY = r.nor;
 const cnt = r.m;
 const tip = cardCols[Q];
 /* crown radius per height band: the outermost card of the band */
 const NB = 12;
 const rad = new Float32Array(NB).fill(0.2);
 const band = y => Math.min(NB - 1, Math.max(0, Math.floor((y / top) * NB)));
 for (let i = 0; i < cnt; i++) rad[band(P[3 * i + 1])] = Math.max(rad[band(P[3 * i + 1])], Math.hypot(P[3 * i], P[3 * i + 2]));
 const crownR = (x, y) => rad[band(y)] * 0.8;
 const c3 = (i, a, b, d) => ((C[3 * i] = a), (C[3 * i + 1] = b), (C[3 * i + 2] = d));
 for (let i0 = 0; i0 < cnt; i0 += Q) {
  const q = i0 / Q;
  let cx = 0;
  let cy = 0;
  let cz = 0;
  for (let e = 0; e < Q; e++) (cx += P[3 * (i0 + e)] / Q), (cy += P[3 * (i0 + e) + 1] / Q), (cz += P[3 * (i0 + e) + 2] / Q);
  const c = Math.min(1, Math.hypot(cx, cz) / crownR(cx, cy));
  if (con) {
   /* crown-rounded normals (gen/trees.js treeGeo blends .45 own + .55 outward): a card lit by its own flat normal read as one lit or dark leaf. Here .25 own (turned to the outward side) + .75 the crown's outward-and-up direction */
   const hr = Math.hypot(cx, cz) || 1,
    ox = cx / hr,
    oy = 0.3 * hr + 0.05,
    oz = cz / hr,
    ol = Math.hypot(ox, oy, oz);
   for (let e = 0; e < Q; e++) {
    const k = 3 * (i0 + e),
     sg = NY[k] * ox + NY[k + 1] * oy + NY[k + 2] * oz < 0 ? -1 : 1,
     nx = 0.25 * sg * NY[k] + (0.75 * ox) / ol,
     ny = 0.25 * sg * NY[k + 1] + (0.75 * oy) / ol,
     nz = 0.25 * sg * NY[k + 2] + (0.75 * oz) / ol,
     nl = Math.hypot(nx, ny, nz) || 1;
    (NY[k] = nx / nl), (NY[k + 1] = ny / nl), (NY[k + 2] = nz / nl);
   }
  }
  const z = con ? bough(cx, cy, cz, q, 1) : hs(q * 7 + 1);
  const br = sst(0.6, 0.3, c) * (0.3 + 0.7 * (con ? bough(cx, cy, cz, q, 9) : (z * 7.31) % 1));
  for (let e = 0; e < Q; e++) {
   const tp = tip[e];
   const v = (con ? 1.04 * (0.26 + 1.3 * c ** 1.8) : 0.32 + 1.4 * c ** 1.6) * (0.8 + 0.4 * z);
   if (!con) {
    const ny = Math.abs(NY[3 * (i0 + e) + 1]);
    const f = 1 + 0.15 * sst(0.45, 0.95, ny) * sst(0.2, 0.9, cy / top) * Math.min(1, snow * 1.4) * (0.5 + 0.5 * z);
    c3(i0 + e, tint[0] * f, tint[1] * f, tint[2] * f);
    continue;
   }
   c3(i0 + e, Math.min(1.15, v * (0.78 + 0.12 * tp + 0.5 * br)), Math.min(1.15, v * (1.18 + 0.1 * tp + 0.05 * br)), Math.min(1.15, v * (0.9 - 0.05 * tp - 0.25 * br + (z < 0.25 ? 0.1 : 0))));
  }
  if (con) {
   /* the card's up-facing exposure from its own geometry */
   const X = k => P[3 * (i0 + k)], Yv = k => P[3 * (i0 + k) + 1], Z = k => P[3 * (i0 + k) + 2];
   const a = [X(2) - X(0), Yv(2) - Yv(0), Z(2) - Z(0)];
   const b = [X(3) - X(0), Yv(3) - Yv(0), Z(3) - Z(0)];
   const nl = Math.hypot(a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]) || 1;
   const ex = sst(0.25, 0.8, Math.abs((a[2] * b[0] - a[0] * b[2]) / nl)) * (0.6 + 0.4 * Math.min(1, cy / top));
   const fp = Math.min(1, snow * 1.3) * ex * 0.33 * sst(0.12, 0.45, c);
   const dust = (con ? bough(cx, cy, cz, q, 5, 2.1) : hs(q)) < fp ? 0.5 : 0;
   for (let e = 0; e < Q; e++) U[2 * (i0 + e)] = U[2 * (i0 + e)] * 0.5 + dust;
  }
 }
 return Q;
}
