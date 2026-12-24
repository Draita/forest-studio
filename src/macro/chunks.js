/* Macro terrain chunks (plan 2b, 2d). Quadtree over the 10 km macro grid: 33^2 chunks, split while dist < 2.5 * size, 10 m skirts,
   a fixed pool of meshes sharing one index buffer (vertex buffers are rewritten in place), built on the main thread, one chunk per frame at most (<= 4 ms budget).
   macroMat = snowMat's look (snow textures, sheen, sss) with altitude / slope / wind layers as vertex tint (field.js layerCol, the same function the window tCol uses),
   the sun-shadow grid as a texture, and a discard where max(|x|, |z|) < 450 (the window draws there). Not built for the tracer: userData.noTrace, hidden while it walks the scene. */
import { NF, FCELL, blur } from './fine.js';
import * as THREE from 'three/webgpu';
import { texture, attribute, vec3, vec2, uniform, positionWorld, normalWorld, cameraPosition, cameraViewMatrix, materialColor, materialNormal, materialClearcoat, float, smoothstep, mix, abs, max, step, length, vertexColor, dot, mx_noise_float, mx_noise_vec3, bumpMap, transformNormalToView, dFdx, dFdy, cross, Fn, If, vec4 } from 'three/tsl';
import { snowMat, sssN } from '../snowmat.js';
import { macro, mx, onMacro, onShade } from './world.js';
import { MF } from './field.js';
import { N, HALF, CELL } from './height.js';
import { ringTrace, shadowK } from './ring.js';
import { riverNodes } from './riverPaint.js';
import { rockTrace, rocksFollow } from './rockMesh.js';
import { floorNodes, floorFollow } from './floor.js';
import { canopyAt, CROWNS, onCrowns } from './canopy.js';
import { S as AS } from '../state.js';
import { AS as ASSETS } from '../lib/tex.js';
import LOOK from './presets/look.json' with { type: 'json' };
import LOD from './presets/lod.json' with { type: 'json' };
import { sstep } from '../lib/util.js';

import { tracerOn, tracerOff } from './tracer.js';
import { NC, NV, chunkIndex, buildChunk, selectChunks, makeBook, ROOT } from './chunkgrid.js';
import { COARSE } from './sample.js';

const POOL = 320; /* near the ground a view needs 250-280 chunks: at 240 (220 usable) the whole selection fell back a level, 10 m facets at the camera. a weak iGPU: fewer live chunk meshes (each holds 3 vertex arrays); selection is capped at POOL - 20, the rest hold placeholders */
const root = new THREE.Group();
root.name = 'macroTerrain';
root.userData.noTrace = true;
root.visible = false;
const wxu = uniform(0);
const wzu = uniform(0);
/* tune the macro ring's brightness against the window (1 = as the window) */
export const macroBright = uniform(1);
let shTex = null;
let winOn = false;
let mat = null;
let skirt = null;
const slots = [];
let book = null;
let ver = -1;
let lastSel = '';

const fillShadow = a => (mx.shadow ? a.forEach((_, i) => (a[i] = Math.round(mx.shadow[i] * 255))) : a.fill(255));
const shadowTex = () => {
 const a = new Uint8Array(N * N);
 fillShadow(a);
 const t = new THREE.DataTexture(a, N, N, THREE.RedFormat, THREE.UnsignedByteType);
 t.minFilter = t.magFilter = THREE.LinearFilter;
 t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
 t.needsUpdate = true;
 return t;
};
/* sun shadow factor for a world xz: 1 in the sun, LOOK.shadow (x the sun's strength, shadowK) in the mountains' shadow, ramped in over 70-130 m from the camera: the near ground has the
   sun shadow map's own (+-60 m). Window and macro alike: the macro ground kept the full grid shadow and read darker than the window at their edge by the camera */
const shade = sh => {
 /* grid point i sits at x = -HALF + i * CELL and texel i's centre is (i + 0.5) / N */
 const g = sh.sample(vec2(positionWorld.x.add(wxu).add(HALF).div(CELL).add(0.5).div(N), positionWorld.z.add(wzu).add(HALF).div(CELL).add(0.5).div(N))).r;
 const f = mix(shadowK, float(1), g); /* LOOK.shadow in a full sun, weaker under a weaker one (ring.js shadowK) */
 return mix(float(1), f, smoothstep(70, 130, length(positionWorld.xz.sub(cameraPosition.xz))));
};

/* steep faces read darker so the sun/shade split shows even under flat sky light: LOOK.steepShade in a full sun; under a weak one (overcast) 40 % of it,
   the sky light a steep face still misses, so shaded slopes don't go near black under a dull sky */
/* the path tracer's rock (tr): Live's rock is darkened by the steep shade and the ambient occlusion, the traced one gets all the light the snow round it throws back and came out 2.5x as bright against the snow */
const TR_ROCK = 0.5;
const steepK = uniform(LOOK.steepShade).onRenderUpdate(() => (steepK.value = 1 - (1 - LOOK.steepShade) * (0.4 + 0.6 * Math.min(1, Math.max(0, AS.sun?.intensity ?? 1)))));
const slopeF = () => mix(steepK, float(1), smoothstep(0.45, 0.95, normalWorld.y));
/* the macro terrain's light (sun-shadow grid, steep-face shade, macroBright) as a colour factor, for the other macro meshes (river ribbons, rock blocks) so they
   sit in the same light as the ground under them */
export const macroLit = () => {
 shTex ??= shadowTex();
 return shade(texture(shTex)).mul(slopeF()).mul(macroBright);
};
const FAR = LOD.canopy; /* canopy fade-in, m from the camera: from where the mid tier starts to thin (LOD.far, 1.5 km) to 200 m past where its trees are gone (LOD.fade, forest.js), 1.3 km soft, so the painted forest fills in what the thinned trees leave and no single dark tree stands on bare snow */
const CAN_MIN = 600; /* chunks this size and up carry the canopy (they sit >= 1.5 km out); smaller ones keep cf = 0 (no cover) */
/* the crown colours (canopy.js CROWNS: the mid tier's bake means once it has them), uniforms so a new bake recolours the far canopy without a chunk rebuild */
const CRU = { con: uniform(new THREE.Color()), brd: uniform(new THREE.Color()), sng: uniform(new THREE.Color()) };
const setCRU = C => Object.keys(CRU).forEach(k => CRU[k].value.setRGB(...C[k]));
setCRU(CROWNS);
onCrowns(setCRU);
const NOREL = (() => { try { return localStorage.getItem('noRel') === '1'; } catch { return false; } })();
const SNOWT = vec3(0.95, 0.975, 1.03);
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
 grTex.needsUpdate = true;
 topU.value = top - (macro.world?.L0 ?? 0);
};
/* rock_08 (Poly Haven, CC0, assets/textures) in world space, triplanar */
export const rockT = (() => {
 const L = (ch, srgb) => {
  const t = new THREE.TextureLoader().load(`${ASSETS}textures/rock_08_${ch}_1k.jpg`);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.anisotropy = 8;
  return t;
 };
 const n = new THREE.TextureLoader().load(`${ASSETS}textures/rock_08_nor_gl_1k.jpg`);
 n.wrapS = n.wrapT = THREE.RepeatWrapping;
 n.anisotropy = 8;
 const sn = new THREE.TextureLoader().load(`${ASSETS}textures/snow_field_aerial_nor_gl_2k.jpg`);
 sn.wrapS = sn.wrapT = THREE.RepeatWrapping;
 sn.anisotropy = 8;
 return { d: L('diff', 1), n, sn };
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
   tr: colour only, for the path tracer's map (tracer.js): a uniform with the render camera's position; the light is left to the tracer (no baked sun shadow or steep-face shade) */
export const groundNodes = (m, win, tr) => {
 /* bare rock (field.js layerCol: faces over ~40 deg and wind-scoured crests shed their snow): where the layer tint is rock or scree (luminance < 0.5-0.64,
    snow and meadow sit at 0.93-1, the forest floor at 0.7) the snow's sheen, clearcoat and subsurface glow go, so rock reads as rock and not as grey snow */
 /* far tier (plan 4b): the baked canopy `cf` = (cover, conifer share, snag share) fades in past the mid-tier trees (they fade out over the same 2.2-2.6 km):
    the crown colour over the ground tint by cover, as canopy.js canopyCol; under the crowns the snow's sheen and glow go as on rock */
 const far = smoothstep(FAR[0], FAR[1], length(positionWorld.xz.sub((tr ?? cameraPosition).xz))),
  cf = win ? vec3(0) : attribute('cf', 'vec3'),
  crown = mix(mix(CRU.brd, CRU.con, cf.y), CRU.sng, cf.z),
  cov = cf.x.mul(far);
 /* sub-grid detail (world space, so it holds still when the camera moves; each octave fades out before it goes sub-pixel): ridged noise breaks the 20 m grid's
    smooth slopes into ribs and gullies (bump), and decides where the snow cover sheds to dark rock: faces over ~30 deg, sharp-edged, with snow kept in the
    gullies and on ledges. Snow reads blue-white under a grey sky, rock stays dark. */
 const P = positionWorld.add(vec3(wxu, 0, wzu)),
  rv = win ? { water: float(0), ice: float(0), paint: float(0) } : riverNodes(P),
  rw = rv.water, rp = rv.paint, /* rw: open river water, dark and smooth; rp: everything the river paints over the ground (water and gravel bars, riverPaint.js): no rock, snow coat or glow there */
  dist = length(positionWorld.sub(tr ?? cameraPosition)),
  fd = (a, b) => smoothstep(a, b, dist).oneMinus(),
  rg = (s, o) => float(1).sub(mx_noise_float(P.mul(s).add(o)).abs()),
  r1 = rg(1 / 45, 3.1),
  r2 = rg(1 / 15, 7.7).mul(fd(300, 2600)),
  r3 = mx_noise_float(P.mul(1 / 3.1).add(11.3)).mul(fd(80, 600)),
  /* strata: horizontal bands that tilt and wobble (a ledge every ~18 m of height); couloirs: vertical streaks */
  bm = smoothstep(0.1, 0.45, mx_noise_float(P.div(260).add(6.6))),
  sb = mx_noise_float(P.div(90).add(4.4)).mul(14).add(P.y).add(P.x.mul(0.06)).mul(2 * Math.PI / 37).sin().add(mx_noise_float(P.div(9).add(5.1)).mul(0.5)).add(mx_noise_float(P.div(33).add(8.1)).mul(0.6)).mul(bm),
  rip = mx_noise_float(vec3(P.x.div(4.5), P.y.div(30), P.z.div(1.7)).add(2.5)).mul(fd(40, 450)),
  gat = (ox, oz) => texture(grTex ??= gradTex()).sample(vec2(positionWorld.x.add(wxu).add(ox).add(HALF).div(CELL).add(0.5).div(N), positionWorld.z.add(wzu).add(oz).add(HALF).div(CELL).add(0.5).div(N))).xy,
  fs = texture(fnTex ??= fineTex(), vec2(positionWorld.x.add(wxu).add(HALF).div(FCELL).add(0.5).div(NF), positionWorld.z.add(wzu).add(HALF).div(FCELL).add(0.5).div(NF))),
  rib = fs.z.div(3).add(fs.w.div(11)).clamp(-1.5, 1.5),
  gr = gat(0, 0),
  gdir = v => v.negate().div(length(v).max(1e-4)),
  coh = dot(gdir(gr), gdir(gat(240, 0))).min(dot(gdir(gr), gdir(gat(-240, 0)))).min(dot(gdir(gr), gdir(gat(0, 240)))).min(dot(gdir(gr), gdir(gat(0, -240)))),
  dd = gr.negate().div(length(gr).max(1e-4)),
  uu = P.x.mul(dd.y.negate()).add(P.z.mul(dd.x)),
  ww = P.x.mul(dd.x).add(P.z.mul(dd.y)),
  nc = smoothstep(0.5, 1.1, length(gr)).mul(smoothstep(0.2, 0.6, coh)).mul(mx_noise_float(vec3(uu.div(24), P.y.div(110), P.y.div(400)).add(8.8)).mul(0.7)),
  hgt = r1.mul(1.4).add(r2.mul(0.12)).add(r3.mul(0.01)),
  vc = vertexColor(),
  cvx = texture(grTex ??= gradTex()).sample(vec2(positionWorld.x.add(wxu).add(HALF).div(CELL).add(0.5).div(N), positionWorld.z.add(wzu).add(HALF).div(CELL).add(0.5).div(N))).z.div(22),
  rl1 = mx_noise_float(vec3(P.x.div(70), P.y.div(400), P.z.div(70)).add(21.3)).abs().oneMinus().pow(2),
  rl2 = mx_noise_float(vec3(P.x.div(13), P.y.div(110), P.z.div(13)).add(5.9)).abs().oneMinus().pow(2),
  rl1o = mx_noise_float(vec3(P.x.add(11).div(70), P.y.add(40).div(400), P.z.add(11).div(70)).add(21.3)).abs().oneMinus().pow(2),
  lit = rl1.sub(rl1o).mul(fd(120, 2800)).mul(1.3),
  rf = (dx, dz) => mx_noise_float(vec3(P.x.add(dx).div(70), P.y.div(400), P.z.add(dz).div(70)).add(21.3)).abs().oneMinus().pow(2),
  gW = vec3(rf(5, 0).sub(rl1), 0, rf(0, 5).sub(rl1)).mul(fd(120, 2500).mul(14)),
  /* the triplanar weights from the 5 m slope texture's normal, smooth in space: from the face normal (cross of the screen derivatives) they were constant over each 10-20 m triangle of the mesh and jumped at its edges, and the rock photo's offset of the snow line (brk) with them: a saw along every crest */
  nF = vec3(fs.x.negate(), 1, fs.y.negate()).normalize(),
  nw = nF.abs().pow(4),
  nws = nw.div(nw.x.add(nw.y).add(nw.z)),
  nfa = smoothstep(900, 150, dist),
  nmp = (uv) => texture(rockT.n, uv).xy.mul(2).sub(1),
  /* relief from the rock photo's normal map at 4, 45 and 230 m: each size fades out where its detail drops under a pixel, the big one carries the far faces */
  nAt = sc => { const x = nmp(P.zy.div(sc)), y = nmp(P.xz.div(sc)), z = nmp(P.xy.div(sc)); return vec3(y.x.mul(nws.y).add(z.x.mul(nws.z)), x.y.mul(nws.x).add(z.y.mul(nws.z)), x.x.mul(nws.x).add(y.y.mul(nws.y))); },
  /* the same photo read a second time, turned 37 degrees and offset, at 52 m: the mid scale (blocks of 10-50 m) that is missing at 150-600 m: tone +-20 % and relief */
  Pr = vec3(P.x.mul(0.8).sub(P.z.mul(0.6)).add(17.3), P.y, P.x.mul(0.6).add(P.z.mul(0.8)).add(41.1)),
  nAtR = sc => { const x = nmp(Pr.zy.div(sc)), y = nmp(Pr.xz.div(sc)), z = nmp(Pr.xy.div(sc)); return vec3(y.x.mul(nws.y).add(z.x.mul(nws.z)), x.y.mul(nws.x).add(z.y.mul(nws.z)), x.x.mul(nws.x).add(y.y.mul(nws.y))); },
  mph = texture(rockT.d, Pr.zy.div(52)).r.mul(nws.x).add(texture(rockT.d, Pr.xz.div(52)).r.mul(nws.y)).add(texture(rockT.d, Pr.xy.div(52)).r.mul(nws.z)),
  midTone = mix(mph.sub(0.2773).mul(2.2).add(1).clamp(0.8, 1.2), float(1), smoothstep(2500, 6000, dist)),
  lich = smoothstep(0.5, 0.75, nF.y).mul(smoothstep(0.35, 0.65, mx_noise_float(P.div(1.8).add(6.2)))).mul(fd(30, 700)).mul(0.5),
  dTex = nAt(3.1).mul(nfa).mul(mix(0.42, 0.95, smoothstep(60, 8, dist))),
  dBig = nAt(45).mul(fd(500, 3000)).mul(0.9).add(nAtR(52).mul(fd(700, 3500)).mul(0.8)).add(nAt(230).mul(smoothstep(80, 700, dist).mul(1.3).add(0.3))),
  /* the snow's own surface: a scanned wind-worn snow field (Poly Haven snow_field_aerial, 80 x 80 m) at its true size, and a second copy turned and at 19 m for the metres near the camera
     (squeezed into 2.5 m tiles it was the chain-mail pattern of old) */
  sN1 = texture(rockT.sn, P.xz.div(80)).xy.mul(2).sub(1),
  sN2 = texture(rockT.sn, vec2(P.x.mul(0.8).sub(P.z.mul(0.6)), P.x.mul(0.6).add(P.z.mul(0.8))).div(19)).xy.mul(2).sub(1),
  dSnow = vec3(sN1.x, 0, sN1.y).mul(2).add(vec3(sN2.x.mul(0.8).add(sN2.y.mul(0.6)), 0, sN2.y.mul(0.8).sub(sN2.x.mul(0.6))).mul(fd(30, 220)).mul(1.7)).mul(fd(250, 1500)),
  gT = gW.sub(normalWorld.mul(dot(gW, normalWorld))),
  rl = rl1.mul(0.85).add(rl2.mul(0.15)).sub(0.5).mul(fd(120, 2800)),
  /* broken rock at 26, 8 and 3.5 m, only partly ridged (all-ridged noise reads as marble veins), in fixed world axes (the fall-line coordinate uu swirls like wood grain wherever the slope turns) */
  rn = (h, v, o) => mx_noise_float(vec3(P.x.div(h), P.y.div(v), P.z.div(h)).add(o)).abs(),
  crag = rn(26, 44, 31).mul(0.45).add(r1.sub(0.5).mul(0.5)).add(mx_noise_float(vec3(P.x.div(8), P.y.div(12), P.z.div(8)).add(12.7)).mul(0.75).mul(fd(500, 5000))).add(rn(3.5, 5, 3.3).mul(0.9).mul(fd(200, 1500))).sub(0.2).mul(fd(300, 7000)),
  gf = mix(gr, fs.xy, 0.7), /* the rock line follows the real 5 m slope, held together by the 120 m one */
  /* a crest is a zero of the slope (the gradient of its two flanks cancels in the 5 m central difference and in the bilinear read), which cut a snow stripe along it that followed the texel grid: where the ground stands above its 20 m mean on a prominent ridge, the flank's slope is
     taken from that height instead (about a fifth of it over the blur's half width of 10 m), smooth across the texels */
  crest = fs.z.max(0).mul(0.15).mul(smoothstep(0.5, 3, fs.w)),
  sl = dot(gf, gf).max(crest.mul(crest)).add(1).pow(-0.5).oneMinus(),
  /* snow plasters faces to ~50 deg; steeper, rock on the ribs (r1 high), snow kept on ledges (sb) and in couloirs (nc), ragged at the small scale (r3) */
  tq = sc => texture(rockT.d, P.zy.div(sc)).rgb.mul(nws.x).add(texture(rockT.d, P.xz.div(sc)).rgb.mul(nws.y)).add(texture(rockT.d, P.xy.div(sc)).rgb.mul(nws.z)),
  /* the rock photo breaks the line up (rubble, dusted cracks, ledges) at 11, 45 and 230 m (the last carries the far slopes, where the finer two have averaged out); 1 sd moves the line by .045 near, .12 far. What distance fades out turns into a wider, softer line instead of a clean cut */
  brk = tq(11).r.sub(0.2773).mul(fd(500, 3000)).mul(0.6).add(tq(45).r.sub(0.2773)).mul(0.579).add(tq(230).r.sub(0.2773).mul(mix(0.35, 1.5, smoothstep(80, 700, dist)))),
  bw = mix(0.012, 0.05, smoothstep(300, 5000, dist)),
  /* the line follows form (slope, 120 m curvature, ribs), then vertical chutes and spurs in fixed world axes, stretched up the face: round noise here drew oval rock islands */
  chute = mx_noise_float(vec3(P.x.div(26), P.y.div(170), P.z.div(26)).add(17.3)).mul(0.07).mul(fd(400, 6000)).add(mx_noise_float(vec3(P.x.div(8), P.y.div(46), P.z.div(8)).add(4.4)).mul(0.075).mul(fd(250, 3500))).add(mx_noise_float(vec3(P.x.div(2.6), P.y.div(11), P.z.div(2.6)).add(9.6)).mul(0.055).mul(fd(80, 1100))),
  /* large-scale form decides wall, snowfield or mixed: the 120-400 m slope, aspect to the wind and altitude bias the line; the rib, chute and crag terms only act on the mixed (gullied) faces */
  sL = dot(gr, gr).add(1).pow(-0.5).oneMinus(),
  bigN = mx_noise_float(vec3(P.x.div(420), P.y.div(320), P.z.div(420)).add(37.7)),
  fm = sL.add(bigN.mul(0.05)).add(dot(dd, vec2(0.8, 0.6)).mul(0.025)).add(smoothstep(topU.sub(900), topU.sub(150), P.y).mul(0.05)),
  wallF = smoothstep(0.3, 0.4, fm),
  snowF = smoothstep(0.24, 0.14, fm),
  mixK = mix(0.3, 1, smoothstep(0.28, 0.2, fm).mul(smoothstep(0.1, 0.18, fm)).max(smoothstep(0.4, 0.3, fm).mul(smoothstep(0.2, 0.28, fm)))),
  t = sl.mul(1.08).sub(0.008).add(wallF.mul(0.06)).sub(snowF.mul(0.07)).add(crag.mul(0.05).add(chute).add(rib.mul(0.19)).mul(mixK)).sub(smoothstep(0.1, 0.4, nc).mul(0.025)).add(cvx.clamp(-1, 1).mul(0.1)).sub(rl.mul(0.1)).add(smoothstep(topU.sub(260), topU.sub(40), P.y).mul(r1.mul(0.25).add(0.1))),
 /* only the slope decides, not the layer tint in vc: that sits on the vertices, so its rock ended in saw teeth and left dark grey under the snow */
 rockD = smoothstep(bw.negate().add(0.338), bw.add(0.338), t.add(brk).add(r3.mul(0.02)).add(mx_noise_float(P.div(5.5).add(13.1)).mul(0.045).add(mx_noise_float(P.div(1.7).add(2.7)).mul(0.04)).mul(fd(250, 2800))).add(mx_noise_float(P.div(0.8)).mul(0.012).mul(fd(15, 90)))).mul(rp.oneMinus()),
  stB = mx_noise_float(vec3(P.x.div(300), P.y.div(90), P.z.div(300)).add(61)).mul(30).add(P.y).mul(2 * Math.PI / 41).sin(),
  stR = mx_noise_float(vec3(uu.div(9), P.y.div(140), 7.3)).add(mx_noise_float(vec3(uu.div(3.1), P.y.div(60), 2.1)).mul(0.5)),
  strat = stR.mul(0.9).mul(fd(60, 2600)).mul(smoothstep(0.35, 0.6, sl)).mul(0.22).add(1),
  tpo = sc => P.mul(0.7071).div(sc),
  tc3 = tq(3).mul(0.3).add(tq(11).mul(0.35)).add(tq(60).mul(0.35)),
  tch = mix(vec3(1), tc3.div(tc3.r.max(0.15)).clamp(0.7, 1.3), mix(0.1, 0.4, smoothstep(60, 8, dist))),
  tp = sc => tq(sc).r,
  td = tp(3).mul(0.3).add(tp(11).mul(0.35)).add(tp(60).mul(0.35)).mul(fd(300, 3500)).add(float(0.5).mul(smoothstep(300, 3500, dist))),
  wx2 = mx_noise_float(P.div(130).add(3.7)),
  wm = mix(vec3(1.01, 1.0, 0.99), vec3(0.99, 1.0, 1.0), wx2.mul(0.5).add(0.5)).mul(mx_noise_float(P.div(45).add(9.1)).mul(0.18).add(1.05)),
  jh = id => id.dot(vec3(12.9898, 78.233, 37.719)).sin().mul(43758.5453).fract(),
  /* broken rock: three skewed joint sets cut the face into blocks (planes, not noise: no veins or grain); each block gets its own tone and tilt, its joints are dark cracks,
     the layering plane (n3, tilted) leaves a snow lip on the upper edge of flat-ish blocks. Fine set 5 m (near), coarse set 24 m (to 1.5 km) */
  /* the sets slant 10 to 35 degrees by region (700 m domains: tilt, and a turn of the strikes), not the same everywhere */
  jdm = vec2(P.x.div(700).floor(), P.z.div(700).floor()), jtl = jh(vec3(jdm, 2.2)).mul(0.43).add(0.17), jpsi = jh(vec3(jdm, 5.5)).sub(0.5).mul(1.6),
  jrot = v => vec3(v.x.mul(jpsi.cos()).sub(v.z.mul(jpsi.sin())), v.y, v.x.mul(jpsi.sin()).add(v.z.mul(jpsi.cos()))).normalize(),
  jn1 = jrot(vec3(jtl.cos().mul(0.82), jtl.sin(), jtl.cos().mul(0.54))), jn2 = jrot(vec3(jtl.cos().mul(-0.45), jtl.sin().mul(-0.8), jtl.cos().mul(0.86))), jn3 = jrot(vec3(0.12, 0.96, -0.25)),
  jw = mx_noise_vec3(P.div(8).add(2.9)).mul(0.5), jwB = mx_noise_vec3(P.div(40).add(6.1)).mul(3), jm = smoothstep(-0.15, 0.3, mx_noise_float(P.div(2.6).add(8.8))),
  jset = (s, o, w) => { const Q = P.add(w); return vec3(Q.dot(jn1).div(s).add(o), Q.dot(jn2).div(s).add(o.mul(1.7)), Q.dot(jn3).div(s.mul(0.7)).add(o.mul(2.3))); },
  jA = jset(float(5), float(3.3), jw), jB = jset(float(24), float(9.1), jwB),
  jfA = jA.fract(), jfB = jB.fract(),
  /* a joint sits on a grid line only where that line is kept: kept at random (more where a cluster noise is low, a few at 5 m with blank stretches of 20-60 m between,
     a heavy-tailed spacing), and the sets are absent over about half of the face (jzA, jzB) */
  jth = (o, sc) => mix(0.15, 0.8, smoothstep(-0.25, 0.3, mx_noise_float(P.div(sc).add(o)))),
  jk = (n, th, o) => vec3(step(th, jh(vec3(n.x, o, 1.3))), step(th, jh(vec3(n.y, o, 2.4))), step(th, jh(vec3(n.z, o, 3.5)))),
  /* the block a point lies in: the cell index of the nearest kept joint below it (3 cells at most), so the tone and tilt steps lie between real joints and not on the skipped lines */
  jbid = (j, th, o) => { const b = j.floor(), k0 = jk(b, th, o), k1 = jk(b.sub(1), th, o), k2 = jk(b.sub(2), th, o); return mix(mix(mix(b.sub(3), b.sub(2), k2), b.sub(1), k1), b, k0); },
  thA = jth(4.1, 45), thB = jth(8.3, 160), jiA = jbid(jA, thA, 4.1), jiB = jbid(jB, thB, 8.3),
  jdist = (j, kp) => { const d = j.sub(j.add(0.5).floor()).abs(), e = d.add(kp.oneMinus().mul(9)); return e.x.min(e.y).min(e.z); },
  jeA = jdist(jA, jk(jA.add(0.5).floor(), thA, 4.1)).mul(5),
  jeB = jdist(jB, jk(jB.add(0.5).floor(), thB, 8.3)).mul(24),
  /* a finer, weaker set (3 m, short pieces) that shows inside 300 m */
  jC = jset(float(3.2), float(1.7), jw.mul(0.6)), thC = mix(0.5, 0.95, smoothstep(-0.25, 0.3, mx_noise_float(P.div(9).add(2.9)))),
  jeC = jdist(jC, jk(jC.add(0.5).floor(), thC, 2.9)).mul(3.2),
  crackC = smoothstep(0.1, 0.015, jeC).mul(fd(40, 320)).mul(smoothstep(0.05, 0.35, mx_noise_float(P.div(1.4).add(5.2)))).mul(0.6),
  jzA = smoothstep(-0.5, -0.3, mx_noise_float(P.div(34).add(8.8))), jzB = smoothstep(-0.5, -0.3, mx_noise_float(P.div(95).add(2.3))),
  hA = jh(jiA), hB = jh(jiB.add(41)),
  fA = fd(60, 420), fB = fd(400, 3600),
  crackA = smoothstep(0.16, 0.02, jeA).mul(fA).mul(jm).mul(jzA), crackB = smoothstep(1.0, 0.15, jeB).mul(fB).mul(jzB).mul(smoothstep(0.0, 0.4, mx_noise_float(P.div(15).add(3.4)))),
  bTilt = vec3(hA.sub(0.5).mul(fA).add(hB.sub(0.5).mul(fB).mul(0.5)), 0, jh(jiA.add(7)).sub(0.5).mul(fA).add(jh(jiB.add(5)).sub(0.5).mul(fB).mul(0.5))).mul(0.15),
  ledge = smoothstep(0.84, 0.97, jfA.z).mul(smoothstep(0.55, 0.8, jh(jiA.add(3)))).mul(smoothstep(0.5, 0.3, sl)).mul(fd(30, 220)).mul(jm).mul(0.35),
  /* the photo at five sizes, the ones a pixel can still show at this distance; 83 / 210 m carry the far faces; 0.277 is the photo's mean (linear) */
  /* by the camera one size leads (its grain and cracks stay sharp, in step with its normal map); three averaged sizes read as a blurred cloud */
  ph3 = tp(3.1), ph9 = tp(9), phN = mix(ph3.mul(0.3).add(ph9.mul(0.4)).add(tp(31).mul(0.3)), ph3.mul(0.78).add(ph9.mul(0.22)), smoothstep(60, 8, dist)), phF = tp(31).mul(0.5).add(tp(83).mul(0.3)).add(tp(210).mul(0.2)),
  ph = mix(phN, phF, smoothstep(150, 900, dist)),
  phc = ph.sub(0.277).mul(mix(8.5, 4.5, smoothstep(150, 900, dist))).add(1).clamp(0.3, 2.2),
  /* beds: tilt per block, faults, uneven thickness (3-60 m), pinch-outs, two scales (11 m near, 45 m far), crossed by joints; wet streaks are a few irregular patches */
  /* one dip for the whole range: a dip that varies from place to place, times a coordinate kilometres from the origin, bends the beds into swirls */
  flt = smoothstep(0.5, 0.53, mx_noise_float(vec3(P.x.div(430), 1.7, P.z.div(430)))).mul(6),
  yb = P.y.add(P.x.mul(0.16)).sub(P.z.mul(0.11)).add(mx_noise_float(P.div(120).add(4.7)).mul(4)).add(flt.mul(0.5)),
  wd = mx_noise_float(P.div(260).add(1.9)).mul(1.5),
  bedc = yb.add(mx_noise_float(P.div(5).add(1.3)).mul(1.2)).div(13), bedL = yb.div(46),
  uS = bedc.add(bedc.mul(0.9).add(wd).sin().mul(0.22)), uL = bedL.add(bedL.mul(1.3).add(wd).sin().mul(0.3)),
  bf = uS.fract(), bfL = uL.fract(), bh = jh(vec3(uS.floor(), 3.1, 7.7)), bh2 = jh(vec3(uS.floor(), 9.3, 1.9)), bhL = jh(vec3(uL.floor(), 4.4, 2.2)),
  bm2 = smoothstep(-0.25, 0.25, mx_noise_float(P.div(17).add(2.2))), bmL = smoothstep(-0.05, 0.4, mx_noise_float(P.div(55).add(5.5))), fE = fd(120, 1500), fL = fd(250, 6000),
  bCol = mix(mix(vec3(0.99, 1.0, 1.01), vec3(1.03, 1.0, 0.975), smoothstep(0.4, 0.7, bh)), vec3(1.1, 0.98, 0.88), smoothstep(0.93, 0.99, bh).mul(0.25)).mul(bh2.mul(0.5).add(0.78)),
  bColL = mix(mix(vec3(0.94, 0.98, 1.05), vec3(1.04, 1.0, 0.97), smoothstep(0.4, 0.7, bhL)), vec3(1.12, 0.98, 0.86), smoothstep(0.93, 0.99, bhL).mul(0.3)).mul(bhL.mul(0.6).add(0.72)),
  /* a bed shows by its own chance (none, weak or strong): the layers came at even steps, as masonry */ bShade = smoothstep(0.3, 0.0, bf).mul(0.42).sub(smoothstep(0.88, 1, bf).mul(0.2)).mul(smoothstep(0.45, 0.95, bh2)).mul(bm2).mul(fE).mul(smoothstep(0.2, 0.5, sl)),
  bShadeL = smoothstep(0.3, 0.0, bfL).mul(0.4).sub(smoothstep(0.9, 1, bfL).mul(0.25)).mul(smoothstep(0.3, 0.85, bhL)).mul(bmL).mul(fL).mul(smoothstep(0.2, 0.5, sl)),
  /* joints: straight, short, broken segments in 3 fixed directions per 400 m block (no warped isolines); grid A 7x9 m near, B 26x31 m far */
  kb = jh(vec3(P.x.div(400).floor(), P.z.div(400).floor(), 6.6)), ang = kb.mul(3.1416),
  d1 = vec2(ang.cos(), ang.sin()), d2 = vec2(ang.add(1.05).cos(), ang.add(1.05).sin()), d3 = vec2(ang.add(2.1).cos(), ang.add(2.1).sin()),
  ja = P.xz.dot(d1), jb = P.xz.dot(d2), jc = P.xz.dot(d3), jr = P.xz.dot(vec2(d1.y.negate(), d1.x)),
  jA1 = ja.div(7), jB1 = jb.div(9), jC1 = jc.div(26),
  seg1 = step(0.4, jh(vec3(jA1.floor(), jr.div(11).floor(), 1.3))), seg2 = step(0.4, jh(vec3(jB1.floor(), jr.div(13).floor(), 2.4))), seg3 = step(0.35, jh(vec3(jC1.floor(), jr.div(40).floor(), 3.5))),
  ln = (x, o) => { const m = x.add(0.5).floor(); return x.sub(m).abs().mul(2).oneMinus().mul(step(mix(0.12, 0.8, smoothstep(-0.25, 0.3, mx_noise_float(P.div(23).add(o)))), jh(vec3(m, o, 5.1)))); },
  jcr = smoothstep(0.93, 1, ln(jC1, 1.7)).mul(jzB).mul(seg3).mul(fL).mul(smoothstep(0.3, 0.55, sl)).mul(0.9).max(smoothstep(0.9, 1, ln(jA1, 3.1)).mul(jzA).mul(seg1).mul(fE).mul(smoothstep(0.3, 0.55, sl)).mul(0.7)).max(smoothstep(0.9, 1, ln(jB1, 5.9)).mul(jzA).mul(seg2).mul(fE).mul(smoothstep(0.3, 0.55, sl)).mul(0.6)),
  blk = jh(vec3(jA1.floor(), jB1.floor(), 8.1)), blkL = jh(vec3(jC1.floor(), jr.div(31).floor(), 9.9)),
  wet = smoothstep(0.5, 0.66, mx_noise_float(vec3(P.x.div(7), P.y.div(46), P.z.div(7)).add(3.3))).mul(smoothstep(0.1, 0.5, mx_noise_float(vec3(P.x.div(30), P.y.div(90), P.z.div(30)).add(9.9)))).mul(fd(25, 2500)).mul(smoothstep(0.25, 0.45, sl)),
  ledgeB = smoothstep(0.86, 0.97, bf).mul(smoothstep(0.55, 0.8, jh(vec3(uS.floor(), P.x.div(6).floor(), P.z.div(6).floor())))).mul(smoothstep(0.55, 0.3, sl)).mul(fd(60, 2200)).mul(bm2),
  /* the bed terms only run where rock shows (a branch): snow, the window and the far snowfields skip their ~12 noise samples */
  bedO = Fn(() => {
   const c = vec3(1).toVar(), l = float(0).toVar();
   If(rockD.greaterThan(0.004), () => {
    c.assign(mix(vec3(1), bCol, fE.mul(0.4)).mul(mix(vec3(1), bColL, fL.mul(bmL).mul(0.45))).mul(bShade.negate().add(1)).mul(bShadeL.negate().add(1)).mul(jcr.mul(-0.68).add(1)).mul(mix(1, blk.mul(0.12).add(0.94), fE)).mul(mix(1, blkL.mul(0.06).add(0.97), fL)).mul(wet.mul(-0.75).add(1)));
    l.assign(ledgeB.mul(0.6).max(smoothstep(0.88, 1, blk).mul(smoothstep(0.5, 0.3, sl)).mul(fE).mul(0.5)));
   });
   return vec4(c, l);
  })(),
  rockCol = mix(vec3(0.185, 0.178, 0.168).mul(mix(vec3(1.02, 1, 0.98), vec3(0.98, 1, 1.02), smoothstep(-0.5, 0.5, cvx))).mul(tch).mul(phc).mul(hA.mul(0.14).add(0.93).mul(fA).add(fA.oneMinus())).mul(hB.mul(0.2).add(0.9).mul(fB).add(fB.oneMinus())).mul(crackA.mul(-0.5).add(1)).mul(crackB.mul(-0.42).add(1)).mul(crackC.mul(-0.35).add(1)).mul(midTone).mul(mix(vec3(1), vec3(1.22, 1.2, 1.02), lich)).mul(mix(0.92, 1.1, smoothstep(-0.6, 0.7, cvx))).mul(bedO.rgb).mul(rockD.mul(rockD.oneMinus()).mul(1.2).add(1)), vec3(0.62, 0.65, 0.7), ledge.max(bedO.a).mul(smoothstep(0.31, 0.2, ph)) /* snow dust on the ledges, only in the photo's cracks and hollows: a whole band read as a smooth pale strip */.max(smoothstep(0.372, 0.358, t).mul(smoothstep(150, 500, dist)).mul(0.4)).mul(0.85)),
  rk = rockD,
  tint = mix(SNOWT.mul(r1.mul(1.4).clamp(0, 1).mul(0.08).add(0.92)), vec3(1), rockD),
  snowC = vc.max(0.88).div(vc.max(1e-3)); // snow is white whatever the layer tint under it
 const nb = bumpMap(hgt.add(rip.mul(0.05).mul(rk)) /* upright streaks: for rock, on a snow bank they read as a curtain */.add(hA.sub(0.5).mul(0.24).mul(fA).add(hB.sub(0.5).mul(0.32).mul(fB)).sub(crackA.mul(0.5)).sub(crackB.mul(0.9)).sub(crackC.mul(0.15)).mul(rk)).add(td.mul(0.22).mul(rk)), 3);
 const toV = v => cameraViewMatrix.mul(vec4(v, 0)).xyz; /* a difference of normals must keep its length: transformNormalToView normalises, so every tilt became a unit push and a tilt that faded to 0 became NaN (no direct light on any ground past the fades) */
 const fN = toV(vec3(fs.x.negate(), 1, fs.y.negate()).normalize().sub(normalWorld)).mul(smoothstep(250, 700, dist));
 const rn0 = NOREL ? nb : nb.add(fN).sub(toV(gT).mul(rk.mul(0.4))).sub(toV(bTilt).mul(rk)).sub(toV(dTex.mul(rk.mul(1.5).add(0.25)).add(dBig.mul(rk)))).normalize();
 const snowRel = toV(dSnow).mul(smoothstep(0.74, 0.9, normalWorld.y)) /* seen from above it stretches into stripes on steep banks */.mul(rk.oneMinus()).mul(rp.oneMinus());
 const fl = floorNodes(P, tr ?? cameraPosition), /* the forest floor (floor.js): hollows and dents tilt the normal, litter and shade go into the colour */
  floorRel = toV(fl.rel).mul(rp.oneMinus()).mul(rockD.oneMinus());
 const bare = cov.max(rockD).max(rp);
 const sunF = tr ? float(1) : shade(texture(shTex)), steepF = tr ? float(1) : slopeF();
  m.normalNode = win ? mix(materialNormal, rn0, smoothstep(0, 0.5, rockD)).add(snowRel).add(floorRel).normalize() : mix(rn0.add(snowRel).add(floorRel), transformNormalToView(rv.nrm), rw).normalize(); /* water lies flat */
 if (!win) m.roughnessNode = mix(float(0.85), float(0.05), rw);
 /* window: Live owns the emissive (snow glow, sparkle); it scales with the diffuse colour, so it is dark on rock by itself */
 if (!win && !tr) m.emissiveNode = sssN.mul(bare.oneMinus());
 if (!tr) m.clearcoatNode = win ? materialClearcoat.mul(bare.oneMinus()) : bare.oneMinus();
 if (!tr) m.sheenNode = vec3(m.sheenColor.r, m.sheenColor.g, m.sheenColor.b).mul(m.sheen).mul(bare.oneMinus());
 const gcol = materialColor.mul(tint).mul(mix(snowC, rockCol.div(vc.max(1e-3)), rockD)).mul(mix(vec3(1), crown.div(vc.max(1e-3)), cov)).mul(mix(1, mix(0.86, 1.06, smoothstep(-0.7, 0.7, cvx)), rockD.oneMinus())).mul(mix(vec3(1), mix(vec3(0.95, 0.975, 1.035), vec3(1), smoothstep(-0.8, 0.3, cvx)), rockD.oneMinus())).mul(sunF).mul(tr ? mix(1, TR_ROCK, rockD) : mix(mix(1, steepF, 0.55), steepF, rockD)).mul(mix(mix(0.74, 0.76, rockD), mix(1.04, 1.06, rockD), smoothstep(-1.1, 0.9, rib))).mul(tr ? 1 : macroBright); // rib: less sky seen from a gully floor than from a crest
 const col0 = win ? gcol : mix(mix(gcol, gcol.mul(vec3(0.8, 0.86, 0.92)), rv.ice), rv.col, rp), litCol = vec3(0.1, 0.085, 0.07).mul(mx_noise_float(P.div(0.3)).mul(0.25).add(0.9));
 m.colorNode = mix(col0.mul(fl.dk.oneMinus()), litCol, fl.lit.mul(0.75).mul(rockD.oneMinus()).mul(rp.oneMinus()));
 /* the window draws max(|x|, |z|) < 450: discard it here. A mask, not alphaTest: Live's G-buffer reads alphaTest > 0 as a thin foliage card
    (pipe.js diffuseColor.a), which the probe GI lights partly from below (wrong for ground) */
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
  g.setAttribute('uv', new THREE.Float32BufferAttribute(ring.flatMap(([x, z]) => [x / 8, z / 8, x / 8, z / 8]), 2));
  g.setIndex(I);
  g.computeVertexNormals();
  skirt.geometry.dispose();
  skirt.geometry = g;
 };
}

const refill = () => {
 if (!shTex) return;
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
 if (!w) {
  book.reset().forEach(m => (m.visible = false));
  windowShade(false);
  return;
 }
 wxu.value = macro.world.wx;
 wzu.value = macro.world.wz;
 refill();
 grTex ??= gradTex();
 fillGrad();
 fnTex ??= fineTex();
 fillFine();
 windowShade(true);
 ver = -1;
}

/* the window material samples the same shadow grid (its own sun shadow only reaches Â±60 m); off restores snowMat exactly */
function windowShade(onn) {
 if (onn === winOn) return;
 winOn = onn;
 if (onn) groundNodes(snowMat, true);
 else snowMat.colorNode = snowMat.normalNode = snowMat.clearcoatNode = snowMat.sheenNode = null;
 snowMat.needsUpdate = true;
}

/* lakes (grid.lakes and grid.lakeId per cell, water grid 0 inside lakes and on rivers) and rivers (flow >= 400): macro lake vertices are lifted to the lake level and tinted frozen, snow-dusted ice; river vertices a touch darker */
const ICE = LOOK.ice;
function lakeLevel(x, z) {
 const w = macro.world;
 const gx = x + w.wx;
 const gz = z + w.wz;
 if (macro.S.water(x, z) > 0.5) return null;
 /* a lake cell among the 4 around (x, z): river cells by the outlet stay at their own height */
 const id = macro.grid.lakeId;
 const u = Math.min(Math.max((gx + HALF) / CELL, 0), N - 1.001);
 const v = Math.min(Math.max((gz + HALF) / CELL, 0), N - 1.001);
 const c = (v | 0) * N + (u | 0);
 const l = Math.max(id[c], id[c + 1], id[c + N], id[c + N + 1]);
 return l >= 0 ? macro.grid.lakes[l].level - w.L0 : null;
}
let dtl = false, dres = 5;
const MiceBase = (x, z) => { const m = macro.S.M(x, z), d = Math.max(Math.abs(x), Math.abs(z)); if (d < 450) return Math.min(m, ctx.Ht(x, z) - 3); const lv = lakeLevel(x, z); return lv != null ? Math.max(m, lv) : m; };
const Mice = (x, z) => {
 let m = dres > COARSE ? macro.S.Mc(x, z) : macro.S.M(x, z); /* cells of 6.5 m and more read the low-passed grid (no top, side, top, side on a one-cell crest) */
 const d = Math.max(Math.abs(x), Math.abs(z));
 /* under the window the macro lies 3 m below the window ground, so depth hides it: no discard (a discarded macro fragment left a sky-coloured hole over window crests) */
 if (d < 450) return Math.min(m, ctx.Ht(x, z) - 3);
 const lv = lakeLevel(x, z);
 if (lv != null) return Math.max(m, lv);
 /* near chunks (<= 160 m): 5 m rock detail on steep faces, faded in over 450-520 m so it meets the window edge */
 return dtl ? macro.S.top(x, z, dres) : m;
};
Mice.base = MiceBase;
function iceTint() {
 const { pos, col } = out;
 for (let p = 0; p < NC * NC; p++) {
  const x = pos[p * 3];
  const z = pos[p * 3 + 2];
  if (Math.max(Math.abs(x), Math.abs(z)) < 450) continue;
  const k = lakeLevel(x, z) != null ? 1 : macro.S.flow(x, z) >= 400 ? 2 : 0;
  if (k === 1) for (let i = 0; i < 3; i++) col[p * 3 + i] = ICE[i];
  else if (k === 2) for (let i = 0; i < 3; i++) col[p * 3 + i] *= LOOK.river;
 }
}

/* far canopy per vertex (cover, conifer share, snag share; the shader turns it into a colour, mkMat): canopyAt on every other vertex (17^2 of the 33^2,
   ~0.6 ms), heights and slopes from the built vertices, bilinear in between; the skirt rows copy their edge vertex */
const CH = (NC + 1) >> 1, cbuf = new Float32Array(CH * CH * 3), pre = { alt: 0, slope: 0, aspect: 0 };
function canopyTint(cf, size) {
 const { pos, nor } = out;
 if (size < CAN_MIN) return cf.fill(0);
 const w = { ...macro.world, windDir: ((AS.wind?.dir ?? 0) * Math.PI) / 180 }, L0 = w.L0; /* windDir as forest.js worldOf: windthrow stripes line up with the mid-tier trees */
 for (let j = 0; j < CH; j++) for (let i = 0; i < CH; i++) {
  const p = 2 * j * NC + 2 * i, ny = nor[p * 3 + 1], gx = -nor[p * 3] / ny, gz = -nor[p * 3 + 2] / ny;
  pre.alt = pos[p * 3 + 1] + L0;
  pre.slope = Math.hypot(gx, gz);
  pre.aspect = (Math.atan2(-gx, gz) * 180 / Math.PI + 360) % 360;
  const c = canopyAt(w, macro.S, pos[p * 3], pos[p * 3 + 2], pre);
  cbuf.set([c.cover, c.con, c.snag], (j * CH + i) * 3);
 }
 for (let j = 0; j < NC; j++) for (let i = 0; i < NC; i++) {
  const a = Math.min(i >> 1, CH - 2), b = Math.min(j >> 1, CH - 2), fx = (i - 2 * a) / 2, fz = (j - 2 * b) / 2, p = j * NC + i;
  for (let k = 0; k < 3; k++) {
   const q = (b * CH + a) * 3 + k;
   cf[p * 3 + k] = (cbuf[q] * (1 - fx) + cbuf[q + 3] * fx) * (1 - fz) + (cbuf[q + CH * 3] * (1 - fx) + cbuf[q + CH * 3 + 3] * fx) * fz;
  }
 }
 const edge = [i => i, i => (NC - 1) * NC + i, i => i * NC, i => i * NC + NC - 1];
 for (let s = 0; s < 4; s++) for (let i = 0; i < NC; i++) for (let k = 0; k < 3; k++) cf[(NC * NC + s * NC + i) * 3 + k] = cf[edge[s](i) * 3 + k];
}

const out = { pos: null, nor: null, col: null, uv: null };
/* one chunk into the caller's arrays; can: forest cover on the small near chunks too (the tracer draws no macro trees) */
export function fillChunk(c, o, cf, can) {
 Object.assign(out, o);
 dtl = c.size <= 640;
 dres = c.size / 32;
 const r = buildChunk(Mice, MF.lyr, c.x0, c.z0, c.size, out);
 iceTint();
 canopyTint(cf, can ? CAN_MIN : c.size);
 return r;
}
function place(c) {
 const m = book.take(c);
 if (!m) return false;
 const g = m.geometry;
 const a = g.attributes;
 const [lo, hi] = fillChunk(c, { pos: a.position.array, nor: a.normal.array, col: a.color.array, uv: a.uv.array }, a.cf.array);
 for (const k of ['position', 'normal', 'color', 'uv', 'cf']) g.attributes[k].needsUpdate = true;
 g.boundingSphere.center.set(c.x0 + c.size / 2, (lo + hi) / 2, c.z0 + c.size / 2);
 g.boundingSphere.radius = Math.hypot(c.size / 2 * 1.42, (hi - lo) / 2) + 1;
 m.position.y = 0;
 m.visible = true;
 return true;
}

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
export function updateChunks(cam) {
 if (!MF.M || !macro.S || !skirt) return false;
 let changed = false;
 if (ver !== macro.ver) {
  ver = macro.ver;
  book.reset().forEach(m => (m.visible = false));
  skirt.userData.build();
  lastSel = '';
  changed = true;
 }
 if (rocksFollow(cam)) changed = true;
 floorFollow(cam);
 const p = cam.position;
 const key = [p.x >> 4, p.y >> 4, p.z >> 4].join();
 if (key !== lastSel) {
  lastSel = key;
  const gy = macro.S.M(p.x, p.z);
  book.retarget(selectChunks(-macro.world.wx, -macro.world.wz, p.x, p.y, p.z, POOL - 20, gy)).forEach(m => (m.visible = false));
  book.live.forEach(m => (m.position.y = m.userData.old ? -3 : 0));
 }
 /* most of the ground missing (the scene just opened, or a jump): more time per frame, or trees stand in the air for seconds where their hill is still to come */
 const t0 = performance.now(), ms = book.want.length - book.live.size > 40 ? 14 : 4;
 for (const c of book.want) {
  if (book.live.has(c.k)) continue;
  changed = true;
  if (!place(c) || performance.now() - t0 > ms) break; /* at least one chunk, then until the time is used */
 }
 /* placeholders whose cover is done */
 const gone = book.sweep();
 gone.forEach(m => (m.visible = false));
 if (gone.length) changed = true;
 return changed;
}

/* the path tracer walks the scene: these raster meshes stay out of its BVH; for a real render (cam = its camera, not the Live GI build) tracer.js stands in for them */
export const macroTrace = (tracing, cam, R) => {
 if (ctx) tracing && cam ? tracerOn(ctx.scene, cam, R) : tracerOff(ctx.scene);
 root.userData.hid = tracing;
 root.visible = !tracing && !!MF.M;
 if (skirt) skirt.visible = !tracing && !!MF.M;
 ringTrace(tracing);
 
 rockTrace(tracing);
};
export const macroOn = () => !!MF.M;
export { ROOT, NC };
