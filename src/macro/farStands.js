/* The far stands, three.js side: from LOD.stands.in m on the forest of the 10 km map stands on cards, one instanced quad mesh, each card the picture of a small group of trees. The picture is an atlas composed once from the trees' own baked impostors (forest.js),
   so its colour and snow are those of the single trees it takes over from. What stands where, what is drawn and the card's place in the world: farStandsCore.js (pure, checked by tools/graph/macro-farstands-check.mjs).
   Live only: hidden while the path tracer has the scene. localStorage noFarStands = 1 and a reload: no cards, the painted clumps instead (chunks.js STANDS) */
import * as THREE from 'three/webgpu';
import * as T from 'three/tsl';
import { SD, GROUPS, ELEV, FRAME, cardNodes, planStands, tileOrder, coverSlice } from './farStandsCore.js';
import { CM, CMJ } from './canopy.js';
import { FE, worldAt } from './farEdge.js';
import { treeSky, crownBounce } from './skybake.js';
import { shadowK } from './ring.js';
import LOD from './presets/lod.json' with { type: 'json' };

const { attribute, uv, vec2, vec3, vec4, float, mix, smoothstep, fract, texture, varying, cameraPosition, cameraViewMatrix, fwidth, log2, select } = T;
const ON = (() => { try { return localStorage.getItem('noFarStands') !== '1'; } catch { return true; } })();
const PPM = 5, /* atlas texels a metre: a card at its nearest (LOD.stands.in[0]) is drawn at about 2 to 4 pixels a metre */
 CW = FRAME.w * PPM,
 CH = FRAME.h * PPM,
 NV = GROUPS.length,
 NE = ELEV.length;

/* ---- the atlas: NV groups across, NE elevations down, the highest row = ELEV[0]. Colour (premultiplied, as the impostors' bakes) and normals in the card's own axes */
const target = (w, h, cs, mips) => {
 const t = new THREE.RenderTarget(w, h, { depthBuffer: false });
 Object.assign(t.texture, { colorSpace: cs, generateMipmaps: mips, minFilter: mips ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter, magFilter: THREE.LinearFilter, anisotropy: mips ? 4 : 1 });
 return t;
};
const CS = [THREE.SRGBColorSpace, THREE.NoColorSpace];
/* one tree of a group: a quad with the baked frame that looks at it from the wanted height. e: its bake { rt, U, kd } or null (nothing baked yet for its kind: a plain cone, forest.js FIG colour) */
function treeMat(e, w, col) {
 const m = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide, transparent: true, depthTest: false, depthWrite: false, fog: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor }),
  tint = attribute('tint', 'float');
 if (!e) {
  const x = uv().x.sub(0.5).abs(), v = uv().y, tier = fract(v.mul(11).add(x.mul(1.5))),
   hw = float(0.2).mul(v.oneMinus()).mul(tier.oneMinus().mul(0.45).add(0.6)),
   a = smoothstep(-0.012, 0.012, hw.sub(x));
  m.fragmentNode = w ? vec4(vec3(0.5, 0.5, 1).mul(a), a) : vec4(mix(vec3(...col), vec3(0.8, 0.84, 0.9), smoothstep(0.75, 0.95, tier).mul(0.25)).mul(tint).mul(a), a);
  return m;
 }
 const A = texture(e.rt[0].texture, uv()),
  /* the far lift of the impostors' thin needles and twigs (forest.js cov0), so that a group closes as its trees do */
  a = e.kd ? smoothstep(0.03, 0.3, A.a.mul(1.4)).mul(0.92) : A.a.mul(1.5).min(1),
  c = w ? (n => n.rgb.div(n.a.max(1e-3)))(texture(e.rt[1].texture, uv())) : A.rgb.div(A.a.max(1e-3)).mul(tint);
 m.fragmentNode = vec4(c.mul(a), a);
 return m;
}
/* a generator, one row of the atlas a step: 2 x NE steps of about 50 small quads. D: { frames, dirs, treeOf, R, fig } from forest.js */
function* compose(D, out) {
 const { R } = D, W = NV * CW, H = NE * CH, HG = D.HG, cam = new THREE.OrthographicCamera(0, W, H, 0, -1, 1);
 for (const w of [0, 1]) {
  const tmp = target(W, H, CS[w], false), mats = new Map(), scs = [];
  for (let e = 0; e < NE; e++) {
   const sc = new THREE.Scene(), el = ELEV[e] * Math.PI / 180, ce = Math.cos(el), se = Math.sin(el);
   scs.push(sc);
   /* the baked frames nearest to this elevation: a tree takes one of them by its yaw */
   const near = D.dirs.map(([i, j, y]) => [i, j, Math.abs(Math.asin(y) - el)]).sort((a, b) => a[2] - b[2]).filter((f, _, l) => f[2] < l[0][2] + 0.06);
   GROUPS.forEach((g, v) => g.forEach((t, n) => {
    const I = D.treeOf(t.s), U = I?.U, key = I ? I.rt[0] : D.kindOf(t.s);
    if (!mats.has(key)) mats.set(key, treeMat(I, w, D.fig[D.kindOf(t.s)]));
    const s = I ? t.h / U.hc.value : t.h, hw = I ? U.Rw.value * s : t.h / 2, hh = I ? U.R.value * s : (t.h * ce) / 2, yc = I ? U.yc.value * s : t.h / 2,
     x = (v * FRAME.w + FRAME.w / 2 + t.x) * PPM, y = ((NE - 1 - e) * FRAME.h + FRAME.y + t.dy * ce - t.z * se + yc * ce) * PPM,
     [i, j] = near[Math.floor((t.yaw / (Math.PI * 2)) * near.length) % near.length], u0 = I ? i / HG : 0, u1 = I ? (i + 1) / HG : 1, v0 = I ? (j + 1) / HG : 0, v1 = I ? j / HG : 1,
     /* the trees at the back stand in the shade of those before them, and the foot of every tree in a stand is darker than its top */
     d = 0.8 + 0.2 * (t.z / SD.deep + 1) / 2, geo = new THREE.BufferGeometry(), X = hw * PPM, Y = hh * PPM;
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([x - X, y - Y, 0, x + X, y - Y, 0, x + X, y + Y, 0, x - X, y + Y, 0]), 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array([u0, v0, u1, v0, u1, v1, u0, v1]), 2));
    geo.setAttribute('tint', new THREE.BufferAttribute(new Float32Array([d * 0.8, d * 0.8, d * 1.1, d * 1.1]), 1));
    geo.setIndex([0, 1, 2, 0, 2, 3]);
    const q = new THREE.Mesh(geo, mats.get(key));
    q.renderOrder = v * 100 + n;
    q.frustumCulled = false;
    sc.add(q);
   }));
   const prt = R.getRenderTarget(), pc = R.getClearColor(new THREE.Color()), pa = R.getClearAlpha(), pt = R.toneMapping, ac = R.autoClear;
   R.setClearColor(0, 0);
   R.toneMapping = THREE.NoToneMapping;
   R.autoClear = false;
   R.setRenderTarget(tmp);
   if (!e) R.clear();
   R.render(sc, cam);
   R.setRenderTarget(prt);
   R.setClearColor(pc, pa);
   R.toneMapping = pt;
   R.autoClear = ac;
   if (e < NE - 1) yield;
  }
  R.initRenderTarget(out[w]);
  R.copyTextureToTexture(tmp.texture, out[w].texture); /* level 0: the copy rebuilds the mips, as forest.js bakeHemi */
  tmp.dispose();
  setTimeout(() => (scs.forEach(sc => sc.traverse(o => o.isMesh && o.geometry.dispose())), mats.forEach(m => m.dispose())), 2000);
  yield;
 }
}

/* ---- the material. D: { placed, ign } of forest.js */
export function standsMat(D, tC, tN) {
 const inst = attribute('inst', 'vec4'), N = cardNodes(T, inst, cameraPosition, uv()),
  /* worked out per corner: the pixel gets the place in the atlas, the view, and two numbers of the card */
  a = varying(vec4(N.u, N.t, N.f, N.show)),
  b = varying(vec4(N.vw, N.side)),
  /* the sun shadow of the mountains, as the ground under the card has it (chunks.js shade), at the foot: a texel load, no sampler */
  c = varying(vec3(N.tone, N.v, mix(shadowK, float(1), worldAt(inst.xz).r))),
  q = a.xy,
  vw = b.xyz.normalize(),
  hd = vec2(vw.x, vw.z).length().max(1e-3),
  rw = vec3(vw.z.div(hd), 0, vw.x.negate().div(hd)),
  uw = vw.cross(rw),
  r = D.ign(),
  /* one of the two elevations round the view's own, picked per pixel in their shares: one read instead of two */
  row = a.z.add(fract(r.mul(61.7))).floor().clamp(0, NE - 1),
  p = vec2(c.y.add(0.5).floor().add(q.x.clamp(0.002, 0.998)).div(NV), row.add(q.y.oneMinus()).div(NE)),
  lv = log2(fwidth(q.x).mul(CW).max(fwidth(q.y).mul(CH)).max(1)).min(4),
  A = tC.sample(p).level(lv),
  M = tN.sample(p).level(lv),
  n = M.xyz.div(M.a.max(1e-3)).mul(2).sub(1),
  nW = rw.mul(n.x.mul(b.w)).add(uw.mul(n.y)).add(vw.mul(n.z)),
  hv = q.y.mul(FRAME.h).sub(FRAME.y).div(26).clamp(0, 1), /* height in the crowns */
  mat = new THREE.MeshStandardNodeMaterial({ roughness: 0.9, metalness: 0, side: THREE.DoubleSide });
 mat.positionNode = D.placed(N.pos);
 mat.colorNode = A.rgb.div(A.a.max(1e-3)).mul(c.x.mul(2).sub(1).mul(SD.swing).add(1)).mul(0.9 * SD.lift).mul(c.z).mul(treeSky(inst, hv)); /* 0.9: forest.js GAIN of the far impostors */
 mat.emissiveNode = crownBounce(mat.colorNode, hv);
 mat.normalNode = cameraViewMatrix.mul(vec4(nW.add(vec3(vw.x, 0, vw.z).mul(0.35)), 0)).xyz.normalize();
 mat.opacityNode = select(A.a.mul(a.w).greaterThan(r), float(1), float(0));
 mat.alphaTest = 0.5;
 mat.name = 'macroFarStands';
 return mat;
}

/* ---- the mesh and its tiles */
const S = { D: null, mesh: null, rts: null, job: null, sig: '', gen: -1, tiles: [], queue: [], left: 0, key: '', n: 0, off: false };
function build() {
 const { D } = S, g = new THREE.InstancedBufferGeometry(), at = new THREE.InstancedBufferAttribute(new Float32Array(SD.cap * 4), 4);
 S.rts = [target(NV * CW, NE * CH, CS[0], true), target(NV * CW, NE * CH, CS[1], true)];
 for (const n of ['position', 'uv', 'normal']) g.setAttribute(n, D.quad.attributes[n]);
 g.setIndex(D.quad.index);
 g.setAttribute('inst', at);
 g.instanceCount = 0;
 S.mesh = new THREE.Mesh(g, standsMat(D, texture(S.rts[0].texture), texture(S.rts[1].texture)));
 S.mesh.frustumCulled = false; /* culling is per tile, on the CPU */
 S.mesh.userData.noTrace = true;
 S.mesh.name = 'macro-far-stands';
 S.mesh.visible = false;
 D.scene.add(S.mesh);
}
const show = () => S.mesh && (S.mesh.visible = !S.off && S.n > 0 && !!S.sig);
export const farStands = {
 on: ON,
 state: S, /* checks, console */
 /* D: what forest.js lends: { scene, R, quad, placed, ign, kindOf, treeOf(shape) -> { rt, U, kd } | null, sig() (changes with the bakes), HG, dirs, fig } */
 init(D) { S.D = D; },
 /* a new world, or none: every card goes, the tiles are planted again once the cover map is whole */
 reset() {
  Object.assign(S, { gen: -1, tiles: [], queue: [], left: 0, key: '', n: 0 });
  show();
 },
 /* the next tile for a worker, or null */
 next() {
  if (!ON || !S.queue.length) return null;
  const [ix, iz] = S.queue.shift(), map = FE.node.value.image;
  return { stand: 1, ix, iz, slice: coverSlice(map.data, ix, iz) };
 },
 put(t) {
  S.left--;
  if (t.n) S.tiles.push(t);
 },
 /* planes: the view's, null = no culling. composing waits while a tree is still being baked (wait). Returns true while there is work left */
 update(cp, planes, wx, wz, wait) {
  if (!ON || !S.D) return false;
  const map = FE.node.value.image;
  if (!CMJ.job && S.gen !== CMJ.gen && FE.on.value && map?.width === CM.N) {
   Object.assign(S, { gen: CMJ.gen, tiles: [], key: '', queue: tileOrder(cp.x, cp.z, wx, wz) });
   S.left = S.queue.length;
  }
  if (S.gen < 0) return false;
  if (!S.mesh) build();
  /* the atlas: again whenever a bake came or changed */
  if (S.job) {
   if (S.job.it.next().done) (S.sig = S.job.sig), (S.job = null);
  } else if (!wait && S.D.sig() !== S.sig) S.job = { sig: S.D.sig(), it: compose(S.D, S.rts) };
  const list = planStands(S.tiles, cp, planes), key = list.map(([t, n]) => t.iz * 64 + t.ix + ':' + n).sort().join();
  if (key !== S.key) {
   const g = S.mesh.geometry, A = g.attributes.inst;
   let o = 0;
   for (const [t, n] of list) {
    A.array.set(n < t.n ? t.data.subarray(0, n * 4) : t.data, o * 4);
    o += n;
   }
   A.clearUpdateRanges();
   if (o) A.addUpdateRange(0, o * 4);
   A.needsUpdate = true;
   g.instanceCount = S.n = o;
   S.key = key;
  }
  show();
  return S.left > 0 || !!S.job;
 },
 trace(on) {
  S.off = on;
  show();
 }
};
