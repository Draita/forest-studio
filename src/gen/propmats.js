// ---------- prop materials: scanned Poly Haven sets (CC0) and the procedural ones (end grain, carrot, carved runes), the PM registry and propMesh ----------
import { cvs } from '../lib/dom.js';
import * as THREE from 'three/webgpu';
import { createNoise2D } from 'simplex-noise';
import { mul, sstep } from '../lib/util.js';
import { normTex, hNorm, AS } from '../lib/tex.js';
import { scanBark } from './trees.js';
import { dirty, barkTex, snowMat } from '../main.js';

// scanned Poly Haven (CC0) material set n (diff / nor_gl / arm, 1k): arm R = ao, G = roughness; vertex colour only tints it. rock_08 on the rocks' per-face projected uv (2.2 tiles per rock unit);
// rough_wood (0.5 m tile, grain along v) on the hut's logs and the feeder post, wood_planks_grey (1.5 m, 5 planks, grain along v) on boards and roofs
const SMT = {};
const scanMat = (n, ns = 1) =>
 (SMT[n] ??= (() => {
  const L = (ch, srgb) => {
   const t = new THREE.TextureLoader().load(`${AS}textures/${n}_${ch}_1k.jpg`);
   t.wrapS = t.wrapT = THREE.RepeatWrapping;
   t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
   t.anisotropy = 8;
   return t;
  };
  const a = L('arm');
  return { map: L('diff', 1), normalMap: L('nor_gl'), normalScale: new THREE.Vector2(ns, ns), aoMap: a, roughnessMap: a, roughness: 1 };
 })());
export const rockMat = () => scanMat('rock_08', 2.2);
// end grain (rings, radial checks, bark rim), wood grain normals (u along the grain, 1 tile/m), packed-snow lumps; built on first use
let PT;
const propTex = () =>
 (PT ??= (() => {
  const N = 256,
   c = cvs(N),
   x = c.getContext('2d'),
   id = x.createImageData(N, N),
   n2 = createNoise2D(mul(31));
  for (let j = 0; j < N; j++)
   for (let i = 0; i < N; i++) {
    const u = (i / N) * 2 - 1,
     v = (j / N) * 2 - 1,
     d = Math.hypot(u, v),
     a = Math.atan2(v, u),
     w = d + n2(u * 3, v * 3) * 0.025 + n2(Math.cos(a) * 2, Math.sin(a) * 2) * 0.015;
    const late = sstep(0.55, 1, Math.sin(w ** 0.85 * 26 * 6.283) * 0.5 + 0.5),
     ck = sstep(0.035, 0, Math.abs(n2(Math.cos(a) * 2.5, Math.sin(a) * 2.5))) * sstep(0.25, 0.8, d),
     bk = sstep(0.9, 0.95, d);
    const t = (1 - 0.22 * late) * (1 - 0.18 * sstep(0.4, 0, d)) * (1 - 0.6 * ck) * (0.92 + 0.08 * n2(u * 40, v * 40));
    id.data.set([...[176, 152, 118].map((q, k) => (q * t + ([146, 142, 134][k] - q * t) * 0.35) * (1 - bk) + [62, 50, 40][k] * bk), 255], (j * N + i) * 4);
   }
  x.putImageData(id, 0, 0);
  const ring = new THREE.CanvasTexture(c);
  ring.colorSpace = THREE.SRGBColorSpace;
  return {
   ring,
   wood: normTex(256, (n, u, v) => n(2, 40) * 0.45 + n(3, 90) * 0.25 + n(1, 12) * 0.3, 3),
   snow: normTex(128, (n, u, v) => n(4, 4) * 0.6 + n(10, 10) * 0.4, 1.2)
  };
 })());
// scanned Poly Haven sets (CC0) on the props: diff / nor_gl / arm (ao, rough, metal) at 1k; rep = tiles per metre of the props' metric uv; grey: the diffuse as a grey detail map (mean ~.78) so vertex colours set the hue (the knit)
const PHT = {},
 phSet = (id, rep = 1, grey) =>
  (PHT[id] ??= (() => {
   const L = (ch, srgb) => {
     const t = new THREE.TextureLoader().load(`${AS}textures/${id}_${ch}_1k.jpg`);
     t.wrapS = t.wrapT = THREE.RepeatWrapping;
     t.repeat.set(rep, rep);
     t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
     t.anisotropy = 8;
     return t;
    },
    a = L('arm');
   let map = L('diff', 1);
   if (grey) {
    map = new THREE.CanvasTexture(cvs(1));
    Object.assign(map, { wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, colorSpace: THREE.SRGBColorSpace, anisotropy: 8 });
    map.repeat.set(rep, rep);
    new THREE.ImageLoader().load(`${AS}textures/${id}_diff_1k.jpg`, im => {
     const c = cvs(im.width, im.height),
      x = c.getContext('2d');
     x.drawImage(im, 0, 0);
     const D = x.getImageData(0, 0, c.width, c.height),
      d = D.data,
      l = i => d[i] * 0.3 + d[i + 1] * 0.59 + d[i + 2] * 0.11;
     let m = 0;
     for (let i = 0; i < d.length; i += 4) m += l(i);
     m /= d.length / 4;
     for (let i = 0; i < d.length; i += 4) d.fill(Math.min(255, (l(i) / m) * 200), i, i + 3);
     x.putImageData(D, 0, 0);
     map.image = c;
     map.needsUpdate = true;
     dirty('scene');
    });
   }
   return { map, normalMap: L('nor_gl'), aoMap: a, roughnessMap: a, metalnessMap: a, roughness: 1, metalness: 1 };
  })());
// snowman's carrot (no carrot scan on Poly Haven): orange root, pale streaks along it, ~26 uneven growth rings as shallow grooves fading round the circumference (u around, v along)
let CRT;
const carrotTex = () =>
 (CRT ??= (() => {
  const N = 256,
   c = cvs(N),
   x = c.getContext('2d'),
   id = x.createImageData(N, N),
   h = new Float32Array(N * N),
   n2 = createNoise2D(mul(77)),
   rr = mul(78);
  const rings = [...Array(26)].map((_, k) => [(k + 0.5 + (rr() - 0.5) * 0.7) / 26, 0.4 + rr() * 0.6, rr() * 9]);
  for (let j = 0; j < N; j++)
   for (let i = 0; i < N; i++) {
    const a = (i / N) * 6.2832,
     v = j / N,
     ca = Math.cos(a),
     sa = Math.sin(a),
     st = n2(ca * 2 + v * 3, sa * 2) * 0.5 + n2(ca * 7 + v * 40, sa * 7) * 0.3;
    let g = 0;
    for (const [p, dp, o] of rings) {
     const q = Math.abs(v - p) * N;
     if (q < 4) g = Math.max(g, dp * sstep(4, 0, q) * sstep(-0.3, 0.3, n2(ca * 1.5 + o, sa * 1.5)));
    }
    h[j * N + i] = st * 0.25 - g;
    const t = (1 + st * 0.12) * (1 - 0.4 * g);
    id.data.set([235 * t, 115 * t * (1 - 0.15 * g), 30 * t, 255], (j * N + i) * 4);
   }
  x.putImageData(id, 0, 0);
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  return { map, normalMap: hNorm(N, h, 5), roughness: 0.55 };
 })());
// carved runes on the signpost boards: one row per board face ({ t: text, a: face aspect, s: seed }), Younger Futhark staves as polylines in glyph units (stave x = 0, height 1, y down);
// colour = dark weathered groove, alpha = the cut (decal, alphaTest), normal map from the blurred cut (V-shaped grooves)
const RUNE = {
 f: [
  [0, 0, 0, 1],
  [0, 0.35, 0.35, 0.1],
  [0, 0.6, 0.35, 0.35]
 ],
 u: [[0, 1, 0, 0, 0.35, 0.4, 0.35, 1]],
 þ: [
  [0, 0, 0, 1],
  [0, 0.3, 0.3, 0.5, 0, 0.7]
 ],
 o: [
  [0, 0, 0, 1],
  [0, 0.2, -0.3, 0.45],
  [0, 0.45, -0.3, 0.7]
 ],
 r: [[0, 1, 0, 0, 0.33, 0.22, 0, 0.45, 0.33, 1]],
 k: [
  [0, 0, 0, 1],
  [0, 0.4, 0.33, 0.1]
 ],
 h: [
  [0, 0, 0, 1],
  [-0.3, 0.25, 0.3, 0.65],
  [0.3, 0.25, -0.3, 0.65]
 ],
 n: [
  [0, 0, 0, 1],
  [-0.25, 0.35, 0.25, 0.6]
 ],
 i: [[0, 0, 0, 1]],
 a: [
  [0, 0, 0, 1],
  [-0.25, 0.6, 0.25, 0.35]
 ],
 s: [[-0.15, 0, -0.15, 0.45, 0.15, 0.55, 0.15, 1]],
 t: [
  [0, 0, 0, 1],
  [-0.3, 0.3, 0, 0, 0.3, 0.3]
 ],
 b: [[0, 1, 0, 0, 0.3, 0.25, 0, 0.5, 0.3, 0.75, 0, 1]],
 m: [
  [0, 0, 0, 1],
  [-0.3, 0, 0, 0.35, 0.3, 0]
 ],
 l: [
  [0, 0, 0, 1],
  [0, 0, 0.33, 0.35]
 ],
 R: [
  [0, 0, 0, 1],
  [-0.3, 1, 0, 0.65, 0.3, 1]
 ],
 ':': []
};
const runeTex = rows => {
 const N = 1024,
  rh = N / rows.length,
  mk = () => cvs(N),
  cc = mk(),
  hc = mk(),
  cx = cc.getContext('2d'),
  hx = hc.getContext('2d');
 hx.fillStyle = '#000';
 hx.fillRect(0, 0, N, N);
 rows.forEach(({ t, a, s }, k) => {
  const rj = mul(s + 1),
   gl = [...t],
   adv = 0.62,
   wu = gl.length * adv,
   sx0 = (0.66 * N) / a,
   sx = Math.min(sx0, (N * 0.92) / wu),
   sy = (rh * 0.66 * sx) / sx0,
   ox = (N - wu * sx) / 2 + (sx * adv) / 2,
   oy = k * rh + (rh - sy) / 2;
  const ln = [];
  gl.forEach((ch, q) => {
   if (ch === ':') {
    ln.push(
     [
      [q * adv, 0.35],
      [q * adv, 0.35]
     ],
     [
      [q * adv, 0.7],
      [q * adv, 0.7]
     ]
    );
    return;
   }
   for (const P of RUNE[ch] ?? [])
    ln.push(P.reduce((A, _, e) => (e % 2 ? A : [...A, [q * adv + P[e] + (rj() - 0.5) * 0.04, P[e + 1] + (rj() - 0.5) * 0.04]]), []));
  });
  for (const [ctx, w, col] of [
   [cx, 0.1, '#2a2119'],
   [hx, 0.16, '#fff']
  ]) {
   ctx.strokeStyle = col;
   ctx.lineCap = ctx.lineJoin = 'round';
   ctx.lineWidth = w * sx;
   ctx.filter = ctx === hx ? `blur(${(sx * 0.04).toFixed(1)}px)` : 'none';
   for (const P of ln) {
    ctx.beginPath();
    P.forEach(([px, py], e) => ctx[e ? 'lineTo' : 'moveTo'](ox + px * sx, oy + py * sy));
    if (P.length < 3 && P[0][0] === P.at(-1)[0] && P[0][1] === P.at(-1)[1]) ctx.lineTo(ox + P[0][0] * sx + 0.5, oy + P[0][1] * sy);
    ctx.stroke();
   }
  }
 });
 const hd = hx.getImageData(0, 0, N, N).data,
  h = new Float32Array(N * N).map((_, i) => -hd[i * 4] / 255),
  map = new THREE.CanvasTexture(cc);
 map.colorSpace = THREE.SRGBColorSpace;
 map.anisotropy = 8;
 return { map, normalMap: hNorm(N, h, 6), alphaTest: 0.5, roughness: 1 };
};
export const PM = {
 bark: G => {
  const b = barkTex(G.sp);
  return { map: b.c, normalMap: b.n, normalScale: new THREE.Vector2(b.s, b.s) };
 },
 scan: G => {
  const b = scanBark(G.sp) || barkTex(G.sp);
  return { map: b.c, normalMap: b.n, normalScale: new THREE.Vector2(b.s, b.s) };
 },
 /* logs/stumps: the trees' scanned bark */ wood: () => ({ normalMap: propTex().wood, normalScale: new THREE.Vector2(0.8, 0.8) }),
 end: () => ({ map: propTex().ring }),
 snow: () => ({ normalMap: propTex().snow, normalScale: new THREE.Vector2(0.6, 0.6), roughness: 0.8 }),
 rock: () => rockMat(),
 log: () => scanMat('rough_wood'),
 plank: () => scanMat('wood_planks_grey'),
 metal: () => ({ roughness: 0.5, metalness: 0.5 }),
 plain: () => ({}),
 gwood: () => phSet('rough_wood', 2),
 twood: () => phSet('wood_table_worn', 1.5),
 paint: () => phSet('green_metal_rust', 2),
 steel: () => phSet('rusty_metal_02', 3),
 knit: () => phSet('knitted_fleece', 1, 1),
 carrot: () => carrotTex(),
 rune: G => (G.rt ??= runeTex(G.rune)),
 // lamp bulb: frosted; "Light on" makes it a warm emitter (the tracer samples it as an area light; the editor adds a point light in builders.prop)
 bulb: (G, on) => (on ? { roughness: 0.4, emissive: '#ffb468', emissiveIntensity: 40 } : { roughness: 0.4 })
};
export const propMesh = (G, k, on) => {
 const m = new THREE.Mesh(
  G.g[k].clone(),
  k === 'glass'
   ? new THREE.MeshPhysicalMaterial({
      transmission: 1,
      roughness: 0.04,
      ior: 1.5,
      thickness: 0.004,
      color: '#e8eef0',
      ...(on && { emissive: '#ffcf9a', emissiveIntensity: 0.6 })
     })
   : k === 'rsnow'
   ? Object.assign(snowMat.clone(), { vertexColors: true })
   : new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, ...PM[k](G, on) })
 );
 m.castShadow = m.receiveShadow = k !== 'rune';
 return m;
};

// people's clothing: the figures' one baked material becomes matte cloth (roughness 1, a sheen fuzz lobe) with a soft low-frequency fold normal in place of a uniform noise overlay; cached per source material
let CF;
const foldNorm = () =>
 (CF ??= normTex(128, (n, u, v) => n(1, 3) * 0.7 + n(2, 2.5) * 0.3 + n(1, 7) * 0.12, 4));
const CLOTH = new WeakMap();
export const clothMat = src => {
 if (!CLOTH.has(src)) {
  const m = new THREE.MeshPhysicalMaterial({ map: src.map, color: src.color, side: src.side });
  m.roughness = 1;
  m.metalness = 0;
  m.sheen = 0.6;
  m.sheenRoughness = 0.5;
  m.sheenColor = new THREE.Color('#9aa3ad');
  m.normalMap = foldNorm();
  m.normalMap.repeat.set(6, 6);
  m.normalScale = new THREE.Vector2(0.45, 0.45);
  CLOTH.set(src, m);
 }
 return CLOTH.get(src);
};
