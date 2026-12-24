/* softNormals.js - blur the vertex normals of a snow ground mesh over a radius r (m, xz distance, linear falloff), only among near-flat vertices (normal y >= flat), so the broad planar facets copied from the
   3 m terrain grid shade as one soft surface while kerbs, banks and walls keep their edges. Tuning: paving.json "softN" { r, flat }. */
export function softNormals(g, r, flat, yMix = 0) {
 const P = g.attributes.position;
 const N = g.attributes.normal;
 const n = P.count;
 const cell = r;
 const key = (i, k) => i * 73856093 ^ k * 19349663;
 const grid = new Map();
 for (let i = 0; i < n; i++) {
  if (N.getY(i) < flat) continue;
  const k = key(Math.floor(P.getX(i) / cell), Math.floor(P.getZ(i) / cell));
  let a = grid.get(k);
  if (!a) grid.set(k, (a = []));
  a.push(i);
 }
 const out = new Float32Array(n * 3);
 const yy = new Float32Array(n);
 for (let i = 0; i < n; i++) {
  const x = P.getX(i);
  const z = P.getZ(i);
  if (N.getY(i) < flat) {
   out.set([N.getX(i), N.getY(i), N.getZ(i)], i * 3);
   yy[i] = P.getY(i);
   continue;
  }
  let sx = 0;
  let sy = 0;
  let sz = 0;
  let sw = 0;
  let sh = 0;
  const ci = Math.floor(x / cell);
  const ck = Math.floor(z / cell);
  for (let a = -1; a <= 1; a++)
   for (let b = -1; b <= 1; b++) {
    const list = grid.get(key(ci + a, ck + b));
    if (!list) continue;
    for (const j of list) {
     const w = 1 - Math.hypot(P.getX(j) - x, P.getZ(j) - z) / r;
     if (w <= 0) continue;
     sx += N.getX(j) * w;
     sy += N.getY(j) * w;
     sz += N.getZ(j) * w;
     sw += w;
     sh += P.getY(j) * w;
    }
   }
  yy[i] = P.getY(i) + yMix * (sh / (sw || 1) - P.getY(i));
  const l = Math.hypot(sx, sy, sz) || 1;
  out.set([sx / l, sy / l, sz / l], i * 3);
 }
 N.array.set(out);
 if (yMix) {
  for (let i = 0; i < n; i++) P.setY(i, yy[i]);
  P.needsUpdate = true;
  g.computeVertexNormals();
  g.computeBoundingSphere();
 }
 N.needsUpdate = true;
}
