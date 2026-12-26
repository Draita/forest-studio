/* Phase 5 atmosphere for the 10 km world: valley fog and low cloud, read by every fog law (fog.js editor haze, live/pipe.js analytic fog, live/froxel.js grid).
   Valley fog: the height-fog layer (FB0 .. FTOP, set around the camera target by fog.js applyFog) is shifted at each xz by how far a low-pass of the macro terrain
   (about 1.2 km wide) sits above or below its value at the camera target, so the layer drapes over the broad land: valleys hold their own fog, a valley 300 m
   below the window is no longer buried under 300 m of full-density fog, and the ridges between them stand clear.
   Low cloud: one more layer, a band from snowline - 60 m to snowline + 140 m (scene y) with broken cover (two noise octaves, 2-3 km patches), thickest in its middle.
   Both are off (FVK = CLD = 0, the shaders' results unchanged) when the world is off. Pure data + uniforms; world.js publish fills them. */
import * as THREE from 'three/webgpu';
import { uniform, texture, vec2, float, mix, renderGroup } from 'three/tsl';
import { makeCoverData, coverMean, WAVE, WLO, WHI, buildFar, farAt, farW, bandRange, FARK, FN, FH, FB0, FB1 } from './cloudLayer.js';
import { N, CELL, HALF } from './height.js';

export const VN = 128, /* low-pass texture size over the macro world (78 m texels) */
 CLN = 128, /* cloud cover texture, tiled every CLT m */
 CLT = 12000,
 CL0 = -250, /* the cloud band around the snowline (m): 500 m deep and thin, so a ray grazing its base or top fades over ~200 m instead of cutting a ridge in a hard line */
 CL1 = 250;
const rU = v => uniform(v).setGroup(renderGroup);
const vData = new Float32Array(VN * VN);
export const valleyTex = new THREE.DataTexture(vData, VN, VN, THREE.RedFormat, THREE.FloatType);
valleyTex.minFilter = valleyTex.magFilter = THREE.LinearFilter;
valleyTex.wrapS = valleyTex.wrapT = THREE.ClampToEdgeWrapping;
valleyTex.needsUpdate = true;
const cData = makeCoverData(); /* macro/cloudLayer.js: the one definition (the CPU picture in tools/graph/cloud-edge-check.mjs reads it too) */
export const cloudTex = new THREE.DataTexture(cData, CLN, CLN, THREE.RedFormat, THREE.FloatType);
cloudTex.minFilter = cloudTex.magFilter = THREE.LinearFilter;
cloudTex.wrapS = cloudTex.wrapT = THREE.RepeatWrapping;
cloudTex.needsUpdate = true;

/* render-group uniforms (written every render call); froxel.js mirrors them for its compute pass */
export const FVK = rU(0), /* valley fog on (1) / off (0) */
 FVO = rU(0), /* the low-pass at the camera target (scene y): the offset there is 0, so the fog by the camera is as before */
 FVW = rU(new THREE.Vector2()), /* window centre in macro coordinates (wx, wz) */
 CLD = rU(0), /* low-cloud extinction (1/m) at full cover, 0 = off */
 CLV = rU(new THREE.Vector4()), /* the lowest and highest low-passed land (altitude minus L0): near (x, y), far (z, w): the band's possible range */
 CLY = rU(new THREE.Vector2(1e5, 1e5)); /* the cloud band, scene y */

/* the fog layer's shift (m) at a scene xz (TSL vec2), from the uniforms given (the froxel passes its mirrors) */
export const valleyOff = (xz, u = { FVK, FVO, FVW }) => texture(valleyTex, xz.add(u.FVW).add(HALF).div(2 * HALF)).r.sub(u.FVO).mul(u.FVK);
/* cloud cover 0..1 at a scene xz: patches, about 45 % of the sky covered */
export const cloudCover = xz => texture(cloudTex, xz.div(CLT)).r.smoothstep(0.47, 0.62);
export const CMEAN = coverMean(cData); /* the mean cover: a segment much longer than the cover's pattern reads this, not one sample */
/* cover and base/top for a segment of length L (m): beyond the pattern size (1.5 - 6 km) the cover goes to its mean and the waves to zero by length */
export const softOf = L => L.sub(1500).div(4500).clamp(0, 1).smoothstep(0, 1);
export const cloudCoverSoft = (xz, soft) => mix(cloudCover(xz), float(CMEAN), soft);
/* the ray's range of heights where the band can be at all (scene y): the nominal band widened by the waves' extremes and the land's low-pass range seen from the camera target (FVO) */
export const cloudYRange = () => ({ lo: CLY.x.sub(WLO).add(CLV.x.sub(FVO).min(CLV.z.sub(FVO).mul(FARK)).min(0).mul(WAVE.vb)), hi: CLY.y.add(WHI).add(CLV.y.sub(FVO).max(CLV.w.sub(FVO).mul(FARK)).max(0).mul(WAVE.vt)) });
/* cloud density profile across the band, 0..1 (a smooth bump, thickest in the middle) */
/* the band's base and top at a scene xz (cloudLayer.js boundsAt): broad waves, lumps, a ragged top, and the band follows the broad land (vo = valleyOff there); u.CLY = the nominal band */
const wv = (xz, a, soft = float(0)) => texture(cloudTex, xz.div(CLT).mul(a[2]).add(vec2(a[0], a[1]))).r.sub(0.5).mul(a[3] * 2).mul(float(1).sub(soft));
export const cloudBounds = (xz, vo, u = { CLY }, soft = float(0)) => { const b0 = u.CLY.x.add(wv(xz, WAVE.b1, soft)).add(wv(xz, WAVE.b2, soft)).add(vo.mul(WAVE.vb)); return { b0, b1: u.CLY.y.add(wv(xz, WAVE.t1, soft)).add(wv(xz, WAVE.t2, soft)).add(vo.mul(WAVE.vt)).max(b0.add(WAVE.minThick)) }; };
export const cloudBand = (y, bd) => { const t = y.sub(bd.b0).div(bd.b1.sub(bd.b0)).clamp(0, 1); return t.mul(t.oneMinus()).mul(4); };

/* the far land's low-pass (the horizon ring, cloudLayer.js buildFar), altitude minus L0 like valleyTex */
const fData = new Float32Array(FN * FN);
export const farTex = new THREE.DataTexture(fData, FN, FN, THREE.RedFormat, THREE.FloatType);
farTex.minFilter = farTex.magFilter = THREE.LinearFilter;
farTex.wrapS = farTex.wrapT = THREE.ClampToEdgeWrapping;
farTex.needsUpdate = true;
/* the valley offset the cloud band clings to: the near texture inside the 10 km square, the far one beyond (blended over 4.5 - 6 km from the square's centre) */
export const cloudVo = (xz, u = { FVK, FVO, FVW }) => {
 const m = xz.add(u.FVW), t = m.abs().x.max(m.abs().y).sub(FB0).div(FB1 - FB0).clamp(0, 1), w = t.mul(t).mul(float(3).sub(t.mul(2)));
 return mix(valleyOff(xz, u), texture(farTex, m.add(FH).div(2 * FH)).r.sub(u.FVO).mul(u.FVK).mul(FARK), w);
};

/* CPU side. lp = the low-passed macro heights (altitude, m) on the VN² grid, the same field the texture holds */
let lp = null, W0 = { wx: 0, wz: 0, L0: 0 };
export const lowPass = g => {
 /* 501² at 20 m -> VN² by area average, then 3 box passes of radius 3 texels (about a 1.2 km wide Gaussian) */
 const o = new Float32Array(VN * VN), s = (N - 1) / VN;
 for (let j = 0; j < VN; j++) for (let i = 0; i < VN; i++) {
  let a = 0, c = 0;
  for (let y = Math.floor(j * s); y <= Math.min(N - 1, Math.ceil((j + 1) * s)); y++) for (let x = Math.floor(i * s); x <= Math.min(N - 1, Math.ceil((i + 1) * s)); x++) (a += g.h[y * N + x]), c++;
  o[j * VN + i] = a / c;
 }
 const t = new Float32Array(VN * VN), R = 3;
 for (let p = 0; p < 3; p++) for (const [dx, dy] of [[1, 0], [0, 1]]) {
  for (let j = 0; j < VN; j++) for (let i = 0; i < VN; i++) {
   let a = 0, c = 0;
   for (let k = -R; k <= R; k++) { const x = i + dx * k, y = j + dy * k; if (x >= 0 && y >= 0 && x < VN && y < VN) (a += o[y * VN + x]), c++; }
   t[j * VN + i] = a / c;
  }
  o.set(t);
 }
 return o;
};
/* bilinear read of lp at a scene xz (texel centres as the GPU's LinearFilter + ClampToEdge) */
export const valleyAt = (x, z) => {
 if (!lp) return 0;
 const u = Math.min(VN - 1, Math.max(0, ((x + W0.wx + HALF) / (2 * HALF)) * VN - 0.5)), v = Math.min(VN - 1, Math.max(0, ((z + W0.wz + HALF) / (2 * HALF)) * VN - 0.5));
 const i = Math.min(VN - 2, u | 0), j = Math.min(VN - 2, v | 0), fx = u - i, fz = v - j, q = j * VN + i;
 return (lp[q] * (1 - fx) + lp[q + 1] * fx) * (1 - fz) + (lp[q + VN] * (1 - fx) + lp[q + VN + 1] * fx) * fz - W0.L0;
};
/* world.js publish: g = macro grid (null = world off), the window and the snowline */
export const setAtmos = (g, wx = 0, wz = 0, L0 = 0, snowline = 1300, cloud = 0.5, hz = null) => {
 lp = g ? lowPass(g) : null;
 land++;
 W0 = { wx, wz, L0 };
 if (lp) vData.set(lp.map(h => h - L0));
 if (g && hz) { fData.set(buildFar(hz, g, wx, wz).map(h => h - L0)); farTex.needsUpdate = true; } else if (g) { fData.fill(0); farTex.needsUpdate = true; }
 if (lp) { let lo = 1e9, hi = -1e9, fl = 1e9, fh = -1e9; for (const h of lp) (lo = Math.min(lo, h - L0)), (hi = Math.max(hi, h - L0)); for (const h of fData) (fl = Math.min(fl, h)), (fh = Math.max(fh, h)); CLV.value.set(lo, hi, fl, fh); }
 valleyTex.needsUpdate = true;
 FVK.value = lp ? 1 : 0;
 FVW.value.set(wx, wz);
 setCloud(cloud);
 CLY.value.set(snowline - L0 + CL0, snowline - L0 + CL1);
};
/* S.world.lowCloud 0..1 -> the band's peak extinction at full cover (0.3: a horizontal ray through 4 km of the covered band's middle keeps ~5 %, through its outer 100 m ~60 %) */
export const setCloud = k => (CLD.value = lp ? 0.0025 * k : 0);
/* fog.js applyFog: the reference at the camera target */
export const setValleyRef = (x, z) => (FVO.value = lp ? valleyAt(x, z) : 0);
/* the low-passed land (scene heights, VN x VN over the 10 km square), its reference and reach, for Render's height fog (macro/cloudRender.js); null = world off */
export const valleyNow = () => (lp ? { data: vData, vo0: FVO.value, wx: W0.wx, wz: W0.wz, lo: CLV.value.x - FVO.value, hi: CLV.value.y - FVO.value, land } : null);
/* the band as cloudLayer.js functions take it, with the values the shaders read now (macro/cloudVeil.js: Render's map of it); null = no low cloud. land = a counter that moves with the terrain */
let land = 0;
export const bandNow = () => {
 if (!lp || !(CLD.value > 0)) return null;
 const vo0 = FVO.value, near = (x, z) => valleyAt(x, z) - vo0;
 return {
  D: cData, cld: CLD.value, c0: CLY.value.x, c1: CLY.value.y, cmean: CMEAN, land, vo0, wx: W0.wx, wz: W0.wz,
  voAt: (x, z) => { const X = x + W0.wx, Z = z + W0.wz, w = farW(X, Z); return (w < 1 ? near(x, z) * (1 - w) : 0) + (w > 0 ? (farAt(fData, X, Z) - vo0) * FARK * w : 0); },
  yr: bandRange(CLY.value.x, CLY.value.y, Math.min(CLV.value.x - vo0, (CLV.value.z - vo0) * FARK), Math.max(CLV.value.y - vo0, (CLV.value.w - vo0) * FARK))
 };
};
