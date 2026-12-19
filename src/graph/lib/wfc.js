/*
 * wfc.js - small deterministic tiled Wave Function Collapse ("simple tiled model") on a 2D grid.
 * Idea and algorithm after marian42/wavefunctioncollapse (MIT, https://github.com/marian42/wavefunctioncollapse):
 * every cell starts with all tiles, the lowest-entropy cell collapses to a weighted random tile, arc-consistency propagates the
 * neighbour constraints, a contradiction restarts. Re-implemented here from the algorithm (no code copied), so there is no licence text to carry.
 * Differences: tiles carry one socket label per side (adjacent sides must match), the grid may have holes (mask), cells may be restricted up front,
 * there is no backtracking (restart with the next sub-seed, up to `tries`), then a fallback fill, so the result is always complete.
 * Pure, no three.js. All tile data lives in JSON (styles/modernWfc.json), this file only holds the solver.
 *
 * solve({ w, h, tiles, rng, mask, domain, edge, joins, tries, fallback }) -> { cells, ok, tries }
 *   tiles     [{ id, w, sock: [+x, -x, +y, -y] }] (labels are strings; direction order 0:+x 1:-x 2:+y 3:-y), `w` is the weight
 *   rng       () -> 0..1; each try draws its own sub-seed from it, so one bad try never changes the next try's stream shape
 *   mask      Uint8Array w*h, 0 = no cell (outside the shape, or a cell somebody else occupies); null = every cell
 *   domain    (x, y) -> array of allowed tile ids, or null for all
 *   edge      label a missing neighbour (grid border, masked cell) shows to the tile; null = no constraint there
 *   joins     { label: [labels that also match it] }; equal labels always match
 *   tries     restarts before the fallback (default 10)
 *   fallback  tile id every non-masked cell gets when all tries fail (ok = false)
 *   cells[y * w + x] = tile id, null for masked cells
 */
const DX = [1, -1, 0, 0];
const DY = [0, 0, 1, -1];
const OPP = [1, 0, 3, 2];
const TABLES = new Map();

export function solve(o) {
 const { w, h, tiles, rng } = o;
 const tries = o.tries ?? 10;
 const n = tiles.length;
 const joins = o.joins || {};
 const match = (a, b) => a === b || (joins[a] && joins[a].includes(b)) || (joins[b] && joins[b].includes(a));
 /* ok[t][d][u]: tile u may sit on side d of tile t; supp[d][u]: the tiles that may have u on their side d. Cached per socket layout (weights do not matter) */
 const key = tiles.map(t => t.sock.join('|')).join(';') + JSON.stringify(joins);
 let tab = TABLES.get(key);
 if (!tab) {
  const ok = tiles.map(t => [0, 1, 2, 3].map(d => tiles.map(u => match(t.sock[d], u.sock[OPP[d]]))));
  const supp = [0, 1, 2, 3].map(d => tiles.map((_, u) => tiles.map((_, t) => t).filter(t => ok[t][d][u])));
  tab = { ok, supp };
  if (TABLES.size > 64) TABLES.clear();
  TABLES.set(key, tab);
 }
 const { supp } = tab;
 const mask = o.mask || null;
 const live = i => !mask || mask[i] === 1;
 const out = new Array(w * h).fill(null);
 const fill = id => {
  for (let i = 0; i < w * h; i++) out[i] = live(i) ? id : null;
  return out.slice();
 };
 const cellsN = [];
 for (let i = 0; i < w * h; i++) if (live(i)) cellsN.push(i);
 if (!cellsN.length) return { cells: out, ok: true, tries: 0 };

 /* initial domains: the cell's own restriction and the border label */
 const init = new Array(w * h).fill(null);
 for (const i of cellsN) {
  const x = i % w;
  const y = (i / w) | 0;
  const allow = o.domain ? o.domain(x, y) : null;
  const dom = new Uint8Array(n);
  for (let t = 0; t < n; t++) {
   if (allow && !allow.includes(tiles[t].id)) continue;
   if (!(tiles[t].w > 0)) continue;
   let good = true;
   if (o.edge != null) {
    for (let d = 0; d < 4 && good; d++) {
     const nx = x + DX[d];
     const ny = y + DY[d];
     if ((nx < 0 || ny < 0 || nx >= w || ny >= h || !live(ny * w + nx)) && !match(tiles[t].sock[d], o.edge)) good = false;
    }
   }
   if (good) dom[t] = 1;
  }
  init[i] = dom;
 }

 for (let attempt = 0; attempt < tries; attempt++) {
  const r = sub(rng());
  const dom = init.map(d => (d ? d.slice() : null));
  const cnt = new Array(w * h).fill(0);
  for (const i of cellsN) cnt[i] = dom[i].reduce((s, v) => s + v, 0);
  let dead = cellsN.some(i => cnt[i] === 0);
  /* propagate from `stack`; false on contradiction */
  const propagate = stack => {
   while (stack.length) {
    const i = stack.pop();
    const x = i % w;
    const y = (i / w) | 0;
    for (let d = 0; d < 4; d++) {
     const nx = x + DX[d];
     const ny = y + DY[d];
     if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
     const j = ny * w + nx;
     if (!live(j)) continue;
     let changed = false;
     for (let u = 0; u < n; u++) {
      if (!dom[j][u]) continue;
      const sl = supp[d][u];
      let sup = false;
      for (let q = 0; q < sl.length; q++) {
       if (dom[i][sl[q]]) {
        sup = true;
        break;
       }
      }
      if (!sup) {
       dom[j][u] = 0;
       cnt[j]--;
       changed = true;
      }
     }
     if (cnt[j] === 0) return false;
     if (changed) stack.push(j);
    }
   }
   return true;
  };
  if (!dead && !propagate(cellsN.slice())) dead = true;
  while (!dead) {
   /* lowest-entropy undecided cell (tiny rng noise breaks ties) */
   let best = -1;
   let be = Infinity;
   for (const i of cellsN) {
    if (cnt[i] <= 1) continue;
    let s = 0;
    let sl = 0;
    for (let t = 0; t < n; t++) {
     if (!dom[i][t]) continue;
     s += tiles[t].w;
     sl += tiles[t].w * Math.log(tiles[t].w);
    }
    const e = Math.log(s) - sl / s + r() * 1e-6;
    if (e < be) {
     be = e;
     best = i;
    }
   }
   if (best < 0) break;
   let s = 0;
   for (let t = 0; t < n; t++) if (dom[best][t]) s += tiles[t].w;
   let q = r() * s;
   let pick = -1;
   for (let t = 0; t < n && pick < 0; t++) {
    if (!dom[best][t]) continue;
    q -= tiles[t].w;
    if (q <= 0) pick = t;
   }
   if (pick < 0) for (let t = n - 1; t >= 0 && pick < 0; t--) if (dom[best][t]) pick = t;
   for (let t = 0; t < n; t++) dom[best][t] = t === pick ? 1 : 0;
   cnt[best] = 1;
   if (!propagate([best])) dead = true;
  }
  if (!dead) {
   for (let i = 0; i < w * h; i++) out[i] = live(i) ? tiles[dom[i].indexOf(1)].id : null;
   return { cells: out, ok: true, tries: attempt + 1 };
  }
 }
 return { cells: fill(o.fallback ?? tiles[0].id), ok: false, tries };
}

/* independent rng stream per try from one draw (mulberry32) */
function sub(seedDraw) {
 let a = (Math.floor(seedDraw * 4294967296) ^ 0x9e3779b9) >>> 0;
 return () => {
  a = (a + 0x6d2b79f5) >>> 0;
  let t = a;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
 };
}

/*
 * expandTiles(def) -> tiles[]  : JSON tile defs to solver tiles.
 *   { id, w, sock:[+x,-x,+y,-y], rolls?: [[nx,px],...] }  `rolls` makes one tile per entry named id#k with the -x / +x sockets replaced (rhythm roles)
 *   `kind` and any other keys are kept on the tile for the caller.
 */
export function expandTiles(defs) {
 const out = [];
 for (const t of defs) {
  if (!t.rolls) {
   out.push({ ...t, sock: t.sock.slice() });
   continue;
  }
  t.rolls.forEach((r, k) => {
   const sock = t.sock.slice();
   sock[1] = r[0];
   sock[0] = r[1];
   out.push({ ...t, id: t.id + '#' + k, base: t.id, sock, w: t.w * (r[2] ?? 1), rolls: undefined });
  });
 }
 return out;
}
