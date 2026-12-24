/* Snow sparkle: geometric specular AA plus stochastic glints for TSL materials.
 * Opt-in: main.js applies it to the terrain snow in Live quality.
 * roughnessAA: screen-space normal-variance widening of roughness, reimplemented from
 *   Tokuyoshi & Kaplanyan 2019, "Improved Geometric Specular Antialiasing" (I3D), which builds
 *   on Kaplanyan et al. 2016, "Filtering Distributions of Normals for Shading Antialiasing" (HPG).
 * glint: per-cell random microfacet normal on a world-space grid (~3 mm cells), a discrete
 *   stochastic microfacet idea after Jakob et al. 2014, "Discrete Stochastic Microfacet Models".
 *   Pure function of world position: no time, no Math.random, so it is stable frame to frame.
 */
import {
  Fn, float, vec3, smoothstep, mix, dFdx, dFdy, normalView, normalWorld, positionWorld, cameraPosition,
  normalize, reflect, dot, pow, clamp, min, max, floor, fract, select, fwidth, length, log2, exp2, ceil, materialRoughness
} from 'three/tsl';

const SIGMA2 = 0.5;   /* variance scale, Tokuyoshi & Kaplanyan 2019 */
const KAPPA = 0.18;   /* kernel roughness clamp */
const CELLS = 300;    /* grid cells per metre: 1/300 m = 3.3 mm */
const SHARP = 300;    /* exponent of the sun lobe on the micro normal */

/* Hoskins hash (Dave Hoskins, "Hash without Sine"), vec3 -> [0,1) */
export const hash13 = Fn(([p]) => {
  const p3 = fract(p.mul(vec3(0.1031, 0.103, 0.0973)));
  const q = p3.add(dot(p3, p3.zyx.add(31.32)));
  return fract(q.x.add(q.y).mul(q.z));
});

/* Specular AA: widen alpha^2 by the screen-space normal variance. Returns roughness. */
export const roughnessAA = Fn(({ roughness, normal }) => {
  const dnx = dFdx(normal);
  const dny = dFdy(normal);
  const variance = dot(dnx, dnx).add(dot(dny, dny)).mul(SIGMA2);
  const kernel = min(variance.mul(2), KAPPA);
  const alpha = roughness.mul(roughness);
  const alpha2 = clamp(alpha.mul(alpha).add(kernel), 0, 1);
  return pow(alpha2, 0.25);
});

/* Stochastic snow glint: scalar intensity, 0 except in cells whose random micro normal
 * reflects the sun into the eye. density = fraction of cells that sparkle. */
export const glint = ({ roughness, worldPos = positionWorld, density = 1, size = 0.25, sunDir, sharp = SHARP, fixedCells = false, spreadMax = 0.5, vis = 1 }) => {
  /* cell size follows the pixel footprint (power-of-two steps, so cells never pop): far snow gets coarse glints instead of sub-pixel shimmer */
  const ideal = 1 / CELLS;
  const fp = length(fwidth(worldPos));
  const cs = fixedCells ? float(ideal) : exp2(ceil(log2(max(fp.mul(1.5).div(ideal), 1)))).mul(ideal);
  const cell = floor(worldPos.div(cs));
  const h1 = hash13(cell);
  const h2 = hash13(cell.add(vec3(17.1, 3.7, 9.2)));
  const h3 = hash13(cell.add(vec3(5.3, 11.9, 2.1)));
  const h4 = hash13(cell.add(vec3(23.4, 7.7, 13.6)));
  const dir = vec3(h1.mul(2).sub(1), h2.mul(2).sub(1), h3.mul(2).sub(1));
  const spread = min(float(size).mul(roughness), float(spreadMax));
  const micro = normalize(normalWorld.add(dir.mul(spread)));
  const view = normalize(cameraPosition.sub(worldPos));
  const r = reflect(view.negate(), micro);
  const lobe = clamp(dot(r, normalize(vec3(sunDir))), 0, 1);
  const on = select(h4.lessThan(float(density)), 1, 0);
  /* vis = the sun's visibility at this point (shadow map x overcast dimming): a glint is a reflection of the sun, so no sun, no glint */
  return pow(lobe, float(sharp)).mul(on).mul(vis);
};

/* Opt-in helper: sets roughnessNode (AA) and adds sun glint to emissiveNode. */
export const applySnowSparkle = (material, { sunDir, strength = 1, sunColor = vec3(1, 0.95, 0.85), density = 1, size = 0.25, pin = null, vis = 1 } = {}) => {
  const base = material.roughnessNode || materialRoughness;
  material.roughnessNode = roughnessAA({ roughness: base, normal: normalView });
  const g = pin ? pinGlint(pin, sunDir).mul(vis) : glint({ roughness: base, density, size, sunDir, vis });
  const sun = vec3(sunColor).mul(g).mul(float(strength));
  material.emissiveNode = material.emissiveNode ? material.emissiveNode.add(sun) : sun;
  material.needsUpdate = true;
  return material;
};

/* Pin-point sparkle shared by every snow surface (street, roofs, props, terrain): fixed ~3 mm cells, a very narrow lobe, weighted toward grazing view and sun-facing normals, amplitude
 * (not cell size) faded by the pixel footprint so far / blurred snow never turns into discs. K = paving.json snowLook.sparkle (density, sharp, grazeMin, graze, shadeLo, shadeHi, fadeLo, fadeHi, roughness).
 * Returns a scalar, multiply by sun colour and K.strength yourself. */
export const pinGlint = (K, sunDir) => {
  const fp = length(fwidth(positionWorld));
  const view = normalize(cameraPosition.sub(positionWorld));
  const g = glint({ roughness: float(1), size: K.spread, spreadMax: K.spread, density: K.density, sunDir, sharp: K.sharp, fixedCells: true });
  const graze = mix(float(K.grazeMin), float(1), pow(float(1).sub(clamp(dot(normalWorld, view), 0, 1)), K.graze));
  const sunLit = smoothstep(K.shadeLo, K.shadeHi, dot(normalWorld, normalize(vec3(sunDir))));
  return g.mul(float(1).sub(smoothstep(K.fadeLo, K.fadeHi, fp))).mul(graze).mul(sunLit);
};
