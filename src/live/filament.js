// Ported from Google Filament (Apache-2.0), https://github.com/google/filament
// Licensed under the Apache License, Version 2.0, http://www.apache.org/licenses/LICENSE-2.0
// Source: shaders/src/surface_ambient_occlusion.fs
// Filament GLSL translated to three.js TSL. Engine uniforms are replaced by parameters.
import { Fn, float, vec3, abs, acos, clamp, dot, exp2, max, min, mix, pow, select, smoothstep, sqrt } from 'three/tsl';

// Specular AO modes (Filament SPECULAR_AMBIENT_OCCLUSION)
export const SPECULAR_AO_OFF = 0;
export const SPECULAR_AO_SIMPLE = 1;
export const SPECULAR_AO_BENT_NORMALS = 2;

const sq = (x) => x.mul(x);
const acosFast = (x) => acos(clamp(x, -1.0, 1.0));

// Lagarde and de Rousiers 2014, "Moving Frostbite to PBR"
export const SpecularAO_Lagarde = Fn(([NoV, visibility, roughness]) => {
  const e = exp2(roughness.mul(-16.0).sub(1.0));
  return clamp(pow(NoV.add(visibility), e).sub(1.0).add(visibility), 0.0, 1.0);
});

// Oat and Sander 2007, "Ambient Aperture Lighting"; approximation from Jimenez et al. 2016.
// The 2*PI factor is dropped, as in Filament (it cancels in SpecularAO_Cones).
export const sphericalCapsIntersection = Fn(([cosCap1, cosCap2, cosDistance]) => {
  const r1 = acosFast(cosCap1);
  const r2 = acosFast(cosCap2);
  const d = acosFast(cosDistance);
  const cMax = max(cosCap1, cosCap2);
  const v1 = float(1.0).sub(cMax);
  const delta = abs(r1.sub(r2));
  const x = float(1.0).sub(clamp(d.sub(delta).div(max(r1.add(r2).sub(delta), 1e-4)), 0.0, 1.0));
  const area = sq(x).mul(x.mul(-2.0).add(3.0));
  const v3 = area.mul(float(1.0).sub(cMax));
  return select(min(r1, r2).lessThanEqual(max(r1, r2).sub(d)), v1, select(r1.add(r2).lessThanEqual(d), 0.0, v3));
});

// Jimenez et al. 2016, "Practical Realtime Strategies for Accurate Indirect Occlusion"
// reflected = shading reflection vector (view or world, same space as bentNormal).
export const SpecularAO_Cones = Fn(([bentNormal, reflected, visibility, roughness]) => {
  const cosAv = sqrt(float(1.0).sub(clamp(visibility, 0.0, 1.0)));
  const cosAs = exp2(sq(roughness).mul(-3.321928));
  const cosB = dot(bentNormal, reflected);
  // guard: 1 - cosAs is 0 at roughness 0 (Filament divides by it unguarded)
  const ao = sphericalCapsIntersection(cosAv, cosAs, cosB).div(max(float(1.0).sub(cosAs), 1e-4));
  return mix(1.0, ao, smoothstep(0.01, 0.09, roughness));
});

// Filament specularAO(), minus the SSAO texture and screen-space bent-normal blend.
// mode: SPECULAR_AO_OFF | SPECULAR_AO_SIMPLE | SPECULAR_AO_BENT_NORMALS (needs bentNormal + reflected).
export const specularAO = (NoV, visibility, roughness, { mode = SPECULAR_AO_SIMPLE, bentNormal, reflected } = {}) => {
  if (mode === SPECULAR_AO_OFF) return float(1.0);
  if (mode === SPECULAR_AO_SIMPLE) return SpecularAO_Lagarde(NoV, visibility, roughness);
  return SpecularAO_Cones(bentNormal, reflected, visibility, roughness);
};

// Jimenez et al. 2016 polynomial. Multi-bounce is on (Filament default), so singleBounceAO is always 1.
export const gtaoMultiBounce = Fn(([visibility, albedo]) => {
  const a = albedo.mul(2.0404).sub(0.3324);
  const b = albedo.mul(-4.7951).add(0.6417);
  const c = albedo.mul(2.7552).add(0.6903);
  return max(vec3(visibility), visibility.mul(a).add(b).mul(visibility).add(c).mul(visibility));
});

// Returns the colour multiplier. Filament mutates color in place: color = color.mul(multiBounceAO(v, albedo)).
export const multiBounceAO = (visibility, albedo) => gtaoMultiBounce(visibility, albedo);

// Returns the colour multiplier; 1 when specular AO is off (Filament gates on SPECULAR_AO != OFF).
export const multiBounceSpecularAO = (visibility, albedo, specMode = SPECULAR_AO_SIMPLE) => {
  if (specMode === SPECULAR_AO_OFF) return vec3(1.0);
  return gtaoMultiBounce(visibility, albedo);
};
