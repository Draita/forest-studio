/* townGrid - the spatial hash of one town layer (footprints, wall ribbons, street ribbons; sinks/city.js applyTown) and the "no ground cover here" test of the plants (townNoGrow).
   Group-local x / z. No three.js, so tools/graph checks run it headless. */
import CLEAR from './townClear.json' with { type: 'json' };

export const CELL = 4;
export const cellKey = (i, j) => i * 73856093 ^ j * 19349663;
export function gridAdd(grid, x0, z0, x1, z1, item, pad = 0) {
 for (let i = Math.floor((Math.min(x0, x1) - pad) / CELL); i <= Math.floor((Math.max(x0, x1) + pad) / CELL); i++) {
  for (let j = Math.floor((Math.min(z0, z1) - pad) / CELL); j <= Math.floor((Math.max(z0, z1) + pad) / CELL); j++) {
   const k = cellKey(i, j);
   const a = grid.get(k);
   if (a) a.push(item);
   else grid.set(k, [item]);
  }
 }
}
export const segPt = (px, pz, a, b) => {
 const dx = b[0] - a[0];
 const dz = b[1] - a[1];
 const l2 = dx * dx + dz * dz || 1;
 const t = Math.max(0, Math.min(1, ((px - a[0]) * dx + (pz - a[1]) * dz) / l2));
 return [a[0] + dx * t, a[1] + dz * t];
};
export const inside = (x, z, p) => {
 let c = false;
 for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
  if (p[i][1] > z !== p[j][1] > z && x < ((p[j][0] - p[i][0]) * (z - p[i][1])) / (p[j][1] - p[i][1]) + p[i][0]) c = !c;
 }
 return c;
};

/* fill st.grid (footprints + wall segs) and st.streetGrid (street ribbons) of a town sink state */
export function fillTownGrids(st, specs, segs, S, wallT) {
 st.grid = new Map();
 st.streetGrid = new Map();
 for (const s of specs) {
  const p = s.footprint;
  const xs = p.map(q => q[0]);
  const zs = p.map(q => q[1]);
  gridAdd(st.grid, Math.min(...xs), Math.min(...zs), Math.max(...xs), Math.max(...zs), { poly: p });
 }
 for (const [a, b] of segs) gridAdd(st.grid, a[0], a[1], b[0], b[1], { seg: [a, b], t: wallT / 2 }, wallT);
 if (S?.edges) {
  for (const e of S.edges) {
   const a = S.verts[e.a];
   const b = S.verts[e.b];
   gridAdd(st.streetGrid, a[0], a[1], b[0], b[1], { seg: [a, b], t: e.w / 2 }, e.w);
  }
 }
}

/* true when ground cover must not grow at (x, z) (group-local): on / near a street ribbon, the plaza, a building footprint (wall-foot margin) and, in an old town
   (era old, or inside the old core of a mixed one), the yard band round the buildings. Margins: townClear.json */
export function townNoGrow(st, x, z, C = CLEAR) {
 if (!st) return false;
 const old = st.era === 'old' || (st.era === 'mixed' && Math.hypot(x, z) < st.coreR);
 const reach = Math.max(C.street, C.footprint, old ? C.oldYard : 0);
 const i0 = Math.floor((x - reach) / CELL);
 const i1 = Math.floor((x + reach) / CELL);
 const j0 = Math.floor((z - reach) / CELL);
 const j1 = Math.floor((z + reach) / CELL);
 for (let i = i0; i <= i1; i++) {
  for (let j = j0; j <= j1; j++) {
   const k = cellKey(i, j);
   for (const it of st.streetGrid.get(k) || []) {
    const q = segPt(x, z, it.seg[0], it.seg[1]);
    if (Math.hypot(x - q[0], z - q[1]) < it.t + C.street) return true;
   }
   for (const it of st.grid.get(k) || []) {
    const m = old ? Math.max(C.footprint, C.oldYard) : C.footprint;
    if (it.seg) {
     const q = segPt(x, z, it.seg[0], it.seg[1]);
     if (Math.hypot(x - q[0], z - q[1]) < it.t + C.footprint) return true;
     continue;
    }
    if (inside(x, z, it.poly)) return true;
    for (let n = 0; n < it.poly.length; n++) {
     const q = segPt(x, z, it.poly[n], it.poly[(n + 1) % it.poly.length]);
     if (Math.hypot(x - q[0], z - q[1]) < m) return true;
    }
   }
  }
 }
 if (st.plaza) {
  if (inside(x, z, st.plaza)) return true;
  for (let n = 0; n < st.plaza.length; n++) {
   const q = segPt(x, z, st.plaza[n], st.plaza[(n + 1) % st.plaza.length]);
   if (Math.hypot(x - q[0], z - q[1]) < C.plaza) return true;
  }
 }
 return false;
}
