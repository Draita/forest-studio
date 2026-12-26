/* Macro terrain chunks (plan 2b, 2d). Quadtree over the 10 km macro grid: 33^2 chunks, split while dist < 2.5 * size, 10 m skirts,
   a fixed pool of meshes sharing one index buffer (vertex buffers are rewritten in place), built in web workers (chunkWorker.js, chunkFill.js; the few touching the editable window on the main thread, one per frame), a coarse level-3 cover first so no frame has holes.
   macroMat = snowMat's look (snow textures, sheen, sss) with altitude / slope / wind layers as vertex tint (field.js layerCol, the same function the window tCol uses),
   the sun-shadow grid as a texture, and a discard where max(|x|, |z|) < 450 (the window draws there). Not built for the tracer: userData.noTrace, hidden while it walks the scene. */
import { NF, FCELL, FR, blur } from './fine.js';
import * as THREE from 'three/webgpu';
import { texture, attribute, vec3, vec2, uniform, positionWorld, normalWorld, cameraPosition, cameraViewMatrix, materialColor, materialNormal, materialClearcoat, float, smoothstep, mix, abs, max, step, length, vertexColor, dot, normalize, mx_noise_float, mx_worley_noise_float, mx_noise_vec3, bumpMap, transformNormalToView, dFdx, dFdy, cross, Fn, If, vec4 } from 'three/tsl';
import { snowMat, sssN, sunU } from '../snowmat.js';
import { macro, mx, onMacro, onShade } from './world.js';
import { MF } from './field.js';
import { N, HALF, CELL, plain } from './height.js';
import { ringTrace, shadowK } from './ring.js';
import { riverNodes, pixelM } from './riverPaint.js';
import { rockTrace, rocksFollow } from './rockMesh.js';
import { floorNodes, floorFollow } from './floor.js';
import { canopyJob, CM, CMJ, CROWNS, onCrowns, farCrown, SIDE, REACH } from './canopy.js';
import { S as AS } from '../state.js';
import { farEdgeSet } from './farEdge.js';
import { farTreeShadow } from './farShadow.js';
import { apronMesh, edgeNormals, APRON } from './apron.js';
import { footMul } from './footTex.js';
import { GT } from '../gen/terrain.js';
import { bumpN, groundN, Hg as HgGrid } from '../terrainField.js';
import { AS as ASSETS } from '../lib/tex.js';
import LOOK from './presets/look.json' with { type: 'json' };
import LOD from './presets/lod.json' with { type: 'json' };
import { sstep } from '../lib/util.js';
import { SK, skyK, skyKnum, skyTexPoint, skyOcc, multiBounce, skyLitFactor, fillSkyAttr, onSkyBake } from './skybake.js';

import { tracerOn, tracerFree } from './tracer.js';
import { BUMP, BUMP_LIM } from './tracerNormal.js';
import { steepMap } from './steepMap.js';
import { NC, NV, chunkIndex, selectChunks, baseChunks, wantWithBases, makeBook, ROOT } from './chunkgrid.js';
import { fillMacro, giveGround, inWindow } from './chunkFill.js';
import { makeMorph } from './chunkMorph.js';
import { setRockSky, rockSkyRefill, updateRockTiles, rockWantedList, rockWantSig, rockLive, rockLiveEpoch } from './rockTileMesh.js';
import { tileWant, chunkSink } from './rockTiles.js';
import { setRockPhoto } from './rockPhoto.js';
import CW from './chunkWorker.js?worker&inline';

const POOL = 384; /* near the ground a view needs 250-280 chunks: at 240 (220 usable) the whole selection fell back a level, 10 m facets at the camera. a weak iGPU: fewer live chunk meshes (each holds 3 vertex arrays); selection is capped at POOL - 20, the rest hold placeholders */
const root = new THREE.Group();
root.name = 'macroTerrain';
root.userData.noTrace = true;
root.visible = false;
let steepG = null, steepF = null;
const wxu = uniform(0);
const wzu = uniform(0);
/* tune the macro ring's brightness against the window (1 = as the window) */
export const macroBright = uniform(1);
/* downwind unit vector in xz (S.wind.dir is where the wind comes from): the snow's ripples and drifts line up with it */
const windU = uniform(vec2(1, 0)).onRenderUpdate(() => { const a = ((AS.wind?.dir ?? 0) + 180) * Math.PI / 180; windU.value.set(Math.cos(a), Math.sin(a)); });
let shTex = null;
let winOn = false;
let mat = null;
let skirt = null, apron = null; /* the window's apron (apron.js): ground from the window's edge out over 20 m */
const slots = [];
let book = null;
let ver = -1;
let lastSel = '';

/* the ground's one world map (RGBA8, CM.N x CM.N texels of 8 m over the 10 km): R = the sun-shadow factor (the 20 m grid, bilinear), G / B / A = the far canopy's cover, conifer share and snag share (canopy.js
   canopyJob, filled in slices by updateChunks). One texture for both, as the ground shader sits at the sampler limit. */
const fillShadow = a => {
 const M = CM.N, sh = mx.shadow, fn = mx.fine, FN = mx.fineN;
 if (!sh) return void a.forEach((_, i) => i % 4 || (a[i] = 255));
 if (fn) { /* the 5 m shadow (world.js refineShadow): each 8 m texel is the mean of four bilinear taps 2 m off its centre */
  const cs = (2 * HALF) / (FN - 1), T = [-2, 2];
  for (let j = 0; j < M; j++) for (let i = 0; i < M; i++) {
   let t = 0;
   for (const oz of T) for (const ox of T) {
    const u = Math.min(FN - 1.001, Math.max(0, ((i + 0.5) * CM.CELL + ox) / cs)), v = Math.min(FN - 1.001, Math.max(0, ((j + 0.5) * CM.CELL + oz) / cs)), x0 = u | 0, z0 = v | 0, fx = u - x0, fz = v - z0, c = z0 * FN + x0;
    t += (fn[c] * (1 - fx) + fn[c + 1] * fx) * (1 - fz) + (fn[c + FN] * (1 - fx) + fn[c + FN + 1] * fx) * fz;
   }
   a[(j * M + i) * 4] = Math.round(t / 4);
  }
  return;
 }
 /* texel i's centre is macro x = -HALF + (i + 0.5) CELL_M; grid point g sits at -HALF + g CELL */
 const ix = new Int32Array(M), fx = new Float32Array(M);
 for (let i = 0; i < M; i++) {
  const g = Math.min(N - 1.001, Math.max(0, ((i + 0.5) * CM.CELL) / CELL));
  ix[i] = g | 0;
  fx[i] = g - ix[i];
 }
 for (let j = 0; j < M; j++) {
  const r0 = ix[j] * N, r1 = r0 + N, fz = fx[j];
  for (let i = 0; i < M; i++) {
   const a0 = ix[i], f = fx[i];
   a[(j * M + i) * 4] = Math.round(((sh[r0 + a0] * (1 - f) + sh[r0 + a0 + 1] * f) * (1 - fz) + (sh[r1 + a0] * (1 - f) + sh[r1 + a0 + 1] * f) * fz) * 255);
  }
 }
};
const shadowTex = () => {
 const a = new Uint8Array(CM.N * CM.N * 4);
 fillShadow(a);
 const t = new THREE.DataTexture(a, CM.N, CM.N, THREE.RGBAFormat, THREE.UnsignedByteType);
 t.minFilter = THREE.LinearMipmapLinearFilter; /* a far pixel covers hundreds of metres: the mips average the cover and the shadow */
 t.magFilter = THREE.LinearFilter;
 t.generateMipmaps = true;
 t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
 t.needsUpdate = true;
 return t;
};
/* sun shadow factor for a world xz: 1 in the sun, LOOK.shadow (x the sun's strength, shadowK) in the mountains' shadow, ramped in over 70-130 m from the camera: the near ground has the
   sun shadow map's own (+-60 m). Window and macro alike: the macro ground kept the full grid shadow and read darker than the window at their edge by the camera */
/* the map's uv of a macro position: texel i's centre is (i + 0.5) / N of 2 HALF */
const mapUV = (x, z) => vec2(x.add(HALF).div(2 * HALF), z.add(HALF).div(2 * HALF));
/* sun-only path (opt-in: localStorage sunOnly = 1; off by default, as its look is untried): the baked shadow multiplies the sun's own term (material.receivedShadowNode), not the whole ground colour, so a shaded slope keeps its sky light.
   Same hand-over as shade: the sun shadow map's own up to 70 m, the baked one from 130 m. The path tracer never gets it (tr) */
const SUNONLY = (() => { try { return localStorage.getItem('sunOnly') === '1'; } catch { return false; } })();
const sunG = sh => mix(float(1), sh.sample(mapUV(positionWorld.x.add(wxu), positionWorld.z.add(wzu))).r, smoothstep(70, 130, length(positionWorld.xz.sub(cameraPosition.xz))));
const shadeG = sh => sh.sample(mapUV(positionWorld.x.add(wxu), positionWorld.z.add(wzu))).r;
const shade = (sh, off, g = shadeG(sh)) => {
 if (off) return float(1); /* sun-only path: the sun's own term carries it (sunG) */
  const f = mix(shadowK, float(1), g); /* LOOK.shadow in a full sun, weaker under a weaker one (ring.js shadowK) */
 return mix(float(1), f, smoothstep(70, 130, length(positionWorld.xz.sub(cameraPosition.xz))));
};

/* steep faces read darker so the sun/shade split shows even under flat sky light: LOOK.steepShade in a full sun; under a weak one (overcast) 40 % of it,
   the sky light a steep face still misses, so shaded slopes don't go near black under a dull sky */
/* the path tracer's rock (tr): Live's rock is darkened by the steep shade and the ambient occlusion, the traced one gets all the light the snow round it throws back and came out 2.5x as bright against the snow */
export const TR_ROCK = 0.5;
/* cracks and joints keep light out by their own walls; a normal map casts no shadow in the tracer, so what the photo shows darker than its mean is darkened once more by this power (Live's relief is cut by its sun and its ambient occlusion) */
const TR_CAV = 1.1;
const steepK = uniform(LOOK.steepShade).onRenderUpdate(() => (steepK.value = ((v) => v + (1 - v) * SK.steepCut * skyKnum())(1 - (1 - LOOK.steepShade) * (0.4 + 0.6 * Math.min(1, Math.max(0, AS.sun?.intensity ?? 1))))));
const slopeF = () => mix(steepK, float(1), smoothstep(0.45, 0.95, normalWorld.y));
/* the macro terrain's light (sun-shadow grid, steep-face shade, macroBright) as a colour factor, for the other macro meshes (river ribbons, rock blocks) so they
   sit in the same light as the ground under them */
export const macroLit = () => {
 shTex ??= shadowTex();
 return shade(texture(shTex)).mul(slopeF()).mul(macroBright).mul(skyLitFactor(wxu, wzu));
};
const FAR = LOD.canopy; /* where the painted canopy's clumps come out of the even shade under the thinned trees, m from the camera (how much is painted: goneT in groundNodes) */
const CSNOW = vec3(0.8, 0.84, 0.9); /* canopy.js SNOW */
const CL = LOD.canopyLook; /* the far canopy's look (presets/lod.json canopyLook) */
/* the crown colours (canopy.js CROWNS: the mid tier's bake means once it has them), uniforms so a new bake recolours the far canopy without a chunk rebuild */
const CRU = { con: uniform(new THREE.Color()), brd: uniform(new THREE.Color()), sng: uniform(new THREE.Color()) };
const setCRU = C => { const F = farCrown(C); Object.keys(CRU).forEach(k => CRU[k].value.setRGB(...F[k])); };
setCRU(CROWNS);
onCrowns(setCRU);
/* Live's far forest stands on cards (farStands.js) from LOD.stands.in on: the paint under them is only the soft dark ground of a stand, without the clumps' noises. localStorage noFarStands = 1 and a reload: the painted clumps as before */
export const STANDS = (() => { try { return localStorage.getItem('noFarStands') !== '1'; } catch { return true; } })();
const NOREL = (() => { try { return localStorage.getItem('noRel') === '1'; } catch { return false; } })();
const SNOWT = vec3(0.95, 0.975, 1.03);
const FIN = [8, 18, 0.55];
/* smooth downhill direction for the rib noise: the macro grid's height gradient (central difference over +-3 cells, then a 3x3 blur), baked to a half-float texture on each world publish.
   The vertex normal it replaces flips between triangles and drew zigzags. topU = the highest ground (window y) for the wind-scoured summit rock */
export const topU = uniform(1e4);
let grTex = null;
const gradTex = () => {
 const a = new Uint16Array(N * N * 4);
 const t = new THREE.DataTexture(a, N, N, THREE.RGBAFormat, THREE.HalfFloatType);
 t.minFilter = t.magFilter = THREE.LinearFilter;
 t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
 return t;
};
/* slope (dh/dx, dh/dz) of the 5 m eroded grid (fine.js) and its height above the mean of ~20 m and ~80 m around it (+ rib, - gully), mipmapped: chunk vertices are 10-40 m apart in the middle distance, so the gullies between them are lit per pixel from this */
let fnTex = null;
const fineTex = () => {
 const t = new THREE.DataTexture(new Uint16Array(NF * NF * 4), NF, NF, THREE.RGBAFormat, THREE.HalfFloatType);
 t.magFilter = THREE.LinearFilter;
 t.minFilter = THREE.LinearMipmapLinearFilter;
 t.generateMipmaps = true;
 t.anisotropy = 8;
 return t;
};
/* the slope texture for the far ring (ring.js), which is built from the same ground */
export const fineT = () => (fnTex ??= fineTex());
const fillFine = () => {
 const h = macro.grid?.hf;
 if (!h) return;
 const a = fnTex.image.data, k = 1 / (2 * FCELL), n = NF, H = THREE.DataUtils.toHalfFloat, b1 = blur(h, 2), b2 = blur(h, 8);
 for (let j = 1; j < n - 1; j++) for (let c = j * n + 1, e = c + n - 2; c < e; c++) {
  a[c * 4] = H((h[c + 1] - h[c - 1]) * k);
  a[c * 4 + 1] = H((h[c + n] - h[c - n]) * k);
  a[c * 4 + 2] = H(h[c] - b1[c]);
  a[c * 4 + 3] = H(h[c] - b2[c]);
 }
 fnTex.needsUpdate = true;
};
const fillGrad = () => {
 const h = macro.grid?.h;
 if (!h) return;
 const a = grTex.image.data, g = new Float32Array(N * N * 3), K = 6, at = (i, j) => h[Math.min(N - 1, Math.max(0, j)) * N + Math.min(N - 1, Math.max(0, i))];
 let top = -1e9;
 for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
  g[(j * N + i) * 2] = (at(i + K, j) - at(i - K, j)) / (2 * K * CELL);
  g[(j * N + i) * 2 + 1] = (at(i, j + K) - at(i, j - K)) / (2 * K * CELL);
  top = Math.max(top, h[j * N + i]);
  const c = at(i, j) * 4 - at(i + 4, j) - at(i - 4, j) - at(i, j + 4) - at(i, j - 4);
  g[N * N * 2 + j * N + i] = -c / 4;
 }
 for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) for (let c = 0; c < 2; c++) {
  let t = 0;
  for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) t += g[(Math.min(N - 1, Math.max(0, j + dj)) * N + Math.min(N - 1, Math.max(0, i + di))) * 2 + c];
  a[(j * N + i) * 4 + c] = THREE.DataUtils.toHalfFloat(t / 9);
 }
 for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
  let t = 0;
  for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) t += g[N * N * 2 + Math.min(N - 1, Math.max(0, j + dj)) * N + Math.min(N - 1, Math.max(0, i + di))];
  a[(j * N + i) * 4 + 2] = THREE.DataUtils.toHalfFloat(t / 9);
 }
 /* w: the slope (tan) over a fixed 60 m baseline of the 5 m ground, the rock line's input beyond ~500 m: the 5 m / 10 m slope and ribs in the old rule put rock on every steep bump and snow on every shelf (zebra) */
 const hf = macro.grid?.hf, NFh = NF, sp = 6;
 for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
  let s;
  if (hf) {
   const cx = Math.min(NFh - 1 - sp, Math.max(sp, i * FR)), cz = Math.min(NFh - 1 - sp, Math.max(sp, j * FR)), c = cz * NFh + cx;
   s = Math.hypot(hf[c + sp] - hf[c - sp], hf[c + sp * NFh] - hf[c - sp * NFh]) / (2 * sp * FCELL);
  } else s = Math.hypot(at(i + 3, j) - at(i - 3, j), at(i, j + 3) - at(i, j - 3)) / (6 * CELL);
  a[(j * N + i) * 4 + 3] = THREE.DataUtils.toHalfFloat(s);
 }
 grTex.needsUpdate = true;
 topU.value = top - (macro.world?.L0 ?? 0);
};
/* rock_08 (Poly Haven, CC0, assets/textures) in world space, triplanar. d is packed (one sampler): r = rock_08's albedo (fine grain), g = the albedo of a real cliff face (marble_cliff_03, Poly Haven, CC0: joints,
   beds and blocks; its broad patches taken out, mean and spread as r), b = that cliff's height (0..1) */
/* the cliff scan's height for the rock tiles' workers (tools/pack-rock-height.py) */
const photoP = fetch(`${ASSETS}textures/rock_cliff_height_512.bin`).then(r => (r.ok ? r.arrayBuffer() : null)).catch(() => null);
export const chunkEnv = () => ({ S: macro.S, grid: macro.grid, world: macro.world, lyr: MF.lyr });
export const windowHt = (x, z) => ctx.Ht(x, z); /* the window ground as drawn */
export const rockT = (() => {
 const d = new THREE.TextureLoader().load(`${ASSETS}textures/rock_cliff_pack_2k.jpg`);
 d.wrapS = d.wrapT = THREE.RepeatWrapping;
 d.colorSpace = THREE.SRGBColorSpace;
 d.anisotropy = 8;
 const n = new THREE.TextureLoader().load(`${ASSETS}textures/rock_08_nor_gl_1k.jpg`);
 n.wrapS = n.wrapT = THREE.RepeatWrapping;
 n.anisotropy = 8;
 const sn = new THREE.TextureLoader().load(`${ASSETS}textures/snow_field_aerial_nor_gl_2k.jpg`);
 sn.wrapS = sn.wrapT = THREE.RepeatWrapping;
 sn.anisotropy = 8;
 /* cn: the cliff's own normal map (marble_cliff_03 nor_gl, x and y) and its occlusion (b, mean 0.6): packed by tools/pack-rock-nor.py, one sampler. Same uv and size as the albedo in d. */
 const cn = new THREE.TextureLoader().load(`${ASSETS}textures/rock_cliff_nor_pack_2k.jpg`);
 cn.wrapS = cn.wrapT = THREE.RepeatWrapping;
 cn.anisotropy = 8;
 return { d, n, sn, cn };
})();
const mkMat = () => {
 /* snowMat's look (sheen, clearcoat, sss emissive, colour) without the snow normal map: it aliases at 10 km; slopes light from the vertex normals */
 const m = new THREE.MeshPhysicalNodeMaterial();
 m.side = THREE.DoubleSide;
 m.vertexColors = true;
 m.color.set('#fbfcfd');
 m.roughness = 0.85;
 m.metalness = 0;
 m.sheen = 0.35;
 m.sheenRoughness = 0.7;
 m.sheenColor = new THREE.Color('#dde8f3');
 m.clearcoat = 1;
 m.clearcoatRoughness = 1;
 return groundNodes(m);
};
/* the ground look (rock, snow, relief) for the macro chunks and, with win, for the 450 m window: one rule, so their edge does not show. win: snowMat keeps its own snow normal
   map, coat and glow on snow, and has no canopy tier (no cf attribute).
   win and tr: win.normal is the snow's own normal in view space (the bake has no normal map in its material).
   tr: for the path tracer's maps (tracer.js; the colour, and the normal as m.bakeNormalView): a uniform with the render camera's position; the light is left to the tracer (no baked sun shadow or steep-face shade) */
/* bake prefilter means (tools/graph/macro-bakefilter-check.mjs checks them): the average of the term that fades to it when its period is under ~2 texels of the tracer's bake */
const BF_lich = 0.0334, BF_wet = 0.0115, BF_jh = 0.3253;
export const groundNodes = (m, win, tr, tx, px) => {
 /* px (with tx): what one pixel of the render covers at 1 m of distance: the bump's strength follows the pixel, not the bake's texel (tracerNormal.js BUMP) */
 /* tx: the bake's texel size in m (a uniform, tracer.js): a term finer than ~2 texels is one sample per texel (aliasing the denoiser then guesses at), so it fades to its mean over 2-4 texels of its period; Live has none */
 const toMean = (v, mean, per) => (tx ? mix(float(mean), v, smoothstep(tx.mul(2), tx.mul(4), float(per))) : v);
 /* bare rock (field.js layerCol: faces over ~40 deg and wind-scoured crests shed their snow): where the layer tint is rock or scree (luminance < 0.5-0.64,
    snow and meadow sit at 0.93-1, the forest floor at 0.7) the snow's sheen, clearcoat and subsurface glow go, so rock reads as rock and not as grey snow */
 /* far tier (plan 4b): the baked canopy `cf` = (cover, conifer share, snag share) fades in past the mid-tier trees (they fade out over the same 2.2-2.6 km):
    the crown colour over the ground tint by cover, as canopy.js canopyCol; under the crowns the snow's sheen and glow go as on rock */

 /* gates (speed): a term that is exactly 0 outside a distance band, or where the rock mask is 0, runs only inside it. Each gate builds its own nodes (nothing shared is first built inside the branch: a var node
    first assigned in a branch would be stale outside it); texture reads that need uniform flow (mips) take their gradients before the branch and read with textureGrad (texG) */
 const gc = (cond, f, z = float(0)) => Fn(() => { const r = z.toVar(); If(cond, () => { r.assign(f()); }); return r; })();
  /* k: the read is blurred k times wider than the pixel (gradients scaled), so what a texture holds under k pixels averages out instead of flipping single pixels between lit and unlit */
 const texG = (T, uv, cond, k) => Fn(() => { const u = uv.toVar(), dx = dFdx(u).toVar(), dy = dFdy(u).toVar(), kk = k ? k.toVar() : null, r = vec4(0).toVar(); If(cond, () => { r.assign(texture(T, u).grad(kk ? dx.mul(kk) : dx, kk ? dy.mul(kk) : dy)); }); return r; })();
 /* stochastic tiling of the cliff photo (rocknet, see cB): uvw = the plane's world coordinates, sc = the tile's metres, ang = the cell grid's turn, seed = the plane's hash offset */
 const SRM = vec3(0.2772, 0.2771, 0.6152), SRC = 0.8, SRB = 0.08, /* the photo's linear channel means, the cell size in tiles, the blend band in cells */
  SRH = c => vec2(c.dot(vec2(127.1, 311.7)).sin().mul(43758.5453).fract(), c.dot(vec2(269.5, 183.3)).sin().mul(43758.5453).fract()),
  sr = (uvw, sc, ang, seed, cond, k, turn) => Fn(() => {
   const T = rockT.d, u = uvw.div(sc).toVar(), gx = dFdx(u).toVar(), gy = dFdy(u).toVar(), ca = Math.cos(ang), sa = Math.sin(ang),
    q = vec2(u.x.mul(ca).add(u.y.mul(sa)), u.y.mul(ca).sub(u.x.mul(sa))).div(SRC).add(seed).toVar(), id = q.floor().toVar(), f = q.fract().toVar(), r = vec3(SRM).toVar(),
    /* turn: the beds of a cell lie up to 8 degrees off the dip; in patches of 60-150 m (two crossed sines of the cell's place, the same for every size of the photo) they give way to steep joints, 55 to 90 degrees to the beds:
       bedding runs out over a part of a face, and cracks cross it */
    tap = cid => {
     const h = SRH(cid), o = SRH(cid.add(5.7)), sx = h.x.lessThan(0.5).select(float(-1), float(1));
     let R = v => vec2(v.x.mul(sx), v.y);
     if (turn) {
      const qc = cid.add(0.5 - seed).mul(SRC * sc), pa = qc.x.mul(ca).sub(qc.y.mul(sa)), pb = qc.y.mul(ca).add(qc.x.mul(sa)), st = pa.div(23).add(pb.div(37).sin().mul(1.6)).sin().greaterThan(-0.1),
       w = st.select(h.y.mul(0.6).add(0.96), h.y.sub(0.5).mul(0.28)).toVar(), c = w.cos().toVar(), s = w.sin().toVar();
      R = v => vec2(v.x.mul(c).sub(v.y.mul(s)).mul(sx), v.y.mul(c).add(v.x.mul(s)));
     }
     return texture(T, R(u).add(o)).grad(R(gx).mul(k), R(gy).mul(k)).rgb;
    };
   If(cond, () => {
    const ex = f.x.min(f.x.oneMinus()), ey = f.y.min(f.y.oneMinus()), e = ex.min(ey), ta = tap(id).toVar();
    r.assign(ta);
    If(e.lessThan(SRB), () => {
     const nb = ex.lessThan(ey).select(vec2(f.x.lessThan(0.5).select(float(-1), float(1)), 0), vec2(0, f.y.lessThan(0.5).select(float(-1), float(1)))), tb = tap(id.add(nb)), ws = smoothstep(0, SRB, e).mul(0.5).add(0.5),
      wa = ws.mul(ta.b.add(0.35)), wb = ws.oneMinus().mul(tb.b.add(0.35)), sm = wa.add(wb), na = wa.div(sm), nb2 = wb.div(sm);
     r.assign(SRM.add(ta.sub(SRM).mul(na).add(tb.sub(SRM).mul(nb2)).div(na.mul(na).add(nb2.mul(nb2)).sqrt())));
    });
   });
   return r;
  })();
 const rd = (T, uv, cond, k) => (cond || k ? texG(T, uv, cond ?? dist.greaterThanEqual(0), k) : texture(T, uv));
 const dCam = length(positionWorld.xz.sub((tr ?? cameraPosition).xz)),
  FD = tr ? LOD.canopyTr : FAR, /* Render mode keeps every tree to 2.6 km (forestPT.js), so its paint comes in later than Live's, whose trees thin out from the camera on */
  far = smoothstep(FD[0], FD[1], dCam),
  /* the share of the trees that Live does not draw at this distance: thinned from LOD.keepFrom on (forestCore.js plan, by the nearest point of a 312 m chunk: on average CL.veil[3] m nearer than the tree), the rest faded out over
     LOD.fade. The paint fills in that share, so a stand keeps its tone from where the thinning shows (CL.veil[0] to [1]) to where the last tree is gone. The first trees to go stand deep in closed stands, hidden by the
     others (forestCore.js INT_PEN), so near by less than their share is missed: CL.veil[4] of it, all of it from CL.veil[5] on */
  goneT = tr ? null : float(1).sub(dCam.sub(CL.veil[3] + LOD.keepFrom).div(LOD.far - LOD.keepFrom).clamp(0, 1).pow(LOD.keepPow).mul(1 - LOD.farKeep)).mul(smoothstep(LOD.fade[0], LOD.fade[1], dCam).oneMinus()).oneMinus().mul(smoothstep(CL.veil[0], CL.veil[1], dCam)).mul(mix(float(CL.veil[4]), float(1), dCam.sub(CL.veil[1]).div(CL.veil[5] - CL.veil[1]).clamp(0, 1))),
  stN = STANDS && !tr, sdK = LOD.stands, /* stN: the far stands' cards are there */
  /* the share of the trees the paint still answers for: the cards take it over as they come in, thin out and end (farStandsCore.js share), but for the ground between their trees (floor) */
  paintT = stN ? goneT.mul(smoothstep(sdK.in[0], sdK.in[1], dCam).mul(smoothstep(sdK.out[0], sdK.out[1], dCam).oneMinus()).mul(smoothstep(sdK.keep[0], sdK.keep[1], dCam).mul(1 - sdK.keep[2]).oneMinus()).mul(1 - sdK.floor).oneMinus()) : goneT,
  Pm = positionWorld.add(vec3(wxu, 0, wzu));
 /* sub-grid detail (world space, so it holds still when the camera moves; each octave fades out before it goes sub-pixel): ridged noise breaks the 20 m grid's
    smooth slopes into ribs and gullies (bump), and decides where the snow cover sheds to dark rock: faces over ~30 deg, sharp-edged, with snow kept in the
    gullies and on ledges. Snow reads blue-white under a grey sky, rock stays dark. */
 const P = positionWorld.add(vec3(wxu, 0, wzu)),
  rv = win ? { water: float(0), ice: float(0), paint: float(0) } : riverNodes(P, tx),
  rw = rv.water, rp = rv.paint, /* rw: open river water, dark and smooth; rp: everything the river paints over the ground (water and gravel bars, riverPaint.js): no rock, snow coat or glow there */
  dist = length(positionWorld.sub(tr ?? cameraPosition)),
  fd = (a, b) => smoothstep(a, b, dist).oneMinus(),
  gd = (hi, f, z, lo = 0) => gc(lo > 0 ? dist.greaterThan(lo).and(dist.lessThan(hi)) : dist.lessThan(hi), f, z),
  rg = (s, o) => float(1).sub(mx_noise_float(P.mul(s).add(o)).abs()),
  r1 = rg(1 / 45, 3.1),
  r2 = gd(2600, () => rg(1 / 15, 7.7).mul(fd(300, 2600))),
  r3 = gd(600, () => mx_noise_float(P.mul(1 / 3.1).add(11.3)).mul(fd(80, 600))),
  /* strata: horizontal bands that tilt and wobble (a ledge every ~18 m of height); couloirs: vertical streaks */
  bm = smoothstep(0.1, 0.45, mx_noise_float(P.div(260).add(6.6))),
  sb = mx_noise_float(P.div(90).add(4.4)).mul(14).add(P.y).add(P.x.mul(0.06)).mul(2 * Math.PI / 37).sin().add(mx_noise_float(P.div(9).add(5.1)).mul(0.5)).add(mx_noise_float(P.div(33).add(8.1)).mul(0.6)).mul(bm),
  gat = (ox, oz) => texture(grTex ??= gradTex()).sample(vec2(positionWorld.x.add(wxu).add(ox).add(HALF).div(CELL).add(0.5).div(N), positionWorld.z.add(wzu).add(oz).add(HALF).div(CELL).add(0.5).div(N))).xy,
  fs = texture(fnTex ??= fineTex(), vec2(positionWorld.x.add(wxu).add(HALF).div(FCELL).add(0.5).div(NF), positionWorld.z.add(wzu).add(HALF).div(FCELL).add(0.5).div(NF))),
  rib = fs.z.div(3).add(fs.w.div(11)).clamp(-1.5, 1.5),
  gr = gat(0, 0),
  gdir = v => v.negate().div(length(v).max(1e-4)),
  /* the 240 m neighbours only feed nc, and nc only the rock line inside 1100 m */
  gatc = (ox, oz) => rd(grTex ??= gradTex(), vec2(positionWorld.x.add(wxu).add(ox).add(HALF).div(CELL).add(0.5).div(N), positionWorld.z.add(wzu).add(oz).add(HALF).div(CELL).add(0.5).div(N)), dist.lessThan(1100)).xy,
  coh = dot(gdir(gr), gdir(gatc(240, 0))).min(dot(gdir(gr), gdir(gatc(-240, 0)))).min(dot(gdir(gr), gdir(gatc(0, 240)))).min(dot(gdir(gr), gdir(gatc(0, -240)))),
  /* the far canopy. The cover share c of the map is drawn as crowns against snow: a point is crown where c beats a noise U that is even over 0..1, so the area share stays c at every size and a stand thins out into
     clumps and single trees where c runs out (a smooth threshold of c drew flat patches with one soft edge, like moss). The noise is as big as crowns near by (CL.grain[0] m) and never under CL.grain[1] pixels: two octaves of a
     doubling series, cross-faded by the pixel's footprint on this slope (the mean of its length and its width: by the length alone a low view drew streaks four times as wide as high), both fixed in the world, so it is grain at any distance and does not crawl. Turned 37 degrees off the grid, cut between the noise's own lattice planes,
     where it is zero (the 38 m noise that stood here lay square on the map: rows of round holes 38 m apart), and bent by 0.4 of a cell: where one octave rules, its straight rows of cells showed as waves 16 and 32 m apart. Under it a 90 m swing (CL.edge) for the stand edges, faded out before it is a few pixels */
  farC = dCam.greaterThan(FD[0]), /* cov is exactly 0 up to FD[0]: the crown's noises are only drawn past it */
  sinV = dot(vec3(gr.x.negate(), 1, gr.y.negate()).normalize(), (tr ?? cameraPosition).sub(positionWorld).div(dist)).max(0.2), /* the sine of the view over the slope */
  cotV = sinV.mul(sinV).oneMinus().max(0).sqrt().div(sinV),
  pixP = px ? dist.mul(px).max(tx) : pixelM(dist), pixC = pixP.div(sinV), /* the bake (tx, px) draws the clumps for the picture's pixel, as Live does: sized by its own texel they were single specks that the eye averages to a pale brown */
  /* G cover, B conifer share, A snag share (canopy.js canopyJob) at 8 m, read at the mip of CL.blur pixels along the slope: a stand's outline fades over a pixel or more (the card's own mip goes by the short side of the footprint, and
     under a slanting view the whole outline fell between two pixels: a staircase that flickers). Seen from the side the crowns in front of a point stand nearer to the camera than it (REACH, canopy.js): the map is read there, as wide
     as those crowns are deep, so the paint lies where the trees it stands in for are seen, and gaps that a slanting view does not see into close */
  /* three reads along the view, as far apart as the crowns are deep or the pixel is long there, each as wide as the pixel is across: one read wide enough for the length smeared the stands sideways, in flat streaks */
  toC = (tr ?? cameraPosition).sub(positionWorld).xz.normalize(), pixA = pixP, cmL = pixC.mul(CL.blur).max(cotV.mul(REACH[1])).div(3),
  cmR = k => texture(shTex ??= shadowTex()).sample(mapUV(Pm.x.add(toC.x.mul(cotV.mul(REACH[0]).add(cmL.mul(k)))), Pm.z.add(toC.y.mul(cotV.mul(REACH[0]).add(cmL.mul(k)))))).level(cmL.max(pixA.mul(CL.blur)).div(CM.CELL).max(1).log2()),
  /* the grain is stretched along the line of sight by the view's cotangent, so on the screen a clump is as high as it is wide, as trees are: round on the ground, a low view pressed it into flat streaks along the slope. Direction (steps of
     22.5 degrees) and stretch (1, 2, 4, 8) are stepped, not smooth: inside a step the grain is fixed in the world, and at a step's border, made ragged by vW, one grain meets another */
  vW = Pm.x.div(23).sin().mul(Pm.z.div(19).sin()).mul(0.04).add(0.5), vA = toC.y.atan(toC.x).div(Math.PI / 8).add(vW).floor().mul(Math.PI / 8), vK = cotV.mul(CL.tall).max(1).log2().add(vW).floor().clamp(0, 3).exp2(),
  vL = Pm.x.mul(vA.cos()).add(Pm.z.mul(vA.sin())).div(vK), vT = Pm.z.mul(vA.cos()).sub(Pm.x.mul(vA.sin())),
  Qx = vL.mul(0.8).sub(vT.mul(0.6)), Qz = vL.mul(0.6).add(vT.mul(0.8)),
  cm3 = () => cmR(-1).add(cmR(0)).add(cmR(1)).div(3),
  cm = win ? vec4(0, 0, 0, 0) : tr ? cm3() : gc(dCam.greaterThan(CL.veil[0]), cm3, vec4(0, 0, 0, 0)), /* nearer than CL.veil[0] nothing is painted (goneT is 0): no read */
  oct = pixC.mul(pixA).div(vK).sqrt().mul(CL.grain[1] / CL.grain[0]).max(1).log2(), oI = oct.floor(), oF = oct.sub(oI), oS = CL.grain[0],
  gO = k => gc(farC, () => { const o = oI.add(k), s = o.exp2().mul(oS); const a = Qx.div(s), b = Qz.div(s); return mx_noise_float(vec3(a.add(b.mul(1.7).sin().mul(0.4)), o.mul(7).add(0.5), b.add(a.mul(1.9).sin().mul(0.4)))); }),
  eW = smoothstep(9, 22, pixC).oneMinus().mul(CL.edge[1]),
  g0 = gO(0), g1 = gO(1),
  cnb = g0.mul(oF.oneMinus()).add(g1.mul(oF)).div(oF.mul(oF).add(oF.oneMinus().mul(oF.oneMinus())).sqrt()).add(gc(farC, () => mx_noise_float(vec3(Qx.div(CL.edge[2]), 1.5, Qz.div(CL.edge[2])))).mul(eW)).div(eW.mul(eW).add(1).sqrt()),
  cU = smoothstep(-0.557, 0.557, cnb), /* +-2.1 of the noise's 0.265 deviation: its own distribution, so U is even */
  /* the share of crown in view: the map's cover is the one from straight above (canopy.js canopyAt), and a crown hides its plan area + cot(view) x its side area, so another view has 1 - (1 - c) ^ (1 + SIDE cot(view)), SIDE = side over plan area of the grown trees. No cover
     stays none, a closed stand is CL.full crown. The cotangent stops at CL.low: past it every open wood closed to one flat grey tone; real ones keep gaps, as their trees stand in clumps. The trees Live does not draw (goneT) are a power of the snow left between them, as each tree covers its share of what the others leave; Render mode's fade-in (far) is in the share, so its paint comes in crown by crown */
  sideK = mix(float(SIDE.brd), float(SIDE.con), cm.b),
  covV = cm.g.min(0.98).oneMinus().pow(cotV.min(CL.low).mul(sideK).add(1).mul(tr ? 1 : paintT)).oneMinus(),
  covC = (tr ? covV.mul(far) : covV).mul(CL.full + 2 * CL.edge[0]).sub(CL.edge[0]),
  /* the cut is as wide as the pixel where the cover falls faster than that (the outline of a stand against snow: a slanting view closes it within a few metres), so an outline is grey over one pixel instead of a hard staircase that flickers as the camera moves */
  cF = covC.sub(cU).toVar(), cW = dFdx(cF).abs().add(dFdy(cF).abs()).mul(CL.aa).min(0.7).add(CL.edge[0]),
  cCut = smoothstep(cW.negate(), cW, cF),
  /* up to FD[0] an even shade between the trees that are drawn (the dark floor of the stand: no noise is read there), then the clumps come out of it over FD. Round a few trees on open snow
     the shade is a soft grey smudge, as wide as the 8 m map is blurred: it is for stands, so it goes where they are thin (CL.veil[6], [7]: the map's cover where it starts, where it is whole) */
  evenC = covV.mul(CL.full).mul(smoothstep(CL.veil[6], CL.veil[7], cm.g)),
  cEff = tr ? cCut : stN ? evenC : mix(evenC, cCut, far),
  /* the crowns' tone: snowy rims and lit tops where a clump ends, dark deep inside it */
  gapC = mix(float(CL.gap[1]), float(CL.gap[0]), smoothstep(0, 0.85, cF)),
  gapM = tr ? gapC : stN ? float(CL.veil[2]) : mix(float(CL.veil[2]), gapC, far),
  dry = c => c.mul(1 - CL.snow).add(CSNOW.mul(CL.snow)), /* a dusting on the crowns (canopy.js farCrown took the bakes' snow out) */
  /* per stand: the crowns' tone swings +-CL.stand[0] over CL.stand[1] m, and patches of larch / bare broadleaf (browner) over CL.brown[1] m */
  /* with the far stands' cards the paint is evenC alone, exactly 0 where the map holds no stand: no noise is read for its tone there (gate) */
  standK = float(1).add(gc(stN ? farC.and(cm.g.greaterThan(CL.veil[6])) : farC, () => mx_noise_float(vec3(Pm.x.div(CL.stand[1]), 9.3, Pm.z.div(CL.stand[1]))).mul(CL.stand[0] / 0.7)).mul(tr ? 1 : far)),
  brownK = stN ? float(0) : smoothstep(CL.brown[2], CL.brown[2] + 0.25, gc(farC, () => mx_noise_float(vec3(Pm.x.div(CL.brown[1]), 5.7, Pm.z.div(CL.brown[1])))).mul(tr ? 1 : far).add(0.5)),
  /* a clump is conifer or leafless, in the map's share: their mean everywhere was one flat grey-brown. The difference of the two octaves picks (it has nothing to do with their sum, the cut); up close, where no noise is read, the share itself */
  conK = stN ? cm.b : mix(cm.b, smoothstep(-0.18, 0.18, cm.b.sub(smoothstep(-0.557, 0.557, g0.mul(oF).sub(g1.mul(oF.oneMinus())).div(oF.mul(oF).add(oF.oneMinus().mul(oF.oneMinus())).sqrt())))), far),
  crown0 = mix(mix(dry(CRU.brd), dry(CRU.con), conK), dry(CRU.sng), cm.a).mul(gapM).mul(standK).mul(mix(1, CL.flank, smoothstep(CL.low, CL.low * 2, cotV))).mul(tr ? CL.traced : 1), /* CL.flank: from the side the shaded flanks and the dark between the trunks are seen, not the lit tops */
  crown = mix(crown0, crown0.mul(vec3(1.1, 1.0, 0.88)), brownK.mul(CL.brown[0])), /* a little browner */
  cov = cEff,
  dd = gr.negate().div(length(gr).max(1e-4)),
  uu = P.x.mul(dd.y.negate()).add(P.z.mul(dd.x)),
  ww = P.x.mul(dd.x).add(P.z.mul(dd.y)),
  nc = smoothstep(0.5, 1.1, length(gr)).mul(smoothstep(0.2, 0.6, coh)).mul(mx_noise_float(vec3(uu.div(24), P.y.div(42), P.y.div(400)).add(8.8)).mul(0.7)), /* shorter streaks (was 110 m tall tongues) */
  hgt = r1.mul(1.4).add(r2.mul(0.12)).add(r3.mul(0.01)),
  vc = vertexColor(),
  gs4 = texture(grTex ??= gradTex()).sample(vec2(positionWorld.x.add(wxu).add(HALF).div(CELL).add(0.5).div(N), positionWorld.z.add(wzu).add(HALF).div(CELL).add(0.5).div(N))),
  cvx = gs4.z.div(22),
  rl1f = () => mx_noise_float(vec3(P.x.div(70), P.y.div(400), P.z.div(70)).add(21.3)).abs().oneMinus().pow(2),
  rl2f = () => mx_noise_float(vec3(P.x.div(13), P.y.div(110), P.z.div(13)).add(5.9)).abs().oneMinus().pow(2),
  rf = (dx, dz) => mx_noise_float(vec3(P.x.add(dx).div(70), P.y.div(400), P.z.add(dz).div(70)).add(21.3)).abs().oneMinus().pow(2),
  /* the triplanar weights from the 5 m slope texture's normal, smooth in space: from the face normal (cross of the screen derivatives) they were constant over each 10-20 m triangle of the mesh and jumped at its edges, and the rock photo's offset of the snow line (brk) with them: a saw along every crest */
  nF = mix(vec3(fs.x.negate(), 1, fs.y.negate()).normalize(), normalWorld, fd(20, 500).mul(0.55).max(smoothstep(40, 12, dist))).normalize(), /* within 12 m the per-pixel mesh normal alone (the 5 m texture still took the wrong side of the photo somewhere); the same as before from 40 m out */ /* + the mesh's own (smooth, vertex) normal near the camera: the 5 m texture does not hold the 1-5 m relief of the near mesh, and a tilted bench or rib face read its photo from the wrong side (tight stripes) */
  nw = nF.abs().pow(4),
  nws = nw.div(nw.x.add(nw.y).add(nw.z)),
  nfa = smoothstep(900, 150, dist),
  nmp = (uv, cond, k) => rd(rockT.n, uv, cond, k).xy.mul(2).sub(1),
  /* relief from the rock photo's normal map at 4, 45 and 230 m: each size fades out where its detail drops under a pixel, the big one carries the far faces */
  nAt = (sc, cond, k) => { const x = nmp(P.zy.div(sc), cond, k), y = nmp(P.xz.div(sc), cond, k), z = nmp(P.xy.div(sc), cond, k); return vec3(y.x.mul(nws.y).add(z.x.mul(nws.z)), x.y.mul(nws.x).add(z.y.mul(nws.z)), x.x.mul(nws.x).add(y.y.mul(nws.y))); },
  /* the same photo read a second time, turned 37 degrees and offset, at 52 m: the mid scale (blocks of 10-50 m) that is missing at 150-600 m: tone +-20 % and relief */
  Pr = vec3(P.x.mul(0.8).sub(P.z.mul(0.6)).add(17.3), P.y, P.x.mul(0.6).add(P.z.mul(0.8)).add(41.1)),
  /* the beds' own height, for every read of the cliff photo: level planes laid level courses over a whole range. yL: the one dip (rockH in detail.js, the rock tiles). yD: folds of up to 14 degrees round it. yW: the beds' thickness, 0.1 to 1.9 times the photo's
     density over 20 and 57 m of height, shifting along the face: thin packets and massive beds instead of even shelves. Sines, no noise read */
  yL = P.y.add(P.x.mul(0.16)).sub(P.z.mul(0.11)),
  yD = yL.add(P.x.div(55).add(P.z.div(83).sin().mul(1.4)).sin().mul(8)).add(P.z.div(31).add(P.x.div(47)).sin().mul(3)),
  yP = P.x.div(90).sin().add(P.z.div(71).add(1.1).sin()).mul(1.3), yW = yD.add(yD.div(9).add(yP).sin().mul(5.4)).add(yD.div(3.1).sub(yP).sin().mul(0.93)),
  yS = yW.mul(0.75), /* the photo a third taller than wide: its blocks lie flat, and lines along the beds ruled */ Pd = vec3(Pr.x, yS, Pr.z), Pc = vec3(P.x, yS, P.z), PL = vec3(P.x, yL, P.z),
  /* the cliff photo (5.7 m of real wall) at three sizes: 14 m by the camera, 47 m (turned 37 degrees, so the two never repeat together) for the middle distance, 160 m for the far faces */
  tq = (sc, cond, Pp = P) => rd(rockT.d, Pp.zy.div(sc), cond).rgb.mul(nws.x).add(rd(rockT.d, Pp.xz.div(sc), cond).rgb.mul(nws.y)).add(rd(rockT.d, Pp.xy.div(sc), cond).rgb.mul(nws.z)),
  cAC = dist.lessThan(1400), /* cA: brk (inside 1100 m), phc (1400), ph (700) and the bump (900) are all 0 past 1400 m; read stochastically too (rocknet): the 14 m repeat made the level courses seen from 300-600 m */
  cA = sr(PL.zy, 14, 0.05, 1.7, cAC, 1).mul(nws.x).add(sr(P.xz, 14, 0.05, 9.4, cAC, 1).mul(nws.y)).add(sr(PL.xy, 14, 0.05, 22.1, cAC, 1).mul(nws.z)),
  lich = smoothstep(0.5, 0.75, nF.y).mul(gd(700, () => toMean(smoothstep(0.35, 0.65, mx_noise_float(P.div(1.8).add(6.2))), BF_lich, 1.8).mul(fd(30, 700)))).mul(0.5),
  dTex = nAt(3.1, dist.lessThan(900)).mul(nfa).mul(mix(0.42, 0.95, smoothstep(60, 8, dist))),
  /* the snow's own surface: a scanned wind-worn snow field (Poly Haven snow_field_aerial, 80 x 80 m) at its true size, and a second copy turned and at 19 m for the metres near the camera
     (squeezed into 2.5 m tiles it was the chain-mail pattern of old) */
  sN1 = rd(rockT.sn, P.xz.div(80), dist.lessThan(1500)).xy.mul(2).sub(1),
  sN2 = rd(rockT.sn, vec2(P.x.mul(0.8).sub(P.z.mul(0.6)), P.x.mul(0.6).add(P.z.mul(0.8))).div(19), dist.lessThan(1500)).xy.mul(2).sub(1),
  dSnow = vec3(sN1.x, 0, sN1.y).mul(2).add(vec3(sN2.x.mul(0.8).add(sN2.y.mul(0.6)), 0, sN2.y.mul(0.8).sub(sN2.x.mul(0.6))).mul(fd(30, 220)).mul(1.7)).mul(fd(250, 1500)),
  rl = gd(1100, () => rl1f().mul(0.85).add(rl2f().mul(0.15)).sub(0.5).mul(fd(120, 2800))), /* t, and so rl, crag and chute, only reach the rock line (xO) inside 1100 m: kF is 1 past it */
  /* broken rock at 26, 8 and 3.5 m, only partly ridged (all-ridged noise reads as marble veins), in fixed world axes (the fall-line coordinate uu swirls like wood grain wherever the slope turns) */
  rn = (h, v, o) => mx_noise_float(vec3(P.x.div(h), P.y.div(v), P.z.div(h)).add(o)).abs(),
  crag = gd(1100, () => rn(26, 44, 31).mul(0.45)).add(r1.sub(0.5).mul(0.5)).add(gd(1100, () => mx_noise_float(vec3(P.x.div(8), P.y.div(12), P.z.div(8)).add(12.7)).mul(0.75).mul(fd(500, 5000)))).add(gd(1100, () => rn(3.5, 5, 3.3).mul(0.9).mul(fd(200, 1500)))).sub(0.2).mul(fd(300, 7000)),
  gf = mix(gr, fs.xy, 0.7), /* the rock line follows the real 5 m slope, held together by the 120 m one */
  /* a crest is a zero of the slope (the gradient of its two flanks cancels in the 5 m central difference and in the bilinear read), which cut a snow stripe along it that followed the texel grid: where the ground stands above its 20 m mean on a prominent ridge, the flank's slope is
     taken from that height instead (about a fifth of it over the blur's half width of 10 m), smooth across the texels */
  crest = fs.z.max(0).mul(0.15).mul(smoothstep(0.5, 3, fs.w)),
  sl2 = dot(gf, gf).max(crest.mul(crest)), sl = sl2.add(1).pow(-0.5).oneMinus(),
  /* snow plasters faces to ~50 deg; steeper, rock on the ribs (r1 high), snow kept on ledges (sb) and in couloirs (nc), ragged at the small scale (r3) */
  /* the cliff photo breaks the line up (dusted cracks, ledges) at 14, 47 and 160 m (the last carries the far slopes, where the finer two have averaged out); 1 sd moves the line by .045 near, .12 far. What distance fades out turns into a wider, softer line instead of a clean cut */
  bw = mix(0.012, 0.05, smoothstep(300, 5000, dist)),
  /* the line follows form (slope, 120 m curvature, ribs), then vertical chutes and spurs in fixed world axes, stretched up the face: round noise here drew oval rock islands */
  chute = gd(1100, () => mx_noise_float(vec3(P.x.div(26), P.y.div(170), P.z.div(26)).add(17.3)).mul(0.07).mul(fd(400, 6000))).add(gd(1100, () => mx_noise_float(vec3(P.x.div(8), P.y.div(46), P.z.div(8)).add(4.4)).mul(0.075).mul(fd(250, 3500)))).add(gd(1100, () => mx_noise_float(vec3(P.x.div(2.6), P.y.div(11), P.z.div(2.6)).add(9.6)).mul(0.055).mul(fd(80, 1100)))),
  /* large-scale form decides wall, snowfield or mixed: the 120-400 m slope, aspect to the wind and altitude bias the line; the rib, chute and crag terms only act on the mixed (gullied) faces */
  sL = dot(gr, gr).add(1).pow(-0.5).oneMinus(),
  bigN = mx_noise_float(vec3(P.x.div(420), P.y.div(320), P.z.div(420)).add(37.7)),
  fm = sL.add(bigN.mul(0.05)).add(dot(dd, vec2(0.8, 0.6)).mul(0.025)).add(smoothstep(topU.sub(900), topU.sub(150), P.y).mul(0.05)),
  wallF = smoothstep(0.3, 0.4, fm),
  snowF = smoothstep(0.24, 0.14, fm),
  mixK = mix(0.3, 1, smoothstep(0.28, 0.2, fm).mul(smoothstep(0.1, 0.18, fm)).max(smoothstep(0.4, 0.3, fm).mul(smoothstep(0.2, 0.28, fm)))),
  t = sl.mul(1.08).sub(0.008).add(wallF.mul(0.06)).sub(snowF.mul(0.07)).add(crag.mul(0.05).add(chute).add(rib.mul(0.19)).mul(mixK)).sub(smoothstep(0.1, 0.4, nc).mul(0.012)).sub(smoothstep(0.62, 0.86, normalWorld.y).mul(0.2).mul(fd(30, 900)).mul(smoothstep(0.08, 0.2, sL))).add(cvx.clamp(-1, 1).mul(0.1)).sub(rl.mul(0.1)).add(smoothstep(topU.sub(260), topU.sub(40), P.y).mul(r1.mul(0.25).add(0.1))),
 /* only the slope decides, not the layer tint in vc: that sits on the vertices, so its rock ended in saw teeth and left dark grey under the snow */
 /* the rock line is ONE threshold: the old rule's t and the new rule's tN are mixed as inputs (by distance), then a single narrow smoothstep, so every point is rock or snow at every distance, never a half tone */
 /* the far rock line (past 400 m, whole by 1100 m): the slope over a fixed 60 m (grTex.w) against a 44 degree line, the 240 m slope (sL) moving it a little (steep surroundings bare sooner, gentle ones keep snow), the 80 m convexity (fs.w: ribs stand out, couloirs hold snow),
    the sun / wind side a little, then small ragged edges. Snow on ledges only where the 5-10 m ground really has a bench (its own slope, fs.xy, well under the line while the 60 m face around it is steep): broken, wide where the bench is wide, opaque, a ragged lower edge, gone before it is under about 1.5 pixels */
  /* the 60 m slope is a difference across the point: on a fin its two flanks cancel, so a rock fin wore a snow cap two or three metres wide, and against darker rock behind it the cap drew the teeth of the mesh along the crest. Where the ground
     stands FIN[0] to FIN[1] m above its 80 m mean, the near rule's slope (the 5 m ground and its height at the crest) counts too, from about 53 degrees on: a rounded summit keeps its cap */
  slB = gs4.w.mul(gs4.w).max(sl2.mul(smoothstep(FIN[0], FIN[1], fs.w)).mul(FIN[2])).add(1).pow(-0.5).oneMinus(),
  thB = float(1 - Math.cos((44 * Math.PI) / 180)),
  slF = fs.x.mul(fs.x).add(fs.y.mul(fs.y)).add(1).pow(-0.5).oneMinus(),
  benchN = gd(2600, () => mx_noise_float(P.div(vec3(2.2, 1.4, 2.2)).add(8.4)).mul(0.04), undefined, 400), /* xN (ledgeN, the 5.5 / 1.7 m noise) only counts past 400 m (kF 0 inside) */
  /* cI: convexity from the real fields: rib (fs: height over the 20 m and 80 m means, 5 m grid, saturates at +-1.5) and cvx (gs4.z / 22: NOTE its sign: the grid holds mean of the 4 neighbours minus the centre, so it is positive in hollows, negative on ribs), about -1.1 (hollow) to 1.1 (rib) */
  cI = rib.mul(0.2).sub(cvx.mul(0.45)),
  qd = smoothstep(700, 1300, dist), /* the quieting of the photo's joints comes in between 700 m and 1.3 km, where they turn into a web */
  ledgeN = smoothstep(0.25, 0.15, slF.add(benchN)).mul(smoothstep(thB.mul(0.85), thB.mul(1.05), slB)).mul(gd(2600, () => smoothstep(-0.3, 0.15, mx_noise_float(vec3(P.x.div(45), P.y.div(14), P.z.div(45)).add(3.3))), undefined, 400)).mul(fd(250, 2600)),
  xN0 = slB.add(sL.sub(0.17).mul(0.5).clamp(-0.04, 0.05)).add(fs.w.div(7).clamp(-1, 1).mul(0.034)).add(dot(dd, vec2(0.8, 0.6)).mul(0.012)).add(gd(2800, () => mx_noise_float(P.div(5.5).add(13.1)).mul(0.012).add(mx_noise_float(P.div(1.7).add(2.7)).mul(0.008)).mul(fd(250, 2800)), undefined, 400)).sub(ledgeN.mul(0.3)).sub(thB),
  /* the held snow starts 0.06 inside the rock line, never at its edge: the edge keeps its old shape (no hairs along it, no slab eaten from its rim) */
  xN = xN0,
  /* the cliff photo at 47 and 160 m: the rock line reads it inside 1100 m (brk); past that only where rock shows, and there the rock line is xN alone (kF = 1), so the rock mask can be had without them (rockFar) */
  rockFar = smoothstep(mix(0.005, 0.012, smoothstep(300, 5000, dist)).negate(), mix(0.005, 0.012, smoothstep(300, 5000, dist)), xN).mul(rp.oneMinus()),
  cBC = dist.lessThan(1100).or(rockFar.greaterThan(0)),
  /* low-pass for grazing light: the cliff photo's cracks (1.6 m wide at 47 m, 5 m at 160 m) fall under 3 pixels from about 500 m / 800 m out (a pixel is dist / 480 to dist / 900 m at 35 mm), and their height was
     read by the bump (x1.6, x4 m) as a tilt of up to 1 per pixel: with the sun low that flipped single pixels between lit and black. From 300 m the reads widen to 1.8 pixels (the terminator clamp does the rest) (the mips average the cracks to the 20-200 m relief). */
  kB = mix(1, 1.3, smoothstep(300, 1500, dist)), /* 1.8 -> 1.3 (rocknet): the random offsets of sr now break the repeat, so the blur only stops shimmer */
  /* rocknet: the photo repeats every 23 / 47 / 160 m and its joint network repeated with it: at 0.5-3 km an even net of dark lines. Stochastic tiling, written here from the idea (cells with a random offset
     and mirror, blended over a narrow band: the family of Inigo Quilez's "texture repetition" article, no code taken): the plane is cut into cells of SRC tile (the grid turned a few degrees per scale, so the seams of
     the scales never line up), each cell reads the photo at its own offset (hash of the cell id: world position only, never the camera) and a mirror along the bed (beds stay level); inside SRB of a seam the
     neighbour cell is read too and the two are blended with weights that favour the higher photo (joints end at the seam, no ghost), variance-preserving: mean + (w1 (t1 - mean) + w2 (t2 - mean)) / sqrt(w1^2 + w2^2).
     Gradients of the continuous coordinate go to the reads (a cell's jump is not a texture edge). A second read only inside the band: about 1.25 reads a plane. */
  cB = sr(Pd.zy, 47, 0.14, 3.1, cBC, kB, true).mul(nws.x).add(sr(Pr.xz, 47, 0.14, 14.7, cBC, kB).mul(nws.y)).add(sr(Pd.xy, 47, 0.14, 26.3, cBC, kB, true).mul(nws.z)),
  cC = sr(Pc.zy, 160, -0.17, 5.9, cBC, kB, true).mul(nws.x).add(sr(P.xz, 160, -0.17, 19.2, cBC, kB).mul(nws.y)).add(sr(Pc.xy, 160, -0.17, 31.8, cBC, kB, true).mul(nws.z)),
  brk = cA.g.sub(0.2773).mul(fd(500, 3000)).mul(0.6).add(cB.g.sub(0.2773)).mul(0.579).add(cC.g.sub(0.2773).mul(mix(0.35, 1.5, smoothstep(80, 700, dist)))),
 n17 = gd(1100, () => mx_noise_float(P.div(1.7).add(2.7))), n08 = gd(90, () => mx_noise_float(P.div(0.8)).mul(fd(15, 90))),
 xO0 = t.add(brk).add(r3.mul(0.02)).add(gd(1100, () => mx_noise_float(P.div(5.5).add(13.1)).mul(0.045)).add(n17.mul(0.04)).mul(fd(250, 2800))).add(n08.mul(0.012)).sub(0.338),
 /* the snow near the camera. xO0 knows the 5 m slope only, so snow lay on every steep bit of a face that is gentle on average, and the photo's tone, cut hard, tore its edge into flakes. Here the surface that is drawn decides (nyE: the mesh with
    its rock tiles, tilted by the photo's relief): bare from about 60 degrees on, snow on every ledge and bench, the line of 5 m only moves it (deep hollows keep more). micE: the photo's dark joints hold snow, its raised grain comes through first,
    so the edge thins out as a dusting. nS: whole to 120 m, gone at 400 m. nE: what is drawn only where the pixel is small enough for it (4 cm, gone at 12 cm or 150 m): the taper, the lip, the gap and the snow's relief; from farther the edge is the
    sharp one (a half tone over whole patches is putty grey) */
 nS = fd(120, 400), nE = smoothstep(0.12, 0.04, px ? dist.mul(px) : pixP).mul(fd(100, 150)),
 nyE = normalWorld.y.sub(dTex.y.mul(0.8)), micE = cA.g.sub(0.2773).add(n08.mul(0.05)),
 xE = float(0.51).sub(nyE).mul(0.6).add(xO0.sub(brk).add(smoothstep(0.62, 0.86, normalWorld.y).mul(0.2)).clamp(-0.25, 0.25).mul(0.5)).add(n17.mul(0.05)).add(micE.mul(0.5)),
 xO = mix(xO0, xE, nS),
  kF = smoothstep(400, 1100, dist),
  wF = mix(mix(bw, smoothstep(-0.4, 0.4, n17).mul(0.05).add(0.03), nE) /* the taper's width comes and goes: 5 to 30 cm on a rounded ledge */, mix(0.005, 0.012, smoothstep(300, 5000, dist)), kF),
  rockD = smoothstep(wF.negate(), wF, mix(xO, xN, kF)).mul(rp.oneMinus()),
  rk0 = rockD.greaterThan(0), /* the rock-only terms below are multiplied by rockD: exactly 0 where it is 0 */
  /* the cliff's normal map at the albedo's 14 m size and in its projection (the same planes and weights as tq): its painted cracks catch the light. Read as a world tilt like nAt (same sign: both are GL maps);
     within 140 m of the camera, on rock only; the three reads carry the occlusion in b as well (CR.ao) */
  crCond = dist.lessThan(140).and(rk0),
  CR = (() => { const f = uv => rd(rockT.cn, uv, crCond), x = f(PL.zy.div(14)), y = f(P.xz.div(14)), z = f(PL.xy.div(14)), c2 = v => v.xy.mul(2).sub(1), xn = c2(x), yn = c2(y), zn = c2(z);
   return { t: vec3(yn.x.mul(nws.y).add(zn.x.mul(nws.z)), xn.y.mul(nws.x).add(zn.y.mul(nws.z)), xn.x.mul(nws.x).add(yn.y.mul(nws.y))), ao: x.z.mul(nws.x).add(y.z.mul(nws.y)).add(z.z.mul(nws.z)) }; })(),
  cliffT = CR.t.mul(0.9).mul(fd(25, 140)),
  /* grain: rock_08's albedo and normal at 0.8 m, within 14 m of the camera (rock only), so 2 m from a wall still shows grit */
  dtCond = dist.lessThan(14).and(rk0),
  grain = tq(0.8, dtCond).r.sub(0.277).mul(3.2).mul(fd(4, 14)).add(1).clamp(0.4, 1.8),
  /* depth in the cracks: the cliff scan's occlusion (read with the normal, no extra sample) darkens joints and hollows within 15 m. Not a parallax offset: it would take 4-8 more reads of the packed cliff
     per pixel (over the read budget), the dominant axis of a triplanar flips along the mesh and the offset would tear there; the scan's own occlusion is real data and shows depth at any angle */
  occ = mix(1, CR.ao.div(0.6).clamp(0, 1), fd(5, 15).mul(0.8)),
  detT = nAt(0.8, dtCond).mul(0.6).mul(fd(4, 14)),
  rip = gc(dist.lessThan(450).and(rk0), () => mx_noise_float(vec3(P.x.div(4.5), P.y.div(30), P.z.div(1.7)).add(2.5)).mul(fd(40, 450))),
  dBig = nAt(45, dist.lessThan(3000).and(rk0), kB).mul(fd(500, 3000)).mul(0.5).add(nAt(230, rk0, kB).mul(smoothstep(80, 700, dist).mul(1.3).add(0.3))),
  gW = gc(dist.lessThan(2500).and(rk0), () => vec3(rf(5, 0).sub(rl1f()), 0, rf(0, 5).sub(rl1f())).mul(fd(120, 2500).mul(14)), vec3(0, 0, 0)),
  gT = gW.sub(normalWorld.mul(dot(gW, normalWorld))),
  stB = mx_noise_float(vec3(P.x.div(300), P.y.div(90), P.z.div(300)).add(61)).mul(30).add(P.y).mul(2 * Math.PI / 41).sin(),
  stR = mx_noise_float(vec3(uu.div(9), P.y.div(140), 7.3)).add(mx_noise_float(vec3(uu.div(3.1), P.y.div(60), 2.1)).mul(0.5)),
  strat = stR.mul(0.9).mul(fd(60, 2600)).mul(smoothstep(0.35, 0.6, sl)).mul(0.22).add(1),
  tpo = sc => P.mul(0.7071).div(sc),
  tp = (sc, cond) => tq(sc, cond).r,
  td = tp(3, dist.lessThan(400).and(rockD.greaterThan(0))).mul(fd(40, 400)),
  wx2 = mx_noise_float(P.div(130).add(3.7)),
  wm = mix(vec3(1.01, 1.0, 0.99), vec3(0.99, 1.0, 1.0), wx2.mul(0.5).add(0.5)).mul(mx_noise_float(P.div(45).add(9.1)).mul(0.18).add(1.05)),
  jh = id => id.dot(vec3(12.9898, 78.233, 37.719)).sin().mul(43758.5453).fract(),
  /* tone: rock_08's grain by the camera, the cliff's joints and blocks at the sizes a pixel can still show at this distance; 0.277 is the mean of both (linear) */
  ph = mix(cA.g, mix(cB.g, cC.g, smoothstep(600, 2500, dist)), smoothstep(150, 700, dist)),
  /* the 47 m size comes and goes over 60-150 m patches: at one strength everywhere its beds repeated as even stripes at 200-800 m */
  cBw = smoothstep(-0.45, 0.4, mx_noise_float(P.div(85).add(4.9))).mul(0.75).add(0.25).mul(mix(0.55, 1, smoothstep(40, 300, dist))),
  /* mid-scale rock (23 m photo repeat, between the 14 m and 47 m reads): at 500-1500 m the 14 m cracks are gone and the 47 m ones are 1-2 pixels, the rock read as smooth. Rock only (rockD gate: no read on snow), same kB blur */
  cMC = cBC.and(rockD.greaterThan(0.004)).and(dist.lessThan(2600)), /* cMw is 0 from 2600 m */
  cM = sr(Pd.zy, 23, 0.1, 8.3, cMC, kB, true).mul(nws.x).add(sr(Pr.xz, 23, 0.1, 21.9, cMC, kB).mul(nws.y)).add(sr(Pd.xy, 23, 0.1, 37.4, cMC, kB, true).mul(nws.z)),
  cMw = smoothstep(150, 450, dist).mul(fd(1000, 2600)),
  /* rocknet: a few long steep joints (sheet cracks: the noise varies fast across the face, slowly up it), in patches so most are broken, only on steep rock; thin, so gone past 1.5 km. Written from the idea; not from the photo */
  /* towerface: form decides where cracks show: strong in hollows (rib + cvx negative) and between facets (|cvx| large), weak on convex slabs, so most of a face is quiet rock */
  formQ = mix(0.12, 1, smoothstep(0.1, -0.5, cI).max(smoothstep(1.5, 3, cvx.abs()))),
  /* the photo's dark joints (the part under its mean) show by form like the cracks: k of them on a convex slab, all in hollows and between facets; the light part stays, so the tone patches stay */
  lineQ = (c, k) => c.max(0).mul(mix(1, formQ.mul(0.4).add(0.6), qd)).add(c.min(0).mul(mix(formQ.mul(0.1).add(0.9), formQ.mul(1 - k).add(k), qd))),
  crackF = float(1).sub(smoothstep(0.05, 0.0, mx_noise_float(vec3(P.x.div(9).add(P.z.div(13)), P.y.div(80), P.z.div(9).sub(P.x.div(11))).add(3.7)).abs()).mul(smoothstep(0.3, 0.6, sl)).mul(smoothstep(-0.1, 0.35, mx_noise_float(P.div(120).add(8.8)))).mul(fd(60, 1500)).mul(rockD).mul(0.55).mul(formQ)),
  phc = tp(3.1, dist.lessThan(350).and(rockD.greaterThan(0))).sub(0.277).mul(4.5).mul(fd(30, 350)).add(1).mul(lineQ(cA.g.sub(0.277), 0.1).mul(5.5).mul(fd(200, 1400)).add(lineQ(cB.g.sub(0.277), 0.08).mul(4.2).mul(fd(1500, 7000)).mul(cBw)).add(lineQ(cC.g.sub(0.277), 0.12).mul(3.6).mul(smoothstep(150, 1200, dist))).add(lineQ(cM.g.sub(0.277), 0.1).mul(3.4).mul(cMw).mul(cBw.mul(0.5).add(0.5))).add(float(1).sub(smoothstep(40, 300, dist).mul(0.006))).clamp(0.22, 2.2)).clamp(0.2, 2.4).mul(crackF),
  /* beds: tilt per block, faults, uneven thickness (3-60 m), pinch-outs, two scales (11 m near, 45 m far), crossed by joints; wet streaks are a few irregular patches */
  /* one dip for the whole range: a dip that varies from place to place, times a coordinate kilometres from the origin, bends the beds into swirls */
  flt = smoothstep(0.5, 0.53, mx_noise_float(vec3(P.x.div(430), 1.7, P.z.div(430)))).mul(6),
  yb = yD.add(mx_noise_float(P.div(120).add(4.7)).mul(4)).add(flt.mul(0.5)),
  wd = mx_noise_float(P.div(260).add(1.9)).mul(1.5),
  bedc = yb.add(mx_noise_float(P.div(5).add(1.3)).mul(1.2)).div(13), bedL = yb.div(46),
  uS = bedc.add(bedc.mul(0.9).add(wd).sin().mul(0.6)).add(bedc.mul(0.37).add(wd.mul(2)).add(1.3).sin().mul(0.28)), /* rocknet: the spacing varies 4.6 x (the density 1 + 0.54 cos + 0.10 cos stays above 0.36), was +-20 % */ uL = bedL.add(bedL.mul(1.3).add(wd).sin().mul(0.3)),
  bf = uS.fract(), bfL = uL.fract(), bh = jh(vec3(uS.floor(), 3.1, 7.7)), bh2 = jh(vec3(uS.floor(), 9.3, 1.9)), bhL = jh(vec3(uL.floor(), 4.4, 2.2)),
  massF = smoothstep(-0.3, 0.2, mx_noise_float(P.div(190).add(12.3))),
  bm2 = smoothstep(-0.25, 0.25, mx_noise_float(P.div(17).add(2.2))), bmL = smoothstep(-0.05, 0.4, mx_noise_float(P.div(55).add(5.5))), fE = fd(120, 1500), fL = fd(250, 6000),
  bCol = mix(mix(vec3(0.99, 1.0, 1.01), vec3(1.03, 1.0, 0.975), smoothstep(0.4, 0.7, bh)), vec3(1.1, 0.98, 0.88), smoothstep(0.93, 0.99, bh).mul(0.25)).mul(bh2.mul(0.5).add(0.78)),
  bColL = mix(mix(vec3(0.94, 0.98, 1.05), vec3(1.04, 1.0, 0.97), smoothstep(0.4, 0.7, bhL)), vec3(1.12, 0.98, 0.86), smoothstep(0.93, 0.99, bhL).mul(0.3)).mul(bhL.mul(0.6).add(0.72)),
  /* a bed shows by its own chance (none, weak or strong): the layers came at even steps, as masonry */ /* rocknet: a few strong beds (the top 35 % of the chances), each running 70 m or so then fading out (its own noise along its length, keyed by the bed's number), and massive parts (190 m) with none */ bShade = smoothstep(0.2, 0.0, bf).mul(0.5).sub(smoothstep(0.88, 1, bf).mul(0.2)).mul(smoothstep(0.62, 0.97, bh2)).mul(smoothstep(-0.1, 0.4, mx_noise_float(vec3(P.x.div(70), uS.floor().mul(2.9).add(0.5), P.z.div(70))))).mul(massF).mul(bm2).mul(fE).mul(smoothstep(0.2, 0.5, sl)),
  bShadeL = smoothstep(0.2, 0.0, bfL).mul(0.46).sub(smoothstep(0.9, 1, bfL).mul(0.25)).mul(smoothstep(0.55, 0.95, bhL)).mul(massF).mul(bmL).mul(fL).mul(smoothstep(0.2, 0.5, sl)),
  wet = toMean(smoothstep(0.5, 0.66, mx_noise_float(vec3(P.x.div(7), P.y.div(46), P.z.div(7)).add(3.3))), BF_wet, 7).mul(smoothstep(0.1, 0.5, mx_noise_float(vec3(P.x.div(30), P.y.div(90), P.z.div(30)).add(9.9)))).mul(fd(25, 2500)).mul(smoothstep(0.25, 0.45, sl)),
  ledgeB = smoothstep(0.86, 0.97, bf).mul(toMean(smoothstep(0.55, 0.8, jh(vec3(uS.floor(), P.x.div(6).floor(), P.z.div(6).floor()))), BF_jh, 6)).mul(smoothstep(0.55, 0.3, sl)).mul(fd(60, 2200)).mul(bm2),
  /* the bed terms only run where rock shows (a branch): snow, the window and the far snowfields skip their ~12 noise samples */
  bedO = Fn(() => {
   const c = vec3(1).toVar(), l = float(0).toVar();
   If(rockD.greaterThan(0.004), () => {
    c.assign(mix(vec3(1), bCol, fE.mul(0.4)).mul(mix(vec3(1), bColL, fL.mul(bmL.mul(0.45).add(0.45)) /* the bands of 20 to 90 m, lighter and darker, over the whole face and stronger in patches */)).mul(bShade.negate().add(1)).mul(bShadeL.negate().add(1)).mul(wet.mul(-0.75).add(1)));
    l.assign(ledgeB.mul(0.6));
   });
   return vec4(c, l);
  })(),
  /* towerface: the facets of a horn (10-60 m): brightness and a warm / cool tint by which way a facet faces (a fixed world side, so they differ in front light too), a 38 m noise for patches, darker recesses (hollows by rib + cvx). Colour only; the light stays the sun's */
  facS = dot(normalWorld, vec3(-0.62, 0.2, 0.76)),
  facN = gd(9000, () => mx_noise_float(vec3(P.x.div(38), P.y.div(22), P.z.div(38)).add(21.7)), float(0)),
  facT = facS.mul(1.3).add(facN.mul(0.6)).clamp(-1, 1),
  facC = vec3(facT.mul(0.025).add(1), facT.mul(0.005).add(1), float(1).sub(facT.mul(0.025))).mul(facS.mul(0.3).add(facN.mul(0.12)).add(1)).mul(float(1).sub(smoothstep(0.05, 0.8, cI.negate()).mul(0.24))).mul(1.1).sub(1).mul(smoothstep(40, 250, dist)).add(1), /* none inside 40 m (the near look), full from 250 m */
  rockCol = mix(vec3(0.185, 0.178, 0.168).mul(facC).mul(mix(vec3(1.02, 1, 0.98), vec3(0.98, 1, 1.02), smoothstep(-0.5, 0.5, cvx))).mul(phc).mul(grain).mul(occ).mul(mix(vec3(1), vec3(1.22, 1.2, 1.02), lich)).mul(mix(0.92, 1.1, smoothstep(-0.6, 0.7, cvx))).mul(bedO.rgb).mul(rockD.mul(rockD.oneMinus()).mul(1.2).add(1)).mul(tr ? phc.min(1).pow(TR_CAV) : 1).mul(smoothstep(0, 0.03, xO).mul(smoothstep(0.11, 0.03, xO)).mul(nE).mul(0.6).oneMinus()) /* the dark line where the snow has melted back from the rock and shades it */, vec3(0.62, 0.65, 0.7), bedO.a.mul(smoothstep(0.31, 0.2, ph)) /* snow dust on the ledges, only in the photo's cracks and hollows: a whole band read as a smooth pale strip */.max(smoothstep(0.372, 0.358, t).mul(smoothstep(150, 500, dist)).mul(tr ? smoothstep(0.29, 0.23, ph).mul(0.7) : 0.4)).mul(0.85)), /* tr: the same dust, but only in the photo's cracks: spread evenly it was a grey band 5 to 10 pixels wide along every edge of the snow once the tracer had lit it */
  rk = rockD,
  /* snow as it lies: ripples and drifts along the wind (on steep slopes along the fall line: old slide and roll tracks), scoured thin and hard on convex ground and ridges, loaded soft in hollows and on lee slopes,
     slow tone patches of 20-200 m. One new noise read for the ripples (gated 500 m) and one for the patches (2.5 km); the rest is the curvature, the fall line and r1 already there */
  stp = smoothstep(0.78, 0.55, normalWorld.y),
  wp = vec2(windU.y.negate(), windU.x), fp = vec2(dd.y.negate(), dd.x), /* noise coordinates use fixed axes only (wind, or upright); dd only turns the normal tilt, never a coordinate */
  snRipW = gd(500, () => mx_noise_float(vec3(dot(P.xz, windU).div(41), dot(P.xz, wp).div(5.2), P.y.div(26)).add(4.4))).mul(fd(40, 500)),
  snRipS = gc(dist.lessThan(500).and(stp.greaterThan(0.03)), () => mx_noise_float(vec3(P.x.div(7), P.y.div(36), P.z.div(7)).add(2.7))).mul(fd(40, 500)), /* slide tracks: long upright streaks */
  snRip = mix(snRipW, snRipS, stp), sp2 = mix(wp, fp, stp),
  sdt = gd(2500, () => mx_noise_float(vec3(P.x.div(110), P.z.div(110), P.y.div(70)).add(9.1))),
  scour = smoothstep(0.08, 0.55, cvx), load = smoothstep(-0.05, -0.5, cvx).max(smoothstep(0.2, 0.7, dot(dd, windU)).mul(0.6)),
  hardS = scour.mul(0.8).add(sdt.mul(0.35)).add(0.25).sub(load.mul(0.5)).clamp(0, 1),
  snowTone = float(1).add(sdt.mul(0.045)).sub(scour.mul(0.05)).add(load.mul(0.025)).sub(smoothstep(0.35, 0.8, snRip).mul(stp).mul(0.05)).sub(r1.mul(0.012)),
  tint = mix(SNOWT.mul(r1.mul(1.4).clamp(0, 1).mul(0.08).add(0.92)).mul(snowTone).mul(mix(1, 0.973, scour.mul(0.7))).mul(win ? 1 : n17.mul(0.2).add(n08.mul(0.12)).add(sN2.x.add(sN2.y).mul(0.12)).mul(nE).add(1)) /* hollows see less sky: the only thing that shows the snow's relief in shade (the window has its own) */, vec3(1), rockD), /* the snow's hue is SNOWT everywhere: scour, load and hollows change its lightness only, the light its colour */
  snowC = vec3(vc.y.max(0.93)).div(vc.max(1e-3)); // snow is white whatever the layer tint under it: one number for the three channels (each with its own floor let the blue of a river bed through, a tinted line along the bank)
 /* the relief of the beds and joints comes and goes over 50 to 200 m of the face (sines, no noise read) */
 const bedR = P.x.div(29).add(yL.div(43).sin().mul(1.5)).sin().add(P.z.div(33).add(1).sin()).mul(0.4).add(0.6).clamp(0.3, 1);
 /* near by, in metres: the snow's soft hollows (1.7 and 0.8 m, the noises of the snow line), low ridges along the wind 0.4 m apart, and the snow's own thickness, 10 cm over the edge: its lip. The slope
    is taken over the real step between two pixels (bumpMap takes every step as 1 long), so it is the same at every distance and angle, and in the tracer's bake. The window's snow has its own normal */
 const sasE = win ? float(0) : gc(dist.lessThan(150).and(rockD.lessThan(1)), () => mx_noise_float(vec3(dot(P.xz, windU).div(1.6), dot(P.xz, wp).div(0.42), P.y.div(0.9)).add(5.2)));
 const snH = (win ? float(0) : n17.mul(0.16).add(n08.mul(0.035)).add(sasE.mul(0.045)).mul(rockD.oneMinus())).add(smoothstep(0.04, -0.07, xO).mul(0.1).mul(smoothstep(0.05, 0.02, pixP)));
 const stX = dFdx(positionWorld), stY = dFdy(positionWorld), acX = cross(stY, normalWorld), acY = cross(normalWorld, stX), arE = dot(stX, acX),
  snG = acX.mul(dFdx(snH)).add(acY.mul(dFdy(snH))).mul(arE.sign()).div(arE.abs().max(1e-9)), snT = snG.div(length(snG).max(1)).mul(nE).mul(rp.oneMinus());
 const nb = bumpMap(hgt.add(rip.mul(0.05).mul(rk)) /* upright streaks: for rock, on a snow bank they read as a curtain */.add(cA.b.mul(0.55).mul(fd(150, 900)).add(cB.b.mul(1.6).mul(fd(700, 4000)).mul(cBw)).add(cC.b.mul(4).mul(smoothstep(300, 1500, dist)).mul(fd(4000, 9000))).add(cM.b.mul(1.2).mul(cMw)).mul(rk).mul(bedR)).add(td.mul(0.22).mul(rk)), tx ? dist.mul(px).div(tx).clamp(BUMP_LIM[0], BUMP_LIM[1]).mul(BUMP) : 3);
 const toV = v => cameraViewMatrix.mul(vec4(v, 0)).xyz; /* a difference of normals must keep its length: transformNormalToView normalises, so every tilt became a unit push and a tilt that faded to 0 became NaN (no direct light on any ground past the fades) */
 const fN = toV(vec3(fs.x.negate(), 1, fs.y.negate()).normalize().sub(normalWorld)).mul(smoothstep(250, 700, dist));
 /* the sum of the world tilts is capped (1.2 near, 0.3 from 2.5 km): a face turned from the sun must not be lit by a tilt that is only there to give it grain, and in grazing light a big tilt at a pixel flips its shade */
 const relT = gT.mul(rk.mul(0.4)).add(dTex.mul(rk.mul(1.5).add(0.25))).add(dBig.mul(rk)).add(cliffT.mul(rk)).add(detT.mul(rk)), relTc = relT.mul(float(1).min(mix(1.2, 0.3, smoothstep(300, 2500, dist)).div(length(relT).max(1e-4))));
 const rnR = nb.add(fN).sub(toV(relTc)).normalize();
 /* the relief may not turn a face past the terminator that the face itself does not: with g = N_geo . L and n = N_relief . L, n is cut to max(0, g) + s * smoothstep(-0.1, 0.35, g) by removing the excess along L
    (a face turned away from the sun, g < -0.1, gets none). N_geo is the mesh's smooth normal near the camera and, from 300 to 800 m out, the 20 m slope texture's (the 5 m one carries ribs that are not the face);
    s 0.35 near, 0.2 from 3 km. Rock only: snow and the overcast ambient keep what they had. */
 const gG = mix(normalWorld, vec3(gr.x.negate(), 1, gr.y.negate()).normalize(), smoothstep(300, 800, dist)).normalize(),
  Lv = cameraViewMatrix.mul(vec4(sunU, 0)).xyz.normalize(), gg = toV(gG).dot(Lv), nn = rnR.dot(Lv),
  allow = gg.max(0).add(mix(0.35, 0.2, smoothstep(300, 3000, dist)).mul(smoothstep(-0.1, 0.35, gg))),
  rnC = rnR.sub(Lv.mul(nn.sub(allow).max(0))).normalize();
 const rn0 = NOREL ? nb : mix(rnR, rnC, smoothstep(0, 0.3, rk));
 /* the relief's world-space normal (the tilt terms of rn0 on the mesh normal, without the screen-space bump), a separate output for baking: m.reliefNormalNode */
 m.reliefNormalNode = normalWorld.sub(relTc).normalize();
 const snowRel = toV(dSnow.mul(mix(smoothstep(0.74, 0.9, normalWorld.y), smoothstep(0.3, 0.6, normalWorld.y).mul(1.4), nE)).add(vec3(sp2.x, 0, sp2.y).mul(snRip).mul(mix(0.55, 0.3, stp)).mul(smoothstep(0.35, 0.6, normalWorld.y)))) /* seen from above it stretches into stripes on steep banks */.mul(rk.oneMinus()).mul(rp.oneMinus()).sub(toV(snT));
 const fl = floorNodes(P, tr ?? cameraPosition), /* the forest floor (floor.js): hollows and dents tilt the normal, litter and shade go into the colour */
  floorRel = toV(fl.rel).mul(rp.oneMinus()).mul(rockD.oneMinus());
 const bare = cov.max(rockD).max(rp);
 const sunOnly = SUNONLY && !tr && !win;
 if (sunOnly) m.receivedShadowNode = sh => sh.mul(sunG(texture(shTex)));
 const sunR = tr ? null : shadeG(texture(shTex)), sunF = tr ? float(1) : shade(null, sunOnly, sunR).mul(farTreeShadow({ sh: texture(shTex), pm: vec2(positionWorld.x.add(wxu), positionWorld.z.add(wzu)), ps: positionWorld.xz, n: normalWorld, dist: length(positionWorld.xz.sub(cameraPosition.xz)), sunD: sunU, shadowK })), steepF = tr ? float(1) : slopeF();
  m.normalNode = win ? mix(materialNormal, rn0, smoothstep(0, 0.5, rockD)).add(snowRel).add(floorRel).normalize() : mix(rn0.add(snowRel).add(floorRel), transformNormalToView(rv.nrm), rw).normalize(); /* water lies flat */
 /* the tracer's normal map: the same without the cut at the terminator (rnC): the tracer casts the shadow itself and the map holds no sun */
 if (tr) m.bakeNormalView = win ? mix(win.normal, NOREL ? nb : rnR, smoothstep(0, 0.5, rockD)).add(snowRel).add(floorRel).normalize() : mix((NOREL ? nb : rnR).add(snowRel).add(floorRel), transformNormalToView(rv.nrm), rw).normalize();
 if (!win) m.roughnessNode = mix(mix(float(0.85), mix(float(0.97), float(0.62), hardS), rockD.oneMinus().mul(0.7)), rv.rough, rw); /* rv.rough: 0.05 plus the slope variance of the ripples too small for the pixel (riverPaint.js) */
 /* window: Live owns the emissive (snow glow, sparkle); it scales with the diffuse colour, so it is dark on rock by itself */
 if (!tr) m.sssGate = sunR; /* no glow in the mountains' shadow, at any distance: the sun's own shadow map does not reach an emissive term, and shaded snow showed a pale vein along every line where a sun it does not see would graze it */
 if (!win && !tr) m.emissiveNode = sssN.mul(bare.oneMinus());
 if (!win && !tr) m.specularIntensityNode = cov.oneMinus(); /* crowns have no surface gloss: a reflection of sun and sky off the ground does not belong on a dark stand */
 if (!tr) m.clearcoatNode = win ? materialClearcoat.mul(bare.oneMinus()) : bare.oneMinus();
 if (!tr) m.sheenNode = vec3(m.sheenColor.r, m.sheenColor.g, m.sheenColor.b).mul(m.sheen).mul(bare.oneMinus());
 /* a snow patch keeps the albedo of snow: the cover edge is sharp (a half mix of snow and rock was putty grey on small patches high on a wall) and in open shade snow is floored at 0.55 of full light (sun-shadow grid x steep shade x rib took it to 0.3, rock level for the eye) */
 const rockC = mix(smoothstep(0.3, 0.7, rockD), rockD, nE), awayK = tr ? 1 : smoothstep(0, 0.45, normalWorld.dot(sunU)).mul(0.88).add(0.12),
  /* snow turned from the sun has no sunlight to lose: the baked shadow (a factor on ALL the light) took its sky light down to 0.55 a second time, a grey oval with the shadow's outline on a smooth steep bowl (view k). There it counts for 0.12 of itself (0.95), and more as the sun meets the ground, whole from n.l 0.45 */
  sunS = mix(sunF.max(0.55).oneMinus().mul(awayK).oneMinus(), sunF, rockC);
 /* sun-shadow grid x steep-face shade x gully (rib) shade: the product reached 0.22 on snow on a steep face in shade (0.04 for rock there), 5x rock but, with the cover edge and the dust, near rock's tone to the eye: snow's is floored at 0.5 */
 const lightK = sunS.mul(mix(mix(1, steepF, 0.55), steepF, rockD)).mul(mix(mix(mix(0.74, 0.76, rockD), mix(1.04, 1.06, rockD), smoothstep(-1.1, 0.9, rib)), 1, skyK.mul(tr ? 0 : SK.ribCut)));
 /* the tracer's far rock: its light comes from the mesh, whose cells are 40-110 m past a kilometre, so on a wall turned from the sun no ledge or rib ever catches it and all that is left is even sky light: a smooth grey shape. The bake
    holds what Live's light on the same relief is of the light the tracer itself gives there: S (3.1 a n + sky) with S = the mountains' shadow grid, n = the relief's n.l behind the same cut (rnC), a = the sun's strength (shadowK), sky = 1 under a dull
     sky and 0.8 beside a full sun (Live's probes see less of it than the tracer's open mesh), more on a ledge and less under one (the mesh has neither), and the dust on a lit ledge. 1 where the mesh itself is in the sun (the normal map does it there), on snow, near by and under a dull sky */
 const reliefK = !tr ? 1 : (() => {
  const a = float(1).sub(shadowK).div(1 - LOOK.shadow), s = shadeG(texture(shTex)), n = rnC.dot(Lv).max(0), up = rnR.dot(toV(vec3(0, 1, 0))).sub(normalWorld.y);
  const r = mix(shadowK, float(1), s).mul(vec3(1.08, 0.98, 0.86).mul(n.mul(a).mul(3.1)).add(mix(1, up.add(1.1).clamp(0.6, 1.6).mul(0.8), a))), dust = smoothstep(0.372, 0.358, t).mul(smoothstep(0.08, 0.35, n)).mul(a);
  return mix(vec3(1), r.mul(dust.add(1)), s.mul(smoothstep(0, 0.12, normalWorld.dot(sunU))).oneMinus().mul(rockC).mul(smoothstep(300, 900, dist)));
 })();
 const gcol = materialColor.mul(tint).mul(mix(snowC, rockCol.div(vc.max(1e-3)), rockC)).mul(mix(vec3(1), crown.div(vc.max(1e-3)), cov)).mul(mix(1, mix(0.86, 1.06, smoothstep(-0.7, 0.7, cvx)), rockD.oneMinus())).mul(mix(1, mix(0.974, 1, smoothstep(-0.8, 0.3, cvx)), rockD.oneMinus())).mul(tr ? reliefK.mul(mix(1, TR_ROCK, rockD)).mul(mix(mix(0.74, 0.76, rockD), mix(1.04, 1.06, rockD), smoothstep(-1.1, 0.9, rib))) : mix(lightK.max(0.5), lightK, rockC)).mul(tr ? 1 : macroBright); // rib: less sky seen from a gully floor than from a crest
 const col0 = win ? gcol : mix(mix(gcol, gcol.mul(vec3(0.8, 0.86, 0.92)), rv.ice.mul(smoothstep(486, 500, positionWorld.x.abs().max(positionWorld.z.abs()))) /* none beside the window's bank ribbons, which run on to 488 m and have none: it drew their border */), rv.col, rp), litCol = vec3(0.21, 0.16, 0.115).mul(mx_noise_float(P.div(0.3)).mul(0.25).add(0.9));
 m.colorNode = mix(col0.mul(fl.dk.oneMinus()), litCol, fl.lit.mul(0.75).mul(rockD.oneMinus()).mul(rp.oneMinus()));
 if (!tr) m.colorNode = m.colorNode.mul(footMul(dist)); /* the near trees' contact shade (footTex.js): a term of the ground's own colour, 0 from 40 m on, never in the tracer */
 /* the window draws max(|x|, |z|) < 450: discard it here. A mask, not alphaTest: Live's G-buffer reads alphaTest > 0 as a thin foliage card
    (pipe.js diffuseColor.a), which the probe GI lights partly from below (wrong for ground) */
 /* the baked sky view (skybake.js): sky and bounced light only. Chunks carry it per vertex (no new sampler), the window reads the byte texture. aoNode reaches the environment and hemisphere light (the Live pass without the GI cache),
    m.lqSky is what live/pipe.js multiplies into the probe GI. Not for the path tracer. */
 if (!tr) {
  const sRaw = win ? skyTexPoint(positionWorld.x.add(wxu), positionWorld.z.add(wzu)) : attribute('sky', 'float'), occ = skyOcc(sRaw, win ? SK.window : 1), alb = rockD.oneMinus().mul(0.7).add(0.18);
  m.aoNode = multiBounce(occ, alb);
  m.lqSky = occ;
 }
 return m;
};

let ctx = null;
export function initMacro(c) {
 ctx = c;
 c.scene.add(root);
 onMacro(on);
 /* sun / wind only: rewrite the shadow texture in place, no chunk rebuild */
 onShade(refill);
}
/* the chunk pool (240 meshes, about 13 MB of vertex arrays), the material and the window skirt: made on the first world publish, not at boot */
function alloc() {
 const { scene, Ht, tCol } = ctx;
 const idx = new THREE.BufferAttribute(chunkIndex(), 1);
 shTex ??= shadowTex();
 mat = mkMat();
 for (let s = 0; s < POOL; s++) {
  const g = new THREE.BufferGeometry();
  const a = (n, c) => new THREE.BufferAttribute(new Float32Array(NV * c), c);
  g.setAttribute('position', a(0, 3));
  g.setAttribute('normal', a(0, 3));
  g.setAttribute('color', a(0, 3));
  g.setAttribute('uv', a(0, 2));
  g.setAttribute('cf', a(0, 3));
  g.setAttribute('sky', new THREE.BufferAttribute(new Float32Array(NV).fill(1), 1));
  g.setIndex(idx);
  g.boundingSphere = new THREE.Sphere();
  const m = new THREE.Mesh(g, mat);
  m.visible = false;
  m.frustumCulled = true;
  m.userData.noTrace = true;
  m.receiveShadow = true;
  root.add(m);
  slots.push(m);
 }
 book = makeBook(slots);
 morph = makeMorph(book.live);
 /* window skirt: a 10 m wall around the Â±450 edge (heights Ht at the border, tint tCol), so a crack to the macro ring never shows sky */
 /* empty position and uv: the tracer's BVH pass reads geometry.attributes.position.count, snowMat reads uv */
 const g0 = new THREE.BufferGeometry();
 g0.setAttribute('position', new THREE.Float32BufferAttribute([], 3));
 g0.setAttribute('uv', new THREE.Float32BufferAttribute([], 2));
 skirt = new THREE.Mesh(g0, snowMat.clone());
 skirt.material.vertexColors = true;
 skirt.material.side = THREE.DoubleSide;
 skirt.visible = false;
 skirt.userData.noTrace = true;
 scene.add(skirt);
 apron = new THREE.Mesh(new THREE.BufferGeometry(), skirt.material);
 apron.visible = false;
 apron.userData.noTrace = true;
 apron.receiveShadow = true;
 apron.frustumCulled = false;
 scene.add(apron);
 skirt.userData.build = () => {
  const P = [];
  const C = [];
  const I = [];
  const n = 300;
  const ring = [];
  for (let s = 0; s < 4; s++) for (let i = 0; i < n; i++) { const t = -450 + (900 * i) / n; ring.push(s === 0 ? [t, -450] : s === 1 ? [450, t] : s === 2 ? [-t, 450] : [-450, -t]); }
  ring.forEach(([x, z]) => {
   const y = Ht(x, z);
   const c = tCol(x, z, y);
   P.push(x, y, z, x, y - 10, z);
   C.push(...c, ...c);
  });
  const L = ring.length;
  for (let i = 0; i < L; i++) { const a = i * 2, b = ((i + 1) % L) * 2; I.push(a, a + 1, b, b, a + 1, b + 1); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(C, 3));
  /* u along the ring, v down the wall: top and bottom vertex had the same uv, so the uv's derivative down the wall was 0 and the normal map's tangent frame (three derives it from dFdx / dFdy of uv) divided by 0: a NaN normal, a pitch black wall */
  g.setAttribute('uv', new THREE.Float32BufferAttribute(ring.flatMap(([x, z], i) => [i / 8, 0, i / 8, 1.25]), 2));
  g.setIndex(I);
  /* up, like the snow beside it: the wall's own horizontal normals lit it as a steep face in shade (pitch black where a crack showed it) */
  g.setAttribute('normal', new THREE.Float32BufferAttribute(ring.flatMap(() => [0, 1, 0, 0, 1, 0]), 3));
  skirt.geometry.dispose();
  skirt.geometry = g;
  APRON.sink = GT.sinkApron; /* the apron and the macro band sink under the river's ribbon that runs on past the border */
  const A = apronMesh(HgGrid, macro.S.M, tCol), /* the plain 3 m grid, not Ht: the river ribbon's banks follow the grid on both sides of the border, the apron must lie on the same ground */ ag = new THREE.BufferGeometry();
  ag.setAttribute('position', new THREE.Float32BufferAttribute(A.P, 3));
  ag.setAttribute('color', new THREE.Float32BufferAttribute(A.C, 3));
  ag.setAttribute('uv', new THREE.Float32BufferAttribute(A.U, 2));
  ag.setIndex(A.I);
  ag.computeVertexNormals();
  /* the same settling relief the window ground gets (carve): by world position, so both sides of the border carry one surface */
  { const N = ag.attributes.normal.array; for (let i = 0; i < A.P.length / 3; i++) bumpN(N, i, A.P[i * 3], A.P[i * 3 + 2], A.P[i * 3 + 1]); edgeNormals(N, groundN(), (x, z) => macro.S.top(x, z, 2.5) /* with the near chunks' rock detail */); /* last: carve has put the relief in the window's normals already */ }
  /* what the strip was built from: a few inner-row heights, checked against the live Ht (apronDrift) */
  apronRef = []; for (let k = 0; k < 64; k++) { const t = -450 + (900 * k) / 63, q = [[t, -449.9], [449.9, t], [t, 449.9], [-449.9, t]][k & 3]; apronRef.push([q[0], q[1], HgGrid(q[0], q[1])]); }
  winV = MF.win ?? 0;
  apron.geometry.dispose();
  apron.geometry = ag;
 };
}

/* the sky view arrived (or went): every chunk on screen takes its per-vertex values from it */
setRockSky(fillSkyAttr);
onSkyBake(() => {
 rockSkyRefill();
 for (const m of slots) if (m.visible && m.userData.c) { const g = m.geometry, c = m.userData.c; fillSkyAttr(g.attributes.sky.array, g.attributes.position.array, wxu.value, wzu.value, c.size / 32); g.attributes.sky.needsUpdate = true; }
});
const refill = () => {
 if (!shTex) return;
 sendExpo();
 fillShadow(shTex.image.data);
 shTex.needsUpdate = true;
};
/* a rebuilt world: new heights everywhere, so every chunk is rebuilt; the window gets the shadow factor and its skirt */
function on() {
 const w = !!MF.M;
 root.visible = w;
 if (w && !skirt) alloc();
 if (!skirt) return;
 skirt.visible = w;
 apron.visible = w;
 if (!w) {
  book.reset().forEach(m => (m.visible = false));
  stopWorkers();
  windowShade(false);
  return;
 }
 wxu.value = macro.world.wx;
 wzu.value = macro.world.wz;
 farEdgeSet(shTex, true, macro.world.wx, macro.world.wz);
 refill();
 canopyStart();
 grTex ??= gradTex();
 fillGrad();
 fnTex ??= fineTex();
 fillFine();
 windowShade(true);
 ver = -1;
}

/* the window material samples the same shadow grid (its own sun shadow only reaches Â±60 m); off restores snowMat exactly */
/* the snow and soil along the window's rivers (gen/terrain.js build): the window ground's own look times the ribbon's vertex colours. With the plain lake skirt snow the band stood out as a smooth white strip */
let rivM = null;
export const riverMat = () => {
 if (!rivM) {
  rivM = snowMat.clone();
  winOn = false; /* the next windowShade(true) gives it the ground's nodes */
  if (MF.M && skirt) windowShade(true);
 }
 return rivM;
};
function windowShade(onn) {
 if (onn === winOn) return;
 winOn = onn;
 if (onn) {
  groundNodes(snowMat, true);
  /* the skirt was cloned before these nodes existed: it took snowMat's plain look. Same ground look as the window it hangs from */
  for (const sm of [skirt?.material, rivM]) if (sm) { sm.copy(snowMat); for (const k of ['colorNode', 'normalNode', 'clearcoatNode', 'sheenNode', 'aoNode', 'roughnessNode', 'emissiveNode']) sm[k] = snowMat[k]; /* copy() leaves nodes behind: the apron and the river banks stayed plain white beside the ground */ sm.vertexColors = true; sm.side = THREE.DoubleSide; sm.lqSky = snowMat.lqSky; sm.sssGate = snowMat.sssGate; sm.needsUpdate = true; if (sm === rivM) sm.userData = { ...sm.userData, shared: true }; }
 } else snowMat.colorNode = snowMat.normalNode = snowMat.clearcoatNode = snowMat.sheenNode = snowMat.aoNode = snowMat.lqSky = snowMat.sssGate = null;
 snowMat.needsUpdate = true;
}

/* far canopy: no longer per vertex. The cover, conifer share and snag share live in the world map (shadowTex G / B / A, 8 m texels, canopy.js canopyJob) that groundNodes reads per pixel; cf stays a zero
   attribute (tracer.js merges it) */
const canopyTint = cf => cf.fill(0);
let cUp = 0;
/* a new world: the map is cleared and its work list handed to the chunk workers (forest.js); a 40 m picture within a second, every 8 m texel some seconds later */
function canopyStart() {
 const a = shTex.image.data;
 for (let i = 0; i < a.length; i += 4) a[i + 1] = a[i + 2] = a[i + 3] = 0;
 CMJ.job = canopyJob(a);
 CMJ.gen++;
 cUp = 0;
}
function canopyWork() {
 const t = performance.now(), J = CMJ.job;
 if (!J?.dirty || (J.left && cUp && t - cUp < 1500)) return;
 shTex.needsUpdate = true; /* uploads the map and its mips: 8 MB, so at most every 1.5 s while it fills */
 J.dirty = false;
 cUp = t;
 if (!J.left) CMJ.job = null;
}

/* the main-thread inputs of chunkFill.js */
const env = () => ({ S: macro.S, grid: macro.grid, world: macro.world, lyr: MF.lyr, Ht: ctx.Ht });
/* one chunk into the caller's arrays; can: forest cover on the small near chunks too (the tracer draws no macro trees). Synchronous, main thread (tracer.js) */
export function fillChunk(c, o, cf, can, tr) {
 const r = fillMacro({ ...env(), apron: !tr }, c, o); /* tr: the path tracer's ground has no apron mesh (it ramps the macro to the window's edge instead) */
 canopyTint(cf);
 return r;
}
let chunkEp = 0, morph = null; /* chunkEp: counts the changes of the chunks on screen (sinkPass); morph: chunkMorph.js, made with the pool */
const SINK = 6; /* the coarse cover lies this far under the ground, placeholders of old chunks 3 m */
const sinkY = m => (m.userData.c.base ? -SINK : m.userData.old ? -3 : 0);
const show = (m, c, lo, hi) => {
 const g = m.geometry;
 g.attributes.cf.array.fill(0);
 fillSkyAttr(g.attributes.sky.array, g.attributes.position.array, wxu.value, wzu.value, c.size / 32);
 for (const k of ['position', 'normal', 'color', 'uv', 'cf', 'sky']) g.attributes[k].needsUpdate = true;
 g.boundingSphere.center.set(c.x0 + c.size / 2, (lo + hi) / 2, c.z0 + c.size / 2);
 g.boundingSphere.radius = Math.hypot(c.size / 2 * 1.42, (hi - lo) / 2) + 1;
 m.position.y = sinkY(m);
 m.visible = true;
 morph.built(m, c, performance.now());
 chunkEp++;
};
/* the chunks on the window ground: Ht is editable state of the main thread, so their worker first sends the points it needs (chunkFill.js askGround), gets the heights back and builds the chunk: about 1 ms here per chunk
   instead of the whole build (30 ms and more; in 4 ms slices it ran through the first 600 frames of a still camera and kept Live from settling). The coarser tile that covers the place stays on screen until then. */
const ASK_MS = 2;
function answer() {
 const t0 = performance.now();
 while (WK.asks.length && performance.now() - t0 < ASK_MS) {
  const { w, r } = WK.asks.shift(), c = r.gen === WK.gen && book.want.find(q => q.k === r.k);
  if (!c || book.live.has(r.k)) { if (r.gen === WK.gen) WK.inflight.delete(r.k); continue; }
  const m = { c: { k: c.k, x0: c.x0, z0: c.z0, size: c.size }, gen: WK.gen, ...giveGround(r, ctx.Ht, APRON.sink) };
  w.n++;
  w.postMessage(m, [m.hv.buffer, m.sv.buffer]);
 }
}

/* ---- the chunk workers: the macro grid once per world, then { c, gen, nowin } -> the vertex arrays (transferred). A result is dropped when its gen is stale or its chunk is no longer wanted. */
const WK = { list: [], gen: 0, done: [], asks: [], inflight: new Set(), todo: [], sel: [], bases: [], sig: '', ms: 0, n: 0 };
const NJOB = 2, UPLOADS = 6, UP_MS = 3;
function stopWorkers() {
 WK.list.forEach(w => w.terminate());
 WK.list = [];
 WK.gen++;
 WK.done = [];
 WK.asks = [];
 WK.inflight.clear();
 WK.todo = [];
}
/* a new world: stale answers drop by gen; the workers get the grid (each its own copy, as forest.js) */
function initWorkers() {
 WK.gen++;
 WK.done = [];
 WK.asks = [];
 WK.inflight.clear();
 WK.todo = [];
 if (!WK.list.length) {
  const n = Math.max(1, Math.min(3, (navigator.hardwareConcurrency || 4) - 2));
  WK.list = [...Array(n)].map(() => {
   const w = new CW();
   w.n = 0;
   w.onmessage = ({ data }) => (w.n--, data.ask ? WK.asks.push({ w, r: data }) : WK.done.push(data));
   return w;
  });
 }
 const W = macro.world, L = MF.lyr;
 const m = { grid: plain(macro.grid), world: { wx: W.wx, wz: W.wz, L0: W.L0 }, lyr: { treeline: L.treeline, snowline: L.snowline, cover: L.cover }, expo: mx.expo };
 WK.list.forEach(w => w.postMessage(m));
 photoP.then(b => { if (b) { WK.list.forEach(w => w.postMessage({ photo: b })); setRockPhoto(new Uint8Array(b)); WK.photo = true; } }); /* messages are in order: the grid, then the photo, then the tiles */
}
/* sun / wind only: the exposure grid for the chunks still to come (built ones keep theirs, as before) */
const sendExpo = () => WK.list.forEach(w => w.postMessage({ expoOnly: true, expo: mx.expo }));
/* the wanted chunks that are not live, coarse cover first, then nearest, those behind the camera last */
function sortTodo(p, dir) {
 const key = c => {
  if (c.base) return c.d;
  const dx = c.x0 + c.size / 2 - p.x, dz = c.z0 + c.size / 2 - p.z;
  return 1e5 + c.d + (c.d > c.size * 0.5 && dx * dir.x + dz * dir.z < 0 ? 3000 : 0);
 };
 WK.todo = book.want.filter(c => !book.live.has(c.k)).map(c => [key(c), c]).sort((a, b) => a[0] - b[0]).map(a => a[1]);
}
/* the wanted set: the selection, plus every coarse cover chunk some selected chunk over it is still missing */
const wantSet = () => wantWithBases(WK.sel, WK.bases, book.live);
/* the sinking, the retarget and the order, when the selection or the set of live chunks changed */
function refresh(p, dir, force) {
 const w = wantSet(), sig = w.map(c => c.k).join();
 if (!force && sig === WK.sig) return;
 WK.sig = sig;
 book.retarget(w).forEach(m => (m.visible = false));
 book.live.forEach(m => (m.position.y = sinkY(m)));
 sortTodo(p, dir);
}
/* the 1.2 m chunk under the finished tiles goes down (rockTiles.js chunkSink): redone when the set of tiles on screen or of chunks changes, at most every 120 ms */
let sinkSig = '', sinkT = 0;
function sinkPass() {
 if (!book || !macro.world || performance.now() - sinkT < 120) return false;
 const L = rockLive(), sig = rockLiveEpoch() + ':' + chunkEp + ':' + book.live.size;
 if (sig === sinkSig) return false;
 sinkSig = sig; sinkT = performance.now();
 const ox = -macro.world.wx - ROOT / 2, oz = -macro.world.wz - ROOT / 2; let any = false;
 for (const m of book.live.values()) {
  const c = m.userData.c, Y0 = m.userData.y0;
  if (!c || c.base || c.size > 40 || !Y0 || !m.visible || m.userData.mo || (!L.size && !m.userData.sunk)) continue;
  const a = m.geometry.attributes.position, n = chunkSink(c, a.array, Y0, ox, oz, NC, L, L.gOf);
  if (n || m.userData.sunk) { a.needsUpdate = true; any = true; }
  m.userData.sunk = n > 0;
 }
 return any;
}
/* answers into the pool: at most UPLOADS and UP_MS per frame (the copy into the attributes; the GPU upload comes with the render) */
function intake() {
 const t0 = performance.now();
 let n = 0;
 while (WK.done.length && n < UPLOADS && performance.now() - t0 < UP_MS) {
  const r = WK.done.shift();
  if (r.gen !== WK.gen) continue;
  WK.inflight.delete(r.k);
  const c = book.want.find(q => q.k === r.k);
  const m = c && !book.live.has(r.k) ? book.take(c) : null;
  if (!m) continue;
  const a = m.geometry.attributes;
  a.position.array.set(r.pos);
  a.normal.array.set(r.nor);
  a.color.array.set(r.col);
  a.uv.array.set(r.uv);
  show(m, c, r.lo, r.hi);
  WK.ms += r.ms;
  WK.n++;
  n++;
 }
 return n;
}
function dispatch() {
 for (const w of WK.list) {
  while (w.n < NJOB) {
   const c = WK.todo.find(q => !book.live.has(q.k) && !WK.inflight.has(q.k));
   if (!c) return;
   WK.inflight.add(c.k);
   w.n++;
   w.postMessage({ c: { k: c.k, x0: c.x0, z0: c.z0, size: c.size }, gen: WK.gen, nowin: !!c.base && inWindow(c), ask: !c.base && inWindow(c), sink: !!APRON.sink });
  }
 }
}
/* wanted chunks not live yet (what is still to come) */
export const chunksLeft = () => (book ? book.want.reduce((n, c) => n + (book.live.has(c.k) ? 0 : 1), 0) : 0);
export const chunkStats = () => ({ workers: WK.list.length, inflight: WK.inflight.size, msPerChunk: WK.n ? WK.ms / WK.n : 0, built: WK.n });

/* per frame: reselect when the camera moved, build the nearest missing chunk, release meshes whose replacement is complete (placeholders sink 3 m so they never z-fight) */
/* the height of the ground mesh on screen at (x, z), -Infinity where no chunk is live: ice, and the coarser tiles that show while finer ones still load, lie above the height functions */
export function drawnH(x, z) {
 let y = -Infinity;
 if (book && macro.S) for (const m of book.live.values()) {
  const c = m.userData.c;
  if (!m.visible || !c || x < c.x0 || z < c.z0 || x > c.x0 + c.size || z > c.z0 + c.size) continue;
  const P = m.geometry.attributes.position.array, e = c.size / (NC - 1), u = (x - c.x0) / e, v = (z - c.z0) / e, i = Math.min(NC - 2, u | 0), j = Math.min(NC - 2, v | 0), fx = u - i, fz = v - j,
   h = (a, b) => P[((j + b) * NC + i + a) * 3 + 1];
  y = Math.max(y, m.position.y + (fx + fz <= 1 ? h(0, 0) + (h(1, 0) - h(0, 0)) * fx + (h(0, 1) - h(0, 0)) * fz : h(1, 1) + (h(0, 1) - h(1, 1)) * (1 - fx) + (h(1, 0) - h(1, 1)) * (1 - fz)));
 }
 return y;
}
let apronRef = [], winV = 0, drift = 0;
/* dev check: the apron's inner row must match the window ground as it is now; a change that did not bump MF.win shows here (and rebuilds once) */
function apronDrift() {
 let m = 0;
 for (const [x, z, y] of apronRef) m = Math.max(m, Math.abs(HgGrid(x, z) - y));
 return m;
}
const _d = new THREE.Vector3();
let again = false; /* placeholders were let go after the last refresh */
export function updateChunks(cam) {
 if (!MF.M || !macro.S || !skirt) return false;
 let changed = false;
 const p = cam.position;
 if (ver === macro.ver && (++drift % 30 === 0) && apronRef.length && apronDrift() > 0.1) { console.warn('apron: the window ground changed by', apronDrift().toFixed(2), 'm without a version bump; rebuilding'); MF.win = (MF.win ?? 0) + 1; }
 if (ver !== macro.ver || winV !== (MF.win ?? 0)) {
  ver = macro.ver;
  book.reset().forEach(m => (m.visible = false));
  skirt.userData.build();
  initWorkers();
  lastSel = '';
  changed = true;
 }
 canopyWork();
 if (rocksFollow(cam)) changed = true;
 if (floorFollow(cam)) changed = true;
 cam.getWorldDirection(_d);
 const dl = Math.hypot(_d.x, _d.z) || 1, dir = { x: _d.x / dl, z: _d.z / dl };
 const key = [p.x >> 4, p.y >> 4, p.z >> 4, Math.round((Math.atan2(dir.x, dir.z) * 8) / Math.PI), rockWantSig()].join();
 let force = false;
 if (key !== lastSel) {
  lastSel = key;
  force = true;
  const gy = macro.S.M(p.x, p.z), cx = -macro.world.wx, cz = -macro.world.wz;
  if (steepG !== macro.grid) { steepG = macro.grid; steepF = macro.grid?.hf ? steepMap(macro.grid.hf, NF, FCELL, 5000) : null; }
  WK.sel = selectChunks(cx, cz, p.x, p.y, p.z, POOL - 84, gy, tileWant(rockWantedList()), steepF ? steepF(cx - ROOT / 2, cz - ROOT / 2) : null); /* steep rock splits one level further (steepMap.js) */
  WK.bases = baseChunks(cx, cz, p.x, p.y, p.z, gy);
 }
 if (force || again) (refresh(p, dir, force), (again = false)); /* the wanted set changes with the selection and the live chunks alone: a still camera over a finished ground works out nothing */
 /* workers' answers, at most UP_MS; the heights they ask for; then the next jobs */
 const got = intake();
 answer();
 if (got) (refresh(p, dir), (changed = true));
 dispatch();
 const mv = morph.pass(performance.now());
 if (mv.moved) changed = true;
 chunkEp += mv.done;
 if (sinkPass()) changed = true;
 if (WK.photo && updateRockTiles(cam, { root, mat, workers: WK.list, ver: macro.ver, env: { S: macro.S, grid: macro.grid, world: macro.world } })) changed = true; /* the fine rock tiles (rockTileMesh.js) */
 /* placeholders whose cover is done */
 const gone = book.sweep();
 gone.forEach(m => (m.visible = false));
 if (gone.length) again = changed = true;
 return changed || chunksLeft() > 0 && (WK.inflight.size > 0 || WK.done.length > 0);
}

/* the path tracer walks the scene: these raster meshes stay out of its BVH; for a real render (cam = its camera, not the Live GI build) tracer.js stands in for them */
export const macroTrace = (tracing, cam, R) => {
 if (ctx) tracing && cam ? tracerOn(ctx.scene, cam, R) : tracerFree(ctx.scene); /* out of Render: its colour maps go */
 root.userData.hid = tracing;
 root.visible = !tracing && !!MF.M;
 if (skirt) apron.visible = skirt.visible = !tracing && !!MF.M;
 ringTrace(tracing);
 
 rockTrace(tracing);
};
export const macroOn = () => !!MF.M;
export { ROOT, NC };
