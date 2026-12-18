/*
 * sinks/groupGeo.js - a species group tree (lib/treeGroups.js growGroup -> tree.treeOutput geometry) as a variant of main.js builders.trees: the same { b, l, map } object gen/trees.js treeGeo returns,
 * so placement, LOD, wind and wells stay the builder's. part 0 (bark) -> b, parts 1 / 2 (needles / leaves) -> l (drawn when the layer's Leaves is on), 3 (snow cover) -> s, 4 (cones) -> co.
 *
 *   groupVariant(p, seed, hh, bc, host) -> { b, l, s, co, map, grp: true } | null     host = { needleTex, twigTex, frostTex }: the card textures of the conifer needles (frostTex: clean + dusted halves) and the broadleaf twig cards
 * Like gen/trees.js treeGeo: bark vertex colour = bark tint bc + snow on up-facing normals, b.userData.wl (branch level + a per-tube hash, for woodLOD), cards shaded by crown depth (dark inside, pale
 * tips) with userData.cardV (cardLOD), the conifer cards of the exposed, up-facing sprays on the dusted half of the atlas by the layer's snow, snow cover shaded by facing.
 */
import * as THREE from 'three/webgpu';
import { growGroup, foliageOf, kindOf } from '../lib/treeGroups.js';
import { SPECIES, speciesOf } from '../lib/species.js';
import { woodCards } from '../../gen/lod.js';

const sst = (a, b, x) => {
 const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
 return t * t * (3 - 2 * t);
};

const hs = q => (Math.imul(q + 1, 2654435761) >>> 0) / 4294967296;
const cardCols = { 6: [0, 0, 0, 1, 1, 1], 4: [0, 0, 1, 1] };

/* o = { geo, top }: shade one node's own geometry (growNode) instead of the merged tree, with the tree's top (the live preview of a foliage edit) */
export function groupVariant(p, seed, hh, bc, host, o = {}) {
 const geo = o.geo ?? growGroup(p, seed, hh);
 if (!geo) return null;
 const snow = p.snow ?? 0.5;
 const con = foliageOf(p) === 'needle';
 const n = geo.position.length / 3;
 const part = geo.attrs.part;
 const col = new Float32Array(n * 3);
 const tint = bc ? [bc.r, bc.g, bc.b] : [1, 1, 1];
 for (let i = 0; i < n; i++) {
  const w = snow * sst(0.2, 0.75, geo.normal[3 * i + 1]) * (part[i] === 0 ? 0.85 : 0.7);
  for (let d = 0; d < 3; d++) col[3 * i + d] = (part[i] === 0 ? tint[d] : 1) * (1 - w) + w;
 }
 const out = [null, null, null, null];
 const idx = [[], [], [], []];
 const PART = [0, 1, 1, 2, 3];
 for (let k = 0; k < geo.index.length; k += 3) idx[PART[part[geo.index[k]] | 0] ?? 1].push(geo.index[k], geo.index[k + 1], geo.index[k + 2]);
 let top = o.top ?? 1;
 if (!o.top) for (let i = 0; i < n; i++) if (part[i] === 0) top = Math.max(top, geo.position[3 * i + 1]);
 /* each part gets its own compact vertex set (the LOD, the far stand-in and the bounds read every vertex of a geometry) */
 idx.forEach((I, q) => {
  const map = new Int32Array(n).fill(-1);
  let m = 0;
  for (const v of I) if (map[v] < 0) map[v] = m++;
  /* inv: the source vertex of each new one, so a copy walks this part's vertices only (not the whole tree's per attribute) */
  const inv = new Int32Array(m);
  for (let v = 0; v < n; v++) if (map[v] >= 0) inv[map[v]] = v;
  const take = (src, k) => {
   const a = new Float32Array(m * k);
   for (let j = 0; j < m; j++) for (let e = 0, o = inv[j] * k; e < k; e++) a[j * k + e] = src[o + e];
   return new THREE.BufferAttribute(a, k);
  };
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', take(geo.position, 3));
  g.setAttribute('normal', take(geo.normal, 3));
  g.setAttribute('uv', take(geo.uv, 2));
  g.setAttribute('color', take(col, 3));
  /* the Tree Output wind attributes ride along for sinks/windsway.js bakeTreeWind (lib/windbake.js bakeAttrs) */
  if (q === 0 && geo.attrs.pivot) g.userData.nodeWind = { pivot: take(geo.attrs.pivot, 3).array, level: take(geo.attrs.level, 1).array, stiffness: take(geo.attrs.stiffness, 1).array, phase: take(geo.attrs.phase, 1).array, curve: take(geo.attrs.curve, 1).array };
  if (m) {
   const ix = new Uint32Array(I.length);
   for (let k = 0; k < I.length; k++) ix[k] = map[I[k]];
   g.setIndex(new THREE.BufferAttribute(ix, 1));
  }
  if (m && q === 0 && geo.attrs.level) {
   /* woodLOD: branch level + a per-tube hash in [0, 1) per vertex */
   const lv = take(geo.attrs.level, 1).array;
   const cu = take(geo.attrs.curve, 1).array;
   const wl = (g.userData.wl = new Float32Array(lv.length));
   for (let i = 0; i < lv.length; i++) wl[i] = Math.min(9, Math.round(lv[i])) + hs(cu[i] | 0) * 0.999;
  }
  if (m && q === 1) g.userData.nodeWind = { curve: take(geo.attrs.curve, 1).array }; /* the cards' own curve: windsway.js bakeCards hangs each card on that curve's wood */
  if (m && q === 1) shadeCards(g, con ? 6 : 4, con, snow, top, SPECIES[speciesOf(p.preset)]?.tint);
  if (m && q === 2) {
   /* snow cover: shade by facing, soft cool underside and a bright top (the path tracer reads it as albedo) */
   const N = g.attributes.normal;
   const P = g.attributes.position;
   const c = g.attributes.color;
   for (let i = 0; i < N.count; i++) {
    const k = ((con ? 0.5 : 0.62) + (con ? 0.5 : 0.38) * sst(-0.5, 0.5, N.getY(i))) * (0.93 + 0.07 * Math.sin(P.getX(i) * 37 + P.getY(i) * 23 + P.getZ(i) * 29));
    c.setXYZ(i, ...(con ? [k * 0.93, k * 0.96, k] : [k * 0.96, k * 0.975, k]));
   }
  }
  if (m && q === 3) g.deleteAttribute('color');
  g.computeBoundingBox();
  g.computeBoundingSphere();
  out[q] = m ? g : null;
 });
 if (!out[0] && (!o.geo || o.whole)) return null;
 if (out[1] && out[0] && (!o.geo || o.whole)) woodCards.set(out[0], out[1]); /* gen/lod.js woodLOD keeps the wood its cards hang on */
 const map = con ? (host.frostTex ?? host.needleTex)() : (host.twigTex(SPECIES[speciesOf(p.preset)]?.twig ?? p.preset.split(' ')[0], false)?.map ?? null);
 return { b: out[0], l: out[1] || new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array(0), 3)), s: out[2] || undefined, co: out[3] || undefined, map, grp: true };
}

/* the card colours of gen/trees.js treeGeo: dark inside the crown, pale at the tips, a few older sprays browner; conifer sprays of the exposed, up-facing outer crown take the dusted half of the atlas
   (frostTex: UV x halved, +.5 dusted), the share by the layer's snow. Card q = vertices q * Q .. q * Q + Q - 1 (a card's vertices are consecutive) */
/* tint: the species' "tint" (gen/trees.js TWIG tints of the broadleaf shoot sprays: cool greys darker than the fog, the crown reads as a haze, not a white smear) */
function shadeCards(g, Q, con, snow, top, tint = [0.74, 0.76, 0.86]) {
 /* raw arrays (getX / setXYZ per vertex was most of a preview step): same values as the attribute accessors */
 const P = g.attributes.position.array;
 const U = g.attributes.uv.array;
 const C = g.attributes.color.array;
 const NY = g.attributes.normal.array;
 const cnt = g.attributes.position.count;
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
  const z = hs(q * 7 + 1);
  const br = sst(0.6, 0.3, c) * (0.3 + 0.7 * ((z * 7.31) % 1));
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
   const dust = hs(q) < fp ? 0.5 : 0;
   for (let e = 0; e < Q; e++) U[2 * (i0 + e)] = U[2 * (i0 + e)] * 0.5 + dust;
  }
 }
 g.userData.cardV = Q;
}

/* groupVariant for a layer build: a shape whose grown geometry (the evaluator's cached output object), snow, tint and species are unchanged is reused with its LOD sets,
   so a rebuild that only moves trees (terrain, placement, wind) shades nothing again. The live preview calls groupVariant itself: it disposes what it gets */
const shaped = new WeakMap();
export function groupShape(p, seed, hh, bc, host) {
 const geo = (TW && took(keyOf(p, seed, hh))) || growGroup(p, seed, hh);
 if (!geo) return null;
 const k = `${p.snow ?? 0.5}|${bc ? bc.getHexString() : ''}|${p.preset}|${foliageOf(p)}`;
 const m = shaped.get(geo) ?? shaped.set(geo, new Map()).get(geo);
 if (!m.has(k)) m.set(k, groupVariant(p, seed, hh, bc, host, { geo, whole: true }));
 const v = m.get(k);
 return v && { ...v, map: foliageOf(p) === 'needle' ? (host.frostTex ?? host.needleTex)() : (host.twigTex(SPECIES[speciesOf(p.preset)]?.twig ?? p.preset.split(' ')[0], false)?.map ?? null) };
}

/* background growth: treeWorkers(spawn, n) starts n tree workers (lib/treeWorker.js). treeNeed(p, seed, hh) -> null when groupShape has the shape now (grown, failed or no workers), else a promise
   that settles once a worker has grown it; main.js build() asks for every shape of a layer first and builds when they are all in, the old meshes staying up meanwhile.
   A seed always goes to the same worker, whose evaluator cache then reruns only the edited nodes. Grown shapes: the last 160, by use */
let TW = null;
const ready = new Map(), wait = new Map(), bad = new Set();
const keyOf = (p, seed, hh) => JSON.stringify([{ ...p, pts: undefined }, seed, hh]);
/* shapeGen: the scene a shape was last taken by. A scene replace (main.js applyState) drops the shapes the new scene did not take: ~13 MB each, and the last 160 held 2 GB after a few scene switches */
let shapeGen = 0;
const took = k => {
 const g = ready.get(k);
 if (g) ready.delete(k), ready.set(k, g), (g.gen = shapeGen);
 return g;
};
export const shapesFrom = () => ++shapeGen;
/* the dropped shapes' shaded variants ({ b, l, s, co } geometries): main.js frees those no mesh still uses */
export function shapesPrune(gen) {
 const out = [];
 for (const [k, g] of ready) if (!(g.gen >= gen)) ready.delete(k), shaped.get(g)?.forEach(v => v && out.push(v));
 return out;
}
export function treeWorkers(spawn, n) {
 const q = new Map(), ws = [...Array(n)].map(spawn);
 TW = { ws, q, id: 0 };
 ws.forEach(w => {
  w.onmessage = ({ data: d }) => {
   const j = q.get(d.id);
   q.delete(d.id);
   d.error ? j?.no(new Error(d.error)) : j?.ok(d.g);
  };
  /* a broken worker: what it owed fails (those shapes grow here) and no more go out */
  w.onerror = e => {
   TW = null;
   for (const [id, j] of q) j.w === w && (q.delete(id), j.no(e));
  };
 });
}
export const treesAsync = () => !!TW;
export const treesWaiting = () => [...wait.values()];
export function treeNeed(p, seed, hh) {
 if (!TW || !kindOf(p)) return null;
 const k = keyOf(p, seed, hh);
 if (ready.has(k) || bad.has(k)) return null;
 if (!wait.has(k)) {
  const T = TW, w = T.ws[(Math.imul(seed | 0, 2654435761) >>> 0) % T.ws.length];
  wait.set(k, new Promise((ok, no) => {
   const id = ++T.id;
   T.q.set(id, { ok, no, w });
   w.postMessage({ id, p: { ...p, pts: undefined }, seed, hh });
  }).then(
   g => {
    g ? ready.set(k, g) : bad.add(k);
    for (const x of ready.keys()) if (ready.size > 160) ready.delete(x); else break;
   },
   e => (bad.add(k), console.warn('tree worker', e))
  ).finally(() => wait.delete(k)));
 }
 return wait.get(k);
}
