/*
 * sinks/groupGeo.js - a species group tree (lib/treeGroups.js growGroup -> tree.treeOutput geometry) as a variant of main.js builders.trees: the same { b, l, map } object gen/trees.js treeGeo returns,
 * so placement, LOD, wind and wells stay the builder's. part 0 (bark) -> b, parts 1 / 2 (needles / leaves) -> l (drawn when the layer's Leaves is on), 3 (snow cover) -> s, 4 (cones) -> co.
 *
 *   groupVariant(p, seed, hh, bc, host) -> { b, l, s, co, map, grp: true } | null     host = { needleTex, twigTex, frostTex }: the card textures of the conifer needles (frostTex: clean + dusted halves) and the broadleaf twig cards
 * Like gen/trees.js treeGeo: bark vertex colour = bark tint bc + snow on up-facing normals, b.userData.wl (branch level + a per-tube hash, for woodLOD), cards shaded by crown depth (dark inside, pale
 * tips) with userData.cardV (cardLOD), the conifer cards of the exposed, up-facing sprays on the dusted half of the atlas by the layer's snow, snow cover shaded by facing.
 */
import * as THREE from 'three/webgpu';
import { growGroup, foliageOf, kindOf, clearGroups } from '../lib/treeGroups.js';
import { SPECIES, speciesOf } from '../lib/species.js';
import { woodCards, lodC } from '../../gen/lod.js';
import { shadeGroup } from '../lib/groupShade.js';

/* the parts of lib/groupShade.js shadeGroup (here, or done in a tree worker) as BufferGeometry */
function wrapParts(parts, whole) {
 const out = parts.map(r => {
  if (!r?.m) return null;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(r.pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(r.nor, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(r.uv, 2));
  if (r.col) g.setAttribute('color', new THREE.BufferAttribute(r.col, 3));
  if (r.nw) g.userData.nodeWind = r.nw;
  g.setIndex(new THREE.BufferAttribute(r.ix, 1));
  if (r.wl) g.userData.wl = r.wl;
  if (r.cardV) g.userData.cardV = r.cardV;
  g.computeBoundingBox();
  g.computeBoundingSphere();
  return g;
 });
 if (!out[0] && whole) return null;
 if (out[1] && out[0] && whole) woodCards.set(out[0], out[1]); /* gen/lod.js woodLOD keeps the wood its cards hang on */
 return out;
}
const tintOf = bc => (bc ? [bc.r, bc.g, bc.b] : null);

/* o = { geo, top }: shade one node's own geometry (growNode) instead of the merged tree, with the tree's top (the live preview of a foliage edit); parts: shaded already (a tree worker) */
export function groupVariant(p, seed, hh, bc, host, o = {}, parts) {
 const geo = o.geo ?? growGroup(p, seed, hh);
 if (!geo) return null;
 const out = wrapParts(parts ?? shadeGroup(geo, p, tintOf(bc), o), !o.geo || o.whole);
 if (!out) return null;
 const con = foliageOf(p) === 'needle';
 const map = con ? (host.frostTex ?? host.needleTex)() : (host.twigTex(SPECIES[speciesOf(p.preset)]?.twig ?? p.preset.split(' ')[0], false)?.map ?? null);
 return { b: out[0], l: out[1] || new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array(0), 3)), s: out[2] || undefined, co: out[3] || undefined, map, grp: true };
}

/* groupVariant for a layer build: a shape whose grown geometry (the evaluator's cached output object), snow, tint and species are unchanged is reused with its LOD sets,
   so a rebuild that only moves trees (terrain, placement, wind) shades nothing again. The live preview calls groupVariant itself: it disposes what it gets */
const shaped = new WeakMap();
export function groupShape(p, seed, hh, bc, host) {
 const geo = (TW && took(keyOf(p, seed, hh))) || growGroup(p, seed, hh);
 if (!geo) return null;
 const k = `${p.snow ?? 0.5}|${bc ? bc.getHexString() : ''}|${p.preset}|${foliageOf(p)}`;
 const m = shaped.get(geo) ?? shaped.set(geo, new Map()).get(geo);
 if (!m.has(k)) m.set(k, groupVariant(p, seed, hh, bc, host, { geo, whole: true }, geo.sh?.k === k ? geo.sh.s : null)); /* geo.sh: shaded by its tree worker already */
 const v = m.get(k);
 return v && { ...v, map: foliageOf(p) === 'needle' ? (host.frostTex ?? host.needleTex)() : (host.twigTex(SPECIES[speciesOf(p.preset)]?.twig ?? p.preset.split(' ')[0], false)?.map ?? null) };
}

/* background growth: treeWorkers(spawn, n) starts n tree workers (lib/treeWorker.js). treeNeed(p, seed, hh) -> null when groupShape has the shape now (grown, failed or no workers), else a promise
   that settles once a worker has grown it; main.js build() asks for every shape of a layer first and builds when they are all in, the old meshes staying up meanwhile.
   A seed always goes to the same worker, whose evaluator cache then reruns only the edited nodes. Grown shapes: the last 160, by use */
let TW = null;
const ready = new Map(), wait = new Map(), bad = new Set(), gone = []; /* gone: shapes evicted past 160, freed by the next shapesPrune (or here, past another 160) */
/* frees an evicted shape's variants (and their LOD twins); one the current scene took (gen === shapeGen) may still be drawn, so it is only let go, its meshes keep it alive */
const freeShape = g => {
 if (g.gen === shapeGen) return void shaped.delete(g);
 shaped.get(g)?.forEach(v => v && [v.b, v.l, v.s, v.co].forEach(x => x && (lodC.get(x)?.forEach(l => l !== x && l.dispose()), x.dispose())));
 shaped.delete(g);
};
/* only what lib/treeGroups.js growGroup (treeGraph, groupParts, kindOf) and lib/groupShade.js shadeGroup read from p: a count, lean or colour edit regrows nothing */
const keyOf = (p, seed, hh) => JSON.stringify([p.species, p.preset, p.parts, p.gp, p.twigs, p.branches, p.snow, seed, hh]);
/* shapeGen: the scene a shape was last taken by. A scene replace (main.js applyState) drops the shapes the new scene did not take: ~13 MB each, and the last 160 held 2 GB after a few scene switches */
let shapeGen = 0;
const took = k => {
 const g = ready.get(k);
 if (g) ready.delete(k), ready.set(k, g), (g.gen = shapeGen);
 return g;
};
/* also drops the evaluator caches, here and in the tree workers: the new scene grows its own */
export const shapesFrom = () => (clearGroups(), TW?.ws.forEach(w => w.postMessage({ clear: 1 })), ++shapeGen);
/* the dropped shapes' shaded variants ({ b, l, s, co } geometries): main.js frees those no mesh still uses */
export function shapesPrune(gen) {
 const out = [];
 for (const [k, g] of ready) if (!(g.gen >= gen)) ready.delete(k), gone.push(g);
 for (const g of gone.splice(0)) shaped.get(g)?.forEach(v => v && out.push(v));
 return out;
}
export function treeWorkers(spawn, n) {
 const q = new Map(), ws = [...Array(n)].map(spawn);
 TW = { ws, q, id: 0 };
 ws.forEach(w => {
  w.onmessage = ({ data: d }) => {
   const j = q.get(d.id);
   q.delete(d.id);
   d.error ? j?.no(new Error(d.error)) : j?.ok(d.g && Object.assign(d.g, { sh: d.s && { k: d.k, s: d.s } }));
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
export function treeNeed(p, seed, hh, bc) {
 if (!TW || !kindOf(p)) return null;
 const k = keyOf(p, seed, hh);
 if (ready.has(k) || bad.has(k)) return null;
 if (!wait.has(k)) {
  const T = TW, w = T.ws[(Math.imul(seed | 0, 2654435761) >>> 0) % T.ws.length];
  wait.set(k, new Promise((ok, no) => {
   const id = ++T.id;
   T.q.set(id, { ok, no, w });
   w.postMessage({ id, p: { ...p, pts: undefined }, seed, hh, tint: tintOf(bc), k: `${p.snow ?? 0.5}|${bc ? bc.getHexString() : ''}|${p.preset}|${foliageOf(p)}` });
  }).then(
   g => {
    g ? ready.set(k, g) : bad.add(k);
    for (const [x, o] of ready) if (ready.size > 160) ready.delete(x), gone.push(o); else break;
    while (gone.length > 160) freeShape(gone.shift());
   },
   e => (bad.add(k), console.warn('tree worker', e))
  ).finally(() => wait.delete(k)));
 }
 return wait.get(k);
}
