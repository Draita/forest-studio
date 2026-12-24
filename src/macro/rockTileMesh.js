/* The rock tiles on screen (rockTiles.js has the geometry and the bookkeeping, pure): one mesh per tile with the chunk material, built in the chunk workers (chunkWorker.js, a { tile } job), uploaded 2 a frame.
   chunks.js calls updateRockTiles once a frame (after its own dispatch, so chunks go first). localStorage noRockTiles = 1 switches them off. */
import * as THREE from 'three/webgpu';
import { TILE, tileInfo, tilesWanted, makeTileBook, tileKey, tileG } from './rockTiles.js';

const book = makeTileBook(), meshes = new Map(), info = new Map(), inq = [], hooked = new WeakSet();
let ver = -1, tg = 0, lastKey = '', ms = 0, built = 0, wantN = 0, root0 = null;
const off = () => { try { return localStorage.getItem('noRockTiles') === '1'; } catch { return false; } };
let epoch = 0, liveSet = null, liveEp = -1, lastEnv = null; const gcache = new Map();
const placeOf = k => k.slice(0, k.lastIndexOf(':')), other = k => placeOf(k) + ':' + (1 - k.slice(-1)); /* a tile's key without its tier; the same place in the other tier */
const kill = k => { const m = meshes.get(k); if (!m) return; growing.delete(m); m.parent?.remove(m); m.geometry.dispose(); meshes.delete(k); if (!meshes.has(other(k))) gcache.delete(placeOf(k)); epoch++; };
/* the tiles on screen, for the chunk under them (chunks.js, rockTiles.js chunkSink): live.has('i:j'), gOf(i, j) = the rock weight function of a tile; epoch changes when the set does */
export const rockLiveEpoch = () => epoch;
export function rockLive() { if (liveEp !== epoch) { liveSet = new Set([...meshes.keys()].map(k => k.split(':').slice(0, 2).join(':'))); liveEp = epoch; } return { has: k => liveSet.has(k), gOf: (i, j) => { const k = i + ':' + j; let g = gcache.get(k); if (g === undefined) gcache.set(k, g = lastEnv ? tileG(lastEnv, i, j) : null); return g; }, size: liveSet.size }; }
function clear() { for (const k of [...meshes.keys()]) kill(k); book.reset(); lastKey = ''; inq.length = 0; tg++; gcache.clear(); epoch++; }
export const rockTileStats = () => ({ tiles: meshes.size, tris: book.tris(), inflight: book.fly.size, wanted: wantN, growing: growing.size, cached: gcache.size, msPerTile: built ? ms / built : 0, built });

const GROW_MS = 700, growing = new Set();
const growStep = (m, now) => {
 const G = m.userData.grow, s0 = Math.min(1, (now - G.t0) / GROW_MS), s = s0 * s0 * (3 - 2 * s0), P = m.geometry.attributes.position, A = P.array, k = 0.12 + 0.88 * s; /* never exactly on the chunk: from 12 % of the push */
 for (let i = 0; i < A.length; i++) A[i] = G.bse[i] + (G.fin[i] - G.bse[i]) * k;
 P.needsUpdate = true;
 if (s0 >= 1) { A.set(G.fin); m.userData.grow = null; growing.delete(m); }
};
/* the sky view per vertex, like the chunks under the tiles (the chunk material reads attribute 'sky'; missing it the tile would be black) */
let fillSkyAttr = null; /* set by chunks.js (skybake.js needs the world, which this module and its node check must not import) */
export const setRockSky = f => (fillSkyAttr = f);
const skyFill = (g, w) => { const a = g.attributes.sky; if (fillSkyAttr) fillSkyAttr(a.array, g.attributes.position.array, w?.wx ?? 0, w?.wz ?? 0, 1.2); a.needsUpdate = true; };
export const rockSkyRefill = () => { for (const m of meshes.values()) skyFill(m.geometry, lastEnv?.world); };
function mesh(r, root, mat, t0) {
 const g = new THREE.BufferGeometry();
 g.setAttribute('position', new THREE.BufferAttribute(r.pos, 3));
 g.setAttribute('normal', new THREE.BufferAttribute(r.nor, 3));
 g.setAttribute('color', new THREE.BufferAttribute(r.col, 3));
 g.setAttribute('uv', new THREE.BufferAttribute(r.uv, 2));
 g.setAttribute('cf', new THREE.BufferAttribute(new Float32Array(r.nv * 3), 3));
 g.setAttribute('sky', new THREE.BufferAttribute(new Float32Array(r.nv).fill(1), 1));
 skyFill(g, lastEnv?.world);
 g.setIndex(new THREE.BufferAttribute(r.idx, 1));
 g.boundingSphere = new THREE.Sphere(new THREE.Vector3((r.i + 0.5) * TILE, (r.lo + r.hi) / 2, (r.j + 0.5) * TILE), Math.hypot(TILE * 0.72, (r.hi - r.lo) / 2) + 1);
 const m = new THREE.Mesh(g, mat);
 if (r.bse) { m.userData.grow = { bse: r.bse, fin: Float32Array.from(r.pos), t0 }; growing.add(m); growStep(m, performance.now()); } /* a tile comes up out of the base surface over GROW_MS: the push (0.3 m and the relief) is not a one frame pop. t0: when that began */
 m.receiveShadow = true; m.userData.noTrace = true; m.userData.rockTile = true;
 root.add(m);
 return m;
}

/* c = { root, mat, workers: the chunk workers (w.n counts their jobs), ver, env: { S, grid, world, lyr } } */
let wantList = [], wantSig = 0;
/* the tiles wanted at the last update (chunks.js: the 1.2 m chunks reach 84 m only under them) */
export const rockWantSig = () => (off() ? 0 : wantSig); /* the selection is redone when the wanted tiles change */
export const rockWantedList = () => (off() ? [] : wantList);
export function updateRockTiles(cam, c) {
 if (off()) { if (meshes.size || book.live.size) clear(); return false; }
 if (c.ver !== ver) { ver = c.ver; clear(); info.clear(); }
 lastEnv = c.env;
 for (const w of c.workers) if (!hooked.has(w)) { hooked.add(w); w.addEventListener('message', ({ data }) => { if (data.tile && data.tg === tg) inq.push(data); }); }
 const p = cam.position, d = new THREE.Vector3(); cam.getWorldDirection(d);
 const dl = Math.hypot(d.x, d.z) || 1, key = [p.x >> 2, p.y >> 2, p.z >> 2, Math.round((Math.atan2(d.x, d.z) * 8) / Math.PI)].join();
 let changed = false, budget = 120;
 if (key !== lastKey) {
  const rockAt = (i, j) => { const k = i + ':' + j; let v = info.get(k); if (v === undefined) { if (budget-- <= 0) return null; v = tileInfo(c.env, i, j); info.set(k, v); } return v; };
  const w = tilesWanted(p.x, p.y, p.z, d.x / dl, d.z / dl, (x, z) => c.env.S.M(x, z), rockAt, new Set(book.live.keys()));
  wantN = w.length; wantList = w; wantSig = w.reduce((s, t) => (s * 31 + t.i * 7 + t.j) | 0, w.length);
  for (const k of book.retarget(w)) (kill(k), (changed = true));
  if (budget > 0) lastKey = key;
 }
 { const now = performance.now(); for (const m of [...growing]) { if (!m.parent || !m.userData.grow) { growing.delete(m); continue; } growStep(m, now); changed = true; } }
 let busy = book.fly.size;
 for (const w of c.workers) while (w.n < 3 && busy < 4) {
  const t = book.next();
  if (!t) break;
  book.send(t); w.n++; busy++;
  w.postMessage({ tile: { i: t.i, j: t.j, tier: t.tier }, tg });
 }
 const t0 = performance.now();
 for (let n = 0; inq.length && n < 2 && performance.now() - t0 < 2; n++) {
  const a = inq.shift(), r = a.r;
  if (!r) { book.fly.delete(tileKey(a.t.i, a.t.j, a.t.tier)); info.set(a.t.i + ':' + a.t.j, null); lastKey = ''; continue; }
  ms += a.ms; built++;
  const res = book.add(r), k0 = tileKey(r.i, r.j, r.tier), old = meshes.get(other(k0)), t0 = old ? old.userData.grow?.t0 ?? -Infinity : performance.now(); /* the other detail level of a tile on screen takes over at its height: grown is grown */
  for (const k of res.rm) kill(k);
  if (res.ok) { meshes.set(k0, mesh(r, c.root, c.mat, t0)); changed = true; epoch++; }
 }
 return changed || book.fly.size > 0;
}
