// ---------- prevailing wind: one direction and force for the whole scene ----------
// The single source for everything wind-shaped: terrain drifts (H), tree-well lobes, the lake-bank skirt and ice drift fields, the snow textures' grain,
// plastered trunks and foot banks on trees (trees.js, windCol), and the bend of crowns and trunks (windBend). Scene state lives in S.wind
// ({ dir, force }); main.js pushes it here with setWind before anything that depends on it is rebuilt (buildTerrain), so readers never see S.
//
// WIND.a: the side the wind blows FROM, as an angle in the x-z plane (atan2(z, x), the frame H() and the tree geometry work in)
// WIND.f: force 0..1. 0 = still air (bare geometry, as before this setting existed); branch tips give first, past ~.4 whole trunks bow
// dir in S.wind is a compass bearing in degrees, the sun's azimuth convention (0 = toward +z, 90 = toward +x)
//
// Bending after Infinigen (BSD-3-Clause, https://github.com/princeton-vl/infinigen, src/infinigen/assets/scatters/utils/wind.py, wind_rotation):
// there each grass instance turns about the horizontal axis perpendicular to the wind, by an angle a noise field scales (its gusts). Here that
// rotation is frozen into the tree geometry and graded along the plant: a vertex moves downwind by an amount that grows with its distance from
// the trunk (limbs) and with height squared (trunk), scaled by a smooth noise field (the gust), and drops by the matching arc so limbs don't stretch.
export const WIND = { a: .52, f: 0 };
export const WIND_DEF = { dir: 90 - .52 * 180 / Math.PI, force: 0 }; // the direction every scene had while it was hard-coded (.52 rad), still air
export const setWind = ({ dir = WIND_DEF.dir, force = 0 } = {}) => { WIND.a = Math.PI / 2 - dir * Math.PI / 180; WIND.f = Math.min(1, Math.max(0, force)); };
export const windVec = () => [Math.cos(WIND.a), Math.sin(WIND.a)]; // unit vector toward the windward side, [x, z]
export const windKey = () => WIND.a.toFixed(4) + '|' + WIND.f.toFixed(3); // for caches of anything built from the wind

const ss = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
// bend a tree-local geometry (y up, trunk on the y axis, top = trunk height) downwind, in place; returns it. Same field for bark, twig cards,
// leaves and snow on them, so everything stays attached. Bounds only grow (callers size trees from boundingBox.max.y)
export function windBend(g, top) {
 const f = WIND.f, P = g?.attributes.position; if (!P || f <= 0) return g;
 const [cx, cz] = windVec(), ft = .16 * ss(.4, 1, f), fb = .35 * f, A = P.array;
 for (let i = 0; i < A.length; i += 3) {
  const x = A[i] / top, y = Math.max(0, A[i + 1] / top), z = A[i + 2] / top, rh = Math.hypot(x, z);
  const gust = .7 + .6 * (.5 + .5 * Math.sin(x * 7.3 + y * 5.1) * Math.sin(z * 6.7 - y * 4.3)); // frozen gust: neighbouring limbs give unevenly
  const dT = ft * y * y, dB = fb * rh * rh / (rh + .08) * ss(.03, .25, y) * gust, d = (dT + dB) * top;
  A[i] -= cx * d; A[i + 2] -= cz * d; A[i + 1] -= (dT * dT / (2 * Math.max(y, .05)) + dB * dB / (2 * (rh + .05))) * top;
 }
 P.needsUpdate = true; const bb = g.boundingBox?.clone(); g.computeBoundingBox(); if (bb) g.boundingBox.union(bb); g.computeBoundingSphere(); return g;
}
