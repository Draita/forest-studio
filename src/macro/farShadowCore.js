/* Far tree shadows, the numbers and the same maths in plain JS (farShadow.js writes it in nodes; tools/graph/macro-far-shadow-check.mjs checks it here).
   The sun's shadow map only covers a box of +-60 m round the camera, so beyond it trees stand on evenly lit snow. The canopy map (canopy.js, shadowTex G = crown cover per 8 m texel, already in the ground
   shader) says where the stands are. A ground point is in a tree's shadow when a crown stands up-sun of it within the shadow's length L = crown height / (tan sun elevation - ground rise towards the sun),
   so the ground samples the cover at a few steps up-sun along L and darkens by how much crown it finds: nothing is drawn per tree, no new texture. It fades in where the real shadow box ends, out
   with distance, with the sun's share (shadowK), and where the ground is under the crowns themselves (the painted canopy is dark already). */
export const FS = {
 h: 17, /* mean crown top above the ground, m: the macro conifers are 14-30 m (trees.js HT) and the map says nothing of height */
 taps: 4, /* cover reads up-sun: at L/4, L/2, 3L/4, L */
 minL: 7, /* a shadow shorter than a texel and a half lies in the crowns' own paint: faded out under it */
 maxL: 150, /* low sun: the shadow of a stand stops being believable past it (and the map's mips blur it) */
 density: 0.55, /* the share of the light one tap of full cover takes */
 strength: 0.8, /* of the mountains' own shadow depth (shadowK) */
 box: [60, 85], /* the real shadow box's half width and where this one is whole */
 far: [450, 800], /* m from the camera: fully there, gone */
 tanMin: 0.05, /* the sun is never lower than this over the ground when sizing the shadow (2.9 degrees) */
 sunFade: [0.03, 0.12], /* tan elevation: no shadows at the horizon, whole from 7 degrees */
};
export const ss = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
/* d = unit direction to the sun (x, y, z); n = ground normal. Returns the unit up-sun direction on the ground, the tan elevation and the ground's rise towards the sun */
export function sunFrame(d, n) {
 const hl = Math.max(Math.hypot(d[0], d[2]), 1e-3), sh = [d[0] / hl, d[2] / hl];
 return { sh, tanE: d[1] / hl, rise: -(n[0] * sh[0] + n[2] * sh[1]) / Math.max(n[1], 0.2) };
}
export const shadowLength = (tanE, rise) => Math.min(FS.maxL, Math.max(0, FS.h / Math.max(tanE - rise, FS.tanMin)));
/* the share of the shadow box's weight at ground offset r = (x, z) from the box centre (the sun-facing frame: u across the sun, v along the slope of the light; the ground taken at the box centre's height) */
export function boxWeight(d, r) {
 const hl = Math.max(Math.hypot(d[0], d[2]), 1e-3), u = [d[2] / hl, -d[0] / hl], ru = r[0] * u[0] + r[1] * u[1], rv = d[1] * (r[0] * u[1] - r[1] * u[0]);
 return ss(FS.box[0], FS.box[1], Math.max(Math.abs(ru), Math.abs(rv)));
}
/* the factor on the ground's light: 1 in the sun, shadowK (0.45 in a full sun, 1 under a dull sky) under a tree's shadow. cover(x, z) reads the canopy map's G; p, boxC = scene xz; dist = from the camera */
export function farShadow({ cover, p, d, n, dist, boxC, shadowK }) {
 const { sh, tanE, rise } = sunFrame(d, n), L = shadowLength(tanE, rise);
 let free = 1;
 for (let k = 1; k <= FS.taps; k++) free *= 1 - FS.density * cover(p[0] + sh[0] * L * k / FS.taps, p[1] + sh[1] * L * k / FS.taps);
 const here = ss(0.3, 0.7, cover(p[0], p[1])), w = (1 - free) * (1 - here) * ss(FS.minL * 0.5, FS.minL * 1.5, L) * boxWeight(d, [p[0] - boxC[0], p[1] - boxC[1]]) * (1 - ss(FS.far[0], FS.far[1], dist)) * ss(FS.sunFade[0], FS.sunFade[1], tanE);
 return 1 + (shadowK - 1) * FS.strength * w;
}
/* the cost, counted from the maths above: texture reads per ground pixel (the 8 m map is the ground shader's own: no new sampler) and rough ALU */
export const COST = { reads: FS.taps + 1, newSamplers: 0, alu: 70 };
