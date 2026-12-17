/*
 * types.js - socket types and value utilities (pure, no three.js, runs in Node).
 *
 * T.<Name> descriptor: { id, color, default (getter, fresh value each read), hash(v), clone(v), check(v), random(rng) }
 * Names: Field Points Curves Polygons BuildingSpec Asset Geometry Material Volume Env Wind Number Vec3 Color Enum Bool Stroke Curve1D Region Rules Mask Any
 *   Field / Mask  TiledField (see tiles.js), sample(x, z)
 *   Points        { n, P:F32(3n), N:F32(3n), rot:F32(n), scale:F32(n), id:U32(n), attrs:{} }          makePoints(n)
 *   Curves        { count, offsets:U32(count+1), P:F32(3m), radius:F32(m), parent:I32(count), t:F32(count), attrs:{} }   makeCurves(count, m)
 *   Geometry      { position, normal, uv, index, attrs:{} }       Material { base:{}, layers:[] }       Volume { items:[] }
 *   Env { sky:null, sun:[x,y,z] }   Wind { amp, dir:[x,z], freq }   Asset { ref:'', params:{} }
 *   Stroke { pts:[[x,y,z]..] }  Curve1D { pts:[[x,y]..] }  Region { cx, cz, rMin, rMax, a0, a1, hMin, hMax }
 *   Number Vec3[3] Color'#rrggbb' Enum string Bool boolean; Any accepts everything.
 * Value utilities: hashAny(v) -> 16 hex chars (typed arrays, plain objects with sorted keys, TiledField), hashStr(s) -> uint32,
 *   cloneAny(v), bytesOf(v), nonFinite(v) (path of first NaN/Infinity or ''), canLink(fromId, toId),
 *   pack(v, transfer, copy) / unpack(v) for worker messages.
 */
import { TiledField } from './tiles.js';

export const hashStr = s => {
 let h = 0x811c9dc5;
 for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193);
 return h >>> 0;
};

export const tileKey = t => t ? `${t.x0},${t.z0},${t.x1},${t.z1}` : '';

const f64 = new Float64Array(1);
const u32 = new Uint32Array(f64.buffer);
class Hasher {
 constructor() {
  this.a = 0x811c9dc5;
  this.b = 0x9747b28c;
 }
 w(x) {
  this.a = Math.imul(this.a ^ x, 0x01000193);
  this.b = Math.imul(this.b ^ (x + 0x9e3779b9 | 0), 0x85ebca6b);
  this.b ^= this.b >>> 13;
 }
 hex() {
  let a = Math.imul(this.a ^ this.a >>> 16, 0x85ebca6b);
  let b = Math.imul(this.b ^ this.b >>> 15, 0xc2b2ae35);
  a ^= b >>> 13;
  b ^= a >>> 16;
  return (a >>> 0).toString(16).padStart(8, '0') + (b >>> 0).toString(16).padStart(8, '0');
 }
}
const feed = (h, v) => {
 if (v === null || v === undefined) return h.w(v === null ? 1 : 0);
 const t = typeof v;
 if (t === 'number') {
  f64[0] = v + 0;
  h.w(2);
  h.w(u32[0]);
  return h.w(u32[1]);
 }
 if (t === 'string') {
  h.w(3);
  h.w(v.length);
  for (let i = 0; i < v.length; i++) h.w(v.charCodeAt(i));
  return;
 }
 if (t === 'boolean') return h.w(v ? 5 : 4);
 if (ArrayBuffer.isView(v)) {
  h.w(6);
  h.w(v.length);
  if (v.byteOffset % 4 === 0 && v.byteLength % 4 === 0) {
   const w = new Uint32Array(v.buffer, v.byteOffset, v.byteLength >> 2);
   for (let i = 0; i < w.length; i++) h.w(w[i]);
  } else {
   const w = new Uint8Array(v.buffer, v.byteOffset, v.byteLength);
   for (let i = 0; i < w.length; i++) h.w(w[i]);
  }
  return;
 }
 if (Array.isArray(v)) {
  h.w(7);
  h.w(v.length);
  for (const x of v) feed(h, x);
  return;
 }
 if (typeof v.hashParts === 'function') return feed(h, v.hashParts());
 h.w(8);
 for (const k of Object.keys(v).sort()) {
  if (v[k] === undefined) continue;
  feed(h, k);
  feed(h, v[k]);
 }
};
export const hashAny = v => {
 const h = new Hasher();
 feed(h, v);
 return h.hex();
};

export const cloneAny = v => {
 if (v === null || typeof v !== 'object') return v;
 if (ArrayBuffer.isView(v)) return v.slice();
 if (Array.isArray(v)) return v.map(cloneAny);
 if (typeof v.clone === 'function') return v.clone();
 const o = {};
 for (const k of Object.keys(v)) o[k] = cloneAny(v[k]);
 return o;
};

export const bytesOf = v => {
 if (v === null || typeof v !== 'object') return 8;
 if (ArrayBuffer.isView(v)) return v.byteLength;
 if (typeof v.bytes === 'number') return v.bytes;
 let n = 16;
 for (const k of Array.isArray(v) ? v.keys() : Object.keys(v)) n += bytesOf(v[k]);
 return n;
};

export const nonFinite = (v, path = '') => {
 if (typeof v === 'number') return Number.isFinite(v) ? '' : path || '.';
 if (v === null || typeof v !== 'object') return '';
 if (ArrayBuffer.isView(v)) {
  if (v instanceof Float32Array || v instanceof Float64Array) for (let i = 0; i < v.length; i++) if (!Number.isFinite(v[i])) return `${path}[${i}]`;
  return '';
 }
 if (typeof v.hashParts === 'function') return nonFinite(v.hashParts(), path);
 for (const k of Array.isArray(v) ? v.keys() : Object.keys(v)) {
  const r = nonFinite(v[k], `${path}.${k}`);
  if (r) return r;
 }
 return '';
};

/* worker transport: classes become plain objects, typed arrays are listed in `transfer` (copied first when copy=true) */
export const pack = (v, transfer, copy = false) => {
 if (v === null || typeof v !== 'object') return v;
 if (ArrayBuffer.isView(v)) {
  const a = copy || v.byteOffset || v.byteLength !== v.buffer.byteLength ? v.slice() : v;
  /* the same array can sit twice in one output (a shared attribute): a buffer listed twice makes postMessage throw and the node never answers */
  if (!transfer.includes(a.buffer)) transfer.push(a.buffer);
  return a;
 }
 if (v instanceof TiledField) return { $field: pack(v.toPlain(), transfer, copy), tp: v.tp ? pack(v.tp, transfer, copy) : undefined, key: v.key };
 if (Array.isArray(v)) return v.map(x => pack(x, transfer, copy));
 const o = {};
 for (const k of Object.keys(v)) o[k] = pack(v[k], transfer, copy);
 return o;
};
export const unpack = v => {
 if (v === null || typeof v !== 'object' || ArrayBuffer.isView(v)) return v;
 if (v.$field) {
  const f = TiledField.fromPlain(unpack(v.$field));
  if (v.tp) f.tp = unpack(v.tp);
  if (v.key !== undefined) f.key = v.key;
  return f;
 }
 if (Array.isArray(v)) return v.map(unpack);
 const o = {};
 for (const k of Object.keys(v)) o[k] = unpack(v[k]);
 return o;
};

export const makePoints = (n = 0) => ({ n, P: new Float32Array(3 * n), N: new Float32Array(3 * n), rot: new Float32Array(n), scale: new Float32Array(n).fill(1), id: new Uint32Array(n), attrs: {} });
export const makeCurves = (count = 0, m = 0) => ({ count, offsets: new Uint32Array(count + 1), P: new Float32Array(3 * m), radius: new Float32Array(m), parent: new Int32Array(count).fill(-1), t: new Float32Array(count), attrs: {} });

export const makePolygons = (rings = []) => ({ rings, attrs: {} });
/* a minimal valid BuildingSpec (see docs/city-generator.md section 2); the building nodes fill the rest in */
export const makeSpec = (o = {}) => ({ id: '', seed: 0, style: 'plasterTown', footprint: [], base: 0, plinth: 0.3, floors: [], roof: null, walls: [], modules: [], ...o });

const isObj = v => v !== null && typeof v === 'object';
const f32 = (v, k) => v[k] instanceof Float32Array;
const mk = (id, color, def, check, extra = {}) => {
 const d = {
  id,
  color,
  hash: hashAny,
  clone: cloneAny,
  check,
  random: () => d.default,
  ...extra
 };
 Object.defineProperty(d, 'default', { get: def, enumerable: true });
 return Object.freeze(d);
};
const field = () => new TiledField({ nx: 1, nz: 1, tile: 1, fill: 0 });
const randField = rng => {
 const f = new TiledField({ nx: 20, nz: 20, x0: -10, z0: -10, cell: 1, tile: 8 });
 f.fill(() => rng());
 return f;
};

export const T = {
 Field: mk('Field', '#9aa0a6', field, v => v instanceof TiledField, { random: randField }),
 Mask: mk('Mask', '#c0c4c8', field, v => v instanceof TiledField, { random: randField }),
 Points: mk('Points', '#4fc3f7', () => makePoints(0), v => isObj(v) && Number.isInteger(v.n) && f32(v, 'P') && v.P.length === 3 * v.n, {
  random: (rng, n = Math.floor(rng() * 20)) => {
   const p = makePoints(n);
   for (let i = 0; i < 3 * n; i++) p.P[i] = (rng() - 0.5) * 20;
   for (let i = 0; i < n; i++) {
    p.N[3 * i + 1] = 1;
    p.rot[i] = rng() * 6.283;
    p.scale[i] = 0.5 + rng();
    p.id[i] = i;
   }
   return p;
  }
 }),
 Curves: mk('Curves', '#81c784', () => makeCurves(0, 0), v => isObj(v) && Number.isInteger(v.count) && v.offsets instanceof Uint32Array && v.offsets.length === v.count + 1 && f32(v, 'P'), {
  random: (rng, count = Math.floor(rng() * 5)) => {
   const per = 2 + Math.floor(rng() * 5);
   const c = makeCurves(count, count * per);
   for (let i = 0; i <= count; i++) c.offsets[i] = i * per;
   for (let i = 0; i < c.P.length; i++) c.P[i] = (rng() - 0.5) * 10;
   for (let i = 0; i < c.radius.length; i++) c.radius[i] = 0.05 + rng() * 0.2;
   if (count && rng() < 0.3) {
    /* zero-length curve edge case: all points of curve 0 coincide */
    for (let j = 1; j < per; j++) for (let d = 0; d < 3; d++) c.P[3 * j + d] = c.P[d];
   }
   return c;
  }
 }),
 Polygons: mk('Polygons', '#aed581', () => makePolygons(), v => isObj(v) && Array.isArray(v.rings) && v.rings.every(r => r instanceof Float32Array), {
  random: (rng, n = Math.floor(rng() * 4)) => {
   const rings = [];
   for (let i = 0; i < n; i++) {
    const cx = (rng() - 0.5) * 20;
    const cz = (rng() - 0.5) * 20;
    const w = 2 + rng() * 10;
    const d = 2 + rng() * 10;
    rings.push(Float32Array.of(cx - w / 2, cz - d / 2, cx + w / 2, cz - d / 2, cx + w / 2, cz + d / 2, cx - w / 2, cz + d / 2));
   }
   return makePolygons(rings);
  }
 }),
 BuildingSpec: mk('BuildingSpec', '#ffcc80', () => makeSpec(), v => isObj(v) && Array.isArray(v.footprint) && Array.isArray(v.floors), {
  random: rng => {
   const w = 3 + rng() * 10;
   const d = 3 + rng() * 10;
   const fl = 1 + Math.floor(rng() * 3);
   return makeSpec({ seed: Math.floor(rng() * 1e6), footprint: [[-w / 2, -d / 2], [w / 2, -d / 2], [w / 2, d / 2], [-w / 2, d / 2]], floors: Array.from({ length: fl }, () => ({ h: 2.4 + rng(), inset: 0, jetty: 0 })) });
  }
 }),
 Asset: mk('Asset', '#ffb74d', () => ({ ref: '', params: {} }), isObj),
 Geometry: mk('Geometry', '#ba68c8', () => ({ position: new Float32Array(0), normal: new Float32Array(0), uv: new Float32Array(0), index: new Uint32Array(0), attrs: {} }), v => isObj(v) && f32(v, 'position')),
 Material: mk('Material', '#f06292', () => ({ base: {}, layers: [] }), isObj),
 Volume: mk('Volume', '#b0bec5', () => ({ items: [] }), isObj),
 Env: mk('Env', '#64b5f6', () => ({ sky: null, sun: [0, 1, 0] }), isObj),
 Wind: mk('Wind', '#4dd0e1', () => ({ amp: 0, dir: [1, 0], freq: 1 }), isObj),
 Number: mk('Number', '#e0e0e0', () => 0, v => typeof v === 'number'),
 Vec3: mk('Vec3', '#e6ee9c', () => [0, 0, 0], v => Array.isArray(v) && v.length === 3),
 Color: mk('Color', '#ff8a65', () => '#ffffff', v => typeof v === 'string'),
 Enum: mk('Enum', '#d4e157', () => '', v => typeof v === 'string'),
 Bool: mk('Bool', '#ef5350', () => false, v => typeof v === 'boolean'),
 Stroke: mk('Stroke', '#26a69a', () => ({ pts: [] }), isObj),
 Curve1D: mk('Curve1D', '#ffd54f', () => ({ pts: [[0, 0], [1, 1]] }), isObj),
 Region: mk('Region', '#7986cb', () => ({ cx: 0, cz: 0, rMin: 0, rMax: 10, a0: 0, a1: 360, hMin: 0, hMax: 100 }), isObj),
 Rules: mk('Rules', '#ff9800', () => ({ list: [] }), isObj),
 Any: mk('Any', '#ffffff', () => null, () => true)
};

/* can an output of type `from` feed an input of type `to`? */
export const canLink = (from, to) => from === to || from === 'Any' || to === 'Any' || (from === 'Field' && to === 'Mask') || (from === 'Mask' && to === 'Field');
