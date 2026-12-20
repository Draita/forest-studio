// ---------- prop materials: scanned Poly Haven sets (CC0) and the procedural ones (end grain, carrot, carved runes), the PM registry and propMesh ----------
import { cvs } from '../lib/dom.js';
import * as THREE from 'three/webgpu';
import { normalView, materialNormal, positionWorld, materialEmissive, vertexColor, uniform, attribute, diffuseColor, float, vec3, vec4, materialColor, clamp, uv, mix, smoothstep, min, pow, vec2, floor, fract, sin, step, exp, length, Fn, If, mx_noise_float } from 'three/tsl';
import { createNoise2D } from 'simplex-noise';
import { mul, sstep } from '../lib/util.js';
import { liftColors } from './bgeo.js';
import { normTex, hNorm, AS } from '../lib/tex.js';
import { scanBark } from './trees.js';
import { dirty, barkTex, snowMat, snowLiveN } from '../main.js';
import { bakePaving } from '../lib/paving.js';
import { STREET_NAMES } from '../lib/townClutter.js';
import RUNES from './runes.json' with { type: 'json' };
import ML from '../graph/nodes/building/styles/modernLook.json' with { type: 'json' };
import { concreteSet } from './concreteTex.js';
import { SIGN_WORDS, SIGN_ATLAS } from './signText.js';
import { roomEmissive, shopEmissive, darkEmissive } from './roomNode.js';
import OLDSHOP from '../graph/nodes/building/oldShop.json' with { type: 'json' };
import { wetRoad, markWear } from './roadNode.js';
import { wallWeather } from './wallWeather.js';
import WW from './wallWeather.json' with { type: 'json' };
import { wetStreak } from './snowSurface.js';
import PAVE_WS from '../lib/paving.json' with { type: 'json' };
const WS = PAVE_WS.snowLook.wetStreak;
import KIT from '../lib/streetKit.json' with { type: 'json' };
import LAMP_KIT from '../lib/lampKits.json' with { type: 'json' };
import LOOK_B from './buildingLook.json' with { type: 'json' };
import CARKIT from './carKit.json' with { type: 'json' };
import SL from '../lib/stringLights.json' with { type: 'json' };
import LOOK from './buildingLook.json' with { type: 'json' };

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
const CT = {};
// scanned Poly Haven sets (CC0) on the props: diff / nor_gl / arm (ao, rough, metal) at 1k; rep = tiles per metre of the props' metric uv; grey: the diffuse as a grey detail map (mean ~.78) so vertex colours set the hue (the knit)
const PHT = {},
 phSet = (id, rep = 1, grey, ns = 1, lift = 0) =>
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
   if (grey || lift) {
    /* lift: the canvas starts at the 1k size of the scan and is filled in place (a 1x1 GPU texture is not re-created on resize) */
    map = new THREE.CanvasTexture(cvs(lift ? 1024 : 1));
    Object.assign(map, { wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, colorSpace: THREE.SRGBColorSpace, anisotropy: 8 });
    map.repeat.set(rep, rep);
    new THREE.ImageLoader().load(`${AS}textures/${id}_diff_1k.jpg`, im => {
     const c = lift ? map.image : cvs(im.width, im.height),
      x = c.getContext('2d');
     x.drawImage(im, 0, 0);
     const D = x.getImageData(0, 0, c.width, c.height),
      d = D.data,
      l = i => d[i] * 0.3 + d[i + 1] * 0.59 + d[i + 2] * 0.11;
     let m = 0;
     for (let i = 0; i < d.length; i += 4) m += l(i);
     m /= d.length / 4;
     /* lift: dark pixels (mortar joins) are scaled toward the mean luminance by lift * (1 - l / m), hue kept (buildingLook.json church.wall.mortarLift) */
     if (!grey) {
      /* lime joints: dark pixels blend (weight 2 * lift * (1 - l / m), clamped to 1) to the scan's mean colour x mortarCol, so the joints turn light grey-beige */
      let mr = 0, mg = 0, mb = 0;
      for (let i = 0; i < d.length; i += 4) { mr += d[i]; mg += d[i + 1]; mb += d[i + 2]; }
      const n = d.length / 4, mc = LOOK_B.church.wall.mortarCol;
      mr = (mr / n) * mc[0]; mg = (mg / n) * mc[1]; mb = (mb / n) * mc[2];
      for (let i = 0; i < d.length; i += 4) { const k = Math.min(1, lift * 2 * Math.max(0, 1 - l(i) / m)); d[i] += (mr - d[i]) * k; d[i + 1] += (mg - d[i + 1]) * k; d[i + 2] += (mb - d[i + 2]) * k; }
     }
     else for (let i = 0; i < d.length; i += 4) d.fill(Math.min(255, (l(i) / m) * 200), i, i + 3);
     x.putImageData(D, 0, 0);
     map.image = c;
     map.needsUpdate = true;
     dirty('scene');
    });
   }
   return { map, normalMap: L('nor_gl'), normalScale: new THREE.Vector2(ns, ns), aoMap: a, ...(lift && { aoMapIntensity: LOOK_B.church.wall.aoK }), roughnessMap: a, metalnessMap: a, roughness: 1, metalness: 1 };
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
const RUNE = RUNES.glyphs;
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

// street paving: CPU-baked (lib/paving.js) colour + normal + ao/roughness, uv in metres (repeat = 1 / tile). G.pv = { seed, dust } from the street layer; cached per kind + seed + dust
const PAVE = new Map();
const pave = kind => G => {
 const seed = G.pv?.seed ?? 1;
 const dust = Math.round((G.pv?.dust ?? 0) * 8) / 8;
 const key = `${kind}|${seed}|${dust}`;
 let m = PAVE.get(key);
 if (!m) {
  const b = bakePaving(kind, { seed, N: 512, dust });
  const mkc = (data, srgb) => {
   const c = cvs(b.N);
   c.getContext('2d').putImageData(new ImageData(data, b.N, b.N), 0, 0);
   const t = new THREE.CanvasTexture(c);
   t.wrapS = t.wrapT = THREE.RepeatWrapping;
   t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
   t.anisotropy = 8;
   return t;
  };
  const map = mkc(b.rgb, true);
  const ao = mkc(b.arm, false);
  const nm = hNorm(b.N, b.h, kind === 'asphalt' ? 3 : 5);
  for (const t of [map, ao, nm]) t.repeat.set(1 / b.tile, 1 / b.tile);
  m = { map, normalMap: nm, aoMap: ao, roughnessMap: ao, roughness: 1, normalScale: new THREE.Vector2(1, 1) };
  PAVE.set(key, m);
 }
 return { ...m };
};
/* street-name plaques (streetProps namePlaque): 16 rows of 512 x 64 px, white rim and capitals on cobalt enamel, one row per name */
let plaqueT = null;
const plaqueTex = () => {
 if (plaqueT) return plaqueT;
 const c = cvs(512, 1024);
 const x = c.getContext('2d');
 x.textAlign = 'center';
 x.textBaseline = 'middle';
 STREET_NAMES.forEach((t, k) => {
  const y = k * 64;
  x.fillStyle = '#1f3f7a';
  x.fillRect(0, y, 512, 64);
  x.strokeStyle = '#f4f2ec';
  x.lineWidth = 4;
  x.strokeRect(8, y + 7, 496, 50);
  let px = 40;
  x.font = `bold ${px}px Arial, sans-serif`;
  while (x.measureText(t).width > 470 && px > 12) x.font = `bold ${(px -= 2)}px Arial, sans-serif`;
  x.fillStyle = '#f4f2ec';
  x.fillText(t, 256, y + 34);
 });
 plaqueT = new THREE.CanvasTexture(c);
 plaqueT.colorSpace = THREE.SRGBColorSpace;
 plaqueT.anisotropy = 4;
 return plaqueT;
};
/* modern shop sign words (signText.js, modernLook.json sign): one 1024 x 128 cell per word, white capitals on transparent, tinted by the vertex colour; alpha-tested */
let signT = null;
const signTex = () => {
 if (signT) return signT;
 const A = SIGN_ATLAS;
 const c = cvs(A.w, A.h);
 const x = c.getContext('2d');
 x.textBaseline = 'middle';
 x.fillStyle = '#ffffff';
 x.font = A.font.replace('{px}', String(Math.round((A.cell * A.capK) / 0.716)));
 SIGN_WORDS.forEach((s, k) => x.fillText(s.w, A.pad * ((A.cell * A.capK) / 0.716), k * A.cell + A.cell / 2 + A.cell * 0.02));
 signT = new THREE.CanvasTexture(c);
 signT.colorSpace = THREE.SRGBColorSpace;
 signT.anisotropy = 8;
 return signT;
};
export const PM = {
 plaque: () => ({ map: plaqueTex(), roughness: 0.35 }),
 cobble: pave('cobble'), setts: pave('setts'), herringbone: pave('herringbone'), fan: pave('fan'), asphalt: pave('asphalt'), pavers: pave('pavers'), granite: pave('granite'), slush: pave('slush'),
 mark: () => ({ roughness: 0.7 }),
 ice: () => ({ roughness: 0.12 }),
 led: (G, on) => ({ roughness: 0.6, emissive: KIT.streetLight.lightCol, emissiveIntensity: on ? KIT.streetLight.ledGain : 1.5 }),
 tred: (G, on) => ({ roughness: 0.25, emissive: '#ff2a1a', emissiveIntensity: on ? 8 : 0 }),
 tamber: () => ({ roughness: 0.4 }),
 tgreen: () => ({ roughness: 0.4 }),
 bark: G => {
  const b = barkTex(G.sp);
  return { map: b.c, normalMap: b.n, normalScale: new THREE.Vector2(b.s, b.s) };
 },
 scan: G => {
  const b = scanBark(G.sp) || barkTex(G.sp);
  return { map: b.c, normalMap: b.n, normalScale: new THREE.Vector2(b.s, b.s), ...(b.a && { aoMap: b.a, roughnessMap: b.a, roughness: 1 }) };
 },
 /* logs/stumps: the trees' scanned bark */ wood: () => ({ normalMap: propTex().wood, normalScale: new THREE.Vector2(0.8, 0.8) }),
 end: () => ({ map: propTex().ring }),
 snow: () => ({ normalMap: propTex().snow, normalScale: new THREE.Vector2(0.6, 0.6), roughness: 0.8 }),
 rock: () => rockMat(),
 log: () => scanMat('rough_wood'),
 plank: () => scanMat('wood_planks_grey'),
 /* painted sheet metal (kick plates, spandrels, panels): metalness from buildingLook.json albedoFloor.metal (a dark metal with no environment map reads black) */
 metal: () => ({ roughness: LOOK.albedoFloor.metalRough.base, metalness: LOOK.albedoFloor.metal }),
 plain: () => ({}),
 gwood: () => phSet('rough_wood', 2),
 twood: () => phSet('wood_table_worn', 1.5),
 paint: () => phSet('green_metal_rust', 2),
 /* painted cast iron of the old-town lanterns (streetKit.json lantern.paint): the scan's colour and normal, the metal map dropped (a dark metal with no environment reads black), a low metalness and a satin roughness give the slight sheen */
 lpaint: () => ({ ...phSet('green_metal_rust', 2, 1), metalnessMap: null, aoMap: null, metalness: KIT.lantern.paint.metal, roughness: KIT.lantern.paint.rough }),
 steel: () => phSet('rusty_metal_02', 3),
 knit: () => phSet('knitted_fleece', 1, 1),
 carrot: () => carrotTex(),
 rune: G => (G.rt ??= runeTex(G.rune)),
 // lamp bulb: frosted; "Light on" makes it a warm emitter (the tracer samples it as an area light; the editor adds a point light in builders.prop)
 bulb: (G, on) => (on ? { roughness: 0.4, emissive: KIT.streetLight.lightCol, emissiveIntensity: KIT.streetLight.lightGain } : { roughness: 0.4 }),
 /* fairy-light bulbs (string lights, garlands, tub firs, market tree): a small emissive that blooms modestly (stringLights.json fairyEmissive; the street lamps' 40 made 2 cm bulbs bloom into 0.5 m halos) */
 fairy: (G, on) => (on ? { roughness: 0.4, emissive: SL.fairyCol, emissiveIntensity: SL.fairyEmissive } : { roughness: 0.4 }),
 /* market stall string lights (streetKit.json stall): lit only at night, by the shared POOL uniform (propMesh adds the emissiveNode; "Light on" gives the tracer a plain emissive) */
 stallbulb: (G, on) => (on ? { roughness: 0.4, emissive: '#ffb468', emissiveIntensity: KIT.stall.bulbGain } : { roughness: 0.4 }),
 /* lantern glass (streetKit.json lantern): dark glossy pane, faint warm glow by night via POOL (see propMesh) */
 lglass: () => ({ roughness: KIT.lantern.rough, metalness: 0 }),
 /* street lamp colour classes (streets.js lampVar): deep sodium ~2000 K and a cool retrofitted LED ~4500 K, at the warm bulb's power */
 bulbNa: (G, on) => (on ? { roughness: 0.4, emissive: KIT.streetLight.agedCol, emissiveIntensity: KIT.streetLight.agedGain } : { roughness: 0.4 }),
 /* modern cars (gen/carModel.js): lacquer, tinted glass, wheel metal; head / tail lamps glow at night, scaled per car by the vertex colour's r (lit cars 1, parked-dark ones faint) */
 carpaint: () => ({ roughness: 0.34, metalness: 0.25 }),
 carglass: () => ({ roughness: 0.06, metalness: 0.5 }),
 carmetal: () => ({ roughness: 0.3, metalness: 0.85 }),
 carhead: (G, on) => (on ? { roughness: 0.2, emissive: CARKIT.lights.headCol, emissiveIntensity: CARKIT.lights.headGain } : { roughness: 0.2 }),
 cartail: (G, on) => (on ? { roughness: 0.3, emissive: CARKIT.lights.tailCol, emissiveIntensity: CARKIT.lights.tailGain } : { roughness: 0.3 }),
 bulbLant: (G, on) => (on ? { roughness: 0.4, emissive: KIT.streetLight.lanternCol, emissiveIntensity: KIT.streetLight.lanternGain } : { roughness: 0.4 }),
 bulbLed: (G, on) => (on ? { roughness: 0.4, emissive: KIT.streetLight.lightCol, emissiveIntensity: KIT.streetLight.lightGain } : { roughness: 0.4 }),
 bulbSod: (G, on) => (on ? { roughness: 0.4, emissive: KIT.streetLight.states.sodiumCol, emissiveIntensity: KIT.streetLight.states.sodiumGain } : { roughness: 0.4 }),
 bulbWarm: (G, on) => (on ? { roughness: 0.4, emissive: KIT.streetLight.states.warmCol, emissiveIntensity: KIT.streetLight.states.warmGain } : { roughness: 0.4 }),
 bulbDead: () => ({ roughness: 0.5 }),
 /* dirty lamp glass: grime band over the lower part of the pane (streetKit.json streetLight.grime) */
 lgrime: () => ({ roughness: 0.7, metalness: 0 }),
 /* buildings (src/gen/buildings.js): scanned CC0 sets, rep = tiles per metre of the metric uv */
 plaster: () => phSet('plaster_grey_04', 0.9, 1, 2.2),
 brick: () => phSet('red_brick_03', 1, 1, 1.6),
 stone: () => phSet('stone_wall_04', 0.6, 0, WW.enabled ? WW.ashlar.nsScan : 1.8, LOOK_B.church.wall.mortarLift),
 slate: () => phSet('roof_slates_03', 0.34),
 rtile: () => phSet('clay_roof_tiles_02', 0.4),
 htimber: () => phSet('rough_wood', 1.4, 1),
 concrete: () => (CT.flat ??= concreteSet(ML.concrete, 'flat')),
 /* concreteBlock walls: panelled precast concrete, joints on the floor slabs (gen/concreteTex.js) */
 cpanel: () => (CT.panel ??= concreteSet(ML.concrete, 'panel')),
 bitumen: () => ({ roughness: 0.85, metalness: 0 }),
 /* icicles (buildingLook.json ice): translucent glossy ice, see propMesh */
 bice: () => ({ roughness: 0.08, metalness: 0 }),
 /* window pane: plain glossy standard material (the path tracer wants plain maps); `on` lights it warm from inside */
 wglass1: (G, on) => ({ roughness: 0.2, metalness: 0.05, ...(on && { emissive: '#ff9a4a', emissiveIntensity: 0.6 }) }),
 wglass2: (G, on) => ({ roughness: 0.06, metalness: 0.15, ...(on && { emissive: '#ffb36a', emissiveIntensity: 1.6 }) }),
 wglass3: (G, on) => ({ roughness: 0.06, metalness: 0.15, ...(on && { emissive: '#ffd096', emissiveIntensity: 2.6 }) }),
 /* lit window / shop glass of the modern styles: the vertex colour carries the glow colour x brightness / 0.12 (buildingMods encLit), so the albedo is a dark pane by day and the emissive node (propMesh) lights it up when `on` */
 wlit: (G, on) => ({ roughness: 0.12, metalness: 0.1, emissive: '#ffffff', emissiveIntensity: on ? 2.4 : 0 }),
 /* modern shop sign letters: word atlas (signTex) alpha-tested, backlit (emissive = vertex colour x on) after dark; wsignd = the same unlit (shut shops) */
 wsign: (G, on) => ({ roughness: 0.4, metalness: 0, map: signTex(), alphaTest: 0.5, emissive: '#ffffff', emissiveIntensity: on ? 2.4 : 0 }),
 wsignd: () => ({ roughness: 0.5, metalness: 0, map: signTex(), alphaTest: 0.5 }),
 /* warm light the open shop fronts throw on the pavement: an additive decal quad per unit (uv.x across, uv.y 0 at the glass to 1 at the far edge), black albedo + emissive = warm colour x depth falloff x lateral softness x night, drawn over the snow (modernLook.json shop.spill) */
 wspill: (G, on) => ({ vertexColors: false, color: '#000000', roughness: 1, metalness: 0, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4, side: THREE.DoubleSide, emissive: '#ffffff', emissiveIntensity: on ? ML.shop.spill.gain : 0 }),
 /* lit window with an interior room (interior mapping, roomNode.js); same on / off switch as wlit */
 wroom: (G, on) => ({ roughness: 0.12, metalness: 0.1, emissive: '#ffffff', emissiveIntensity: on ? 2.4 : 0 }),
 /* shop glazing with a deeper shop interior (shopEmissive); same on / off switch */
 wshop: (G, on) => ({ vertexColors: false, color: '#000000', roughness: 0.08, metalness: 0, emissive: '#ffffff', emissiveIntensity: on ? 2.4 : 0 }),
 /* old-town shop window interiors (oldShop.json, shopEmissive); its mesh is merged by the town sink (oldShopMat), not built per building */
 wshopold: (G, on) => ({ vertexColors: false, color: '#000000', roughness: 0.08, metalness: 0, emissive: '#ffffff', emissiveIntensity: on ? 2.4 : 0 }),
 /* unlit pane of the modern styles: dim room + fresnel sky reflection (darkEmissive); the vertex colour is the glass tint and the room seed */
 wdark: () => ({ roughness: 0.06, metalness: 0.15 }),
 /* the main pane quad of the old-town windows (buildingMods window_): same glass, plus the per-window glow variation and ceiling-light falloff of its emissiveNode (below) */
 wglassq1: (G, on) => PM.wglass1(G, on),
 wglassq2: (G, on) => PM.wglass2(G, on),
 wglassq3: (G, on) => PM.wglass3(G, on),
 wglass: (G, on) => ({ roughness: 0.28, metalness: 0.15, envMapIntensity: 0.7, ...(on && { emissive: '#ffcf8a', emissiveIntensity: 2.2 }) })
};
/* snow keys (rsnow roof slabs, wall drifts, cornices, prop caps; snow) take the terrain's snow material: its maps (snowN grain/ripples/clumps 12 m tile, snowF/snowC crystal glints 1.5 m,
   snowA/snowR crust patches 45 m) expect the terrain's world uv (1 uv = 900 m). Builders that emit metric uv (bgeo roofs, streetProps, props' per-face uv) had a 1.3 cm normal tile
   that mipmapped to flat: smooth plastic roofs, so metric uv is rescaled here. Test per uv axis: world uv spans (position span) / 900 on each axis, metric spans ~ the position span.
   (u and v pooled used to misfire on world uv far from the origin, where u ~ 0.5 + x / 900 and v ~ 0.5 - z / 900 sit apart.) snowFit / streets rewrite uv later anyway.
   Same shared textures and shader as the ground: no new texture; the tracer reads the same normalMap / clearcoat maps on that uv */
export const snowGeo = g => {
 const U = g.attributes.uv;
 if (!U) return g;
 g.computeBoundingBox();
 const d = g.boundingBox.getSize(new THREE.Vector3()),
  s = Math.max(d.x, d.y, d.z),
  lo = [Infinity, Infinity],
  hi = [-Infinity, -Infinity];
 for (let i = 0; i < U.array.length; i++) {
  const a = i & 1;
  lo[a] = Math.min(lo[a], U.array[i]);
  hi[a] = Math.max(hi[a], U.array[i]);
 }
 if (s > 0 && Math.max(hi[0] - lo[0], hi[1] - lo[1]) > s * 0.05) {
  for (let i = 0; i < U.array.length; i++) U.array[i] /= 900;
  U.needsUpdate = true;
 }
 return g;
};
/* Live sparkle: the clone takes the current Live nodes (sssMat reset its emissive to plain sss): snowMat's roughness AA, and snowLiveN's sparse prop glint instead of the ground's
   (which read as white salt on far roofs and blotches on street snow); main.js lqMats keeps snowW materials in step when Live toggles */
export const snowClone = (toe = false) => {
 const m = Object.assign(snowMat.clone(), { vertexColors: true, roughnessNode: snowMat.roughnessNode, emissiveNode: snowLiveN() });
 /* wall-foot drift: the normal map fades out towards the outer edge (vertex attribute 'toe'), so the drift meets the street snow's own shading without an outline */
 if (toe) {
  m.normalNode = mix(normalView, materialNormal, float(1).sub(attribute('toe', 'float')));
  m.customProgramCacheKey = () => 'snowToe';
 }
 m.userData.snowW = true;
 return m;
};
const nodeKeyHash = str => {
 let h = 5381;
 for (let i = 0; i < str.length; i++) h = ((h * 33) ^ str.charCodeAt(i)) >>> 0;
 return h.toString(36);
};
/* lamp light pools (streetKit.json road.poolLight): night factor 0..1 shared by every pool material, set by townLight (graph/sinks/city.js) / the street layer; emissive = albedo * baked per-vertex light 'pl' * gain * night */
export const POOL = uniform(0);
/* photocell of the warm lanterns: 0 (day / unlit) .. 1 (full night), set by townLight / townLit; each lamp compares it with its own threshold 'th' (lampKits.json vary) */
export const LAMP_PC = uniform(0);
export const poolEmissive = () => {
 const PL = KIT.road.poolLight;
 /* soft cap (PL.cap): emissive / (1 + emissive / cap), so a bright paint or snow under the pool's core reads as lit, not blown out; dark asphalt (low emissive) is unchanged */
 const em = diffuseColor.rgb.max(vec3(float(PL.albedoMin))).mul(attribute('pl', 'vec3')).mul(POOL.mul(float(PL.gain)));
 return em.div(vec3(1).add(em.div(float(PL.cap))));
};
const POOLK = new Set(['asphalt', 'mark', 'pavers', 'granite', 'slush', 'cobble', 'setts', 'herringbone', 'fan', 'rsnow']);
const EMIT = new Set(['bulbLant', 'bulb', 'fairy', 'bulbNa', 'bulbLed', 'bulbSod', 'bulbWarm', 'led', 'carhead', 'cartail']);
/* crystalline window frost (buildingLook.json facadeDetail.frost.crystal): the amount fr.x (soft, from the pane's lower corners) is eaten by domain-warped ridged noise before the threshold, so the
   edge is a dendritic fringe of thin branches, not a blur. Only evaluated where the pane carries frost (branch on fr.x), two noise octaves + a warp: small pane areas, no extra geometry */
const frostMask = (FR, C) => {
 const fr = attribute('frost', 'vec3');
 return Fn(() => {
  const m = float(0).toVar();
  If(fr.x.greaterThan(0.002), () => {
   const p = fr.yz.mul(C.freq);
   const w = vec2(mx_noise_float(vec3(p.mul(0.35), 1.7)), mx_noise_float(vec3(p.mul(0.35), 9.1))).mul(C.warp);
   const q = p.add(w);
   const r1 = float(1).sub(mx_noise_float(vec3(q, 3.3)).abs()).pow(C.sharp);
   const r2 = float(1).sub(mx_noise_float(vec3(q.mul(2.3), 6.1)).abs()).pow(C.sharp);
   const d = r1.mul(1 - C.fine).add(r2.mul(C.fine));
   /* soft translucent density (smooth vertex amount) x milky alpha, the ridged noise only modulates it (fern detail) */
   m.assign(smoothstep(float(0), float(C.dens), fr.x).mul(float(C.alpha).add(d.sub(0.4).mul(C.fern))).clamp(0, 1));
  });
  return m;
 })();
};
export const propMesh = (G, k, on) => {
 const sn = k === 'rsnow' || k === 'snow';
 const m = new THREE.Mesh(
  sn ? snowGeo(G.g[k].clone()) : liftColors(k, G.g[k].clone()),
  k === 'lglass'
   ? new THREE.MeshPhysicalMaterial({
      vertexColors: false,
      color: new THREE.Color(KIT.lantern.glassCol),
      roughness: KIT.lantern.rough,
      metalness: 0,
      ior: 1.5,
      specularIntensity: KIT.lantern.spec,
      transparent: KIT.lantern.opacity < 1,
      opacity: KIT.lantern.opacity,
      depthWrite: KIT.lantern.opacity >= 1,
      side: THREE.DoubleSide
     })
   : k === 'glass'
   ? new THREE.MeshPhysicalMaterial({
      transmission: 1,
      roughness: 0.04,
      ior: 1.5,
      thickness: 0.004,
      color: '#e8eef0',
      ...(on && { emissive: '#ffcf9a', emissiveIntensity: 0.6 })
     })
   : k === 'bice'
   ? new THREE.MeshPhysicalMaterial({
      vertexColors: true,
      roughness: LOOK.ice.rough,
      metalness: 0,
      ior: LOOK.ice.ior,
      specularIntensity: LOOK.ice.spec,
      clearcoat: LOOK.ice.clear,
      clearcoatRoughness: 0.05,
      transparent: true,
      opacity: LOOK.ice.opacity,
      depthWrite: false
     })
   : k === 'lgrime'
   ? new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7, transparent: true, opacity: KIT.streetLight.grime.opacity, depthWrite: false, side: THREE.DoubleSide })
   : sn
   ? snowClone(!!G.g[k].attributes.toe)
   : new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, ...PM[k](G, on) })
 );
 /* painted sheet metal: roughness varies slowly across the panels (albedoFloor.metalRough), so the sun and lamp highlight breaks up like orange-peel paint instead of one flat grey-blue sheen; the env map is off in Live, so this is the only spec cue */
 if (k === 'metal') {
  const MR = LOOK.albedoFloor.metalRough;
  const pw = positionWorld.mul(MR.freq);
  m.material.roughnessNode = float(MR.base).add(sin(pw.x.add(pw.z.mul(0.7)).mul(1.0)).mul(sin(pw.y.mul(1.3).add(pw.z.mul(0.5)))).mul(MR.amp));
  const rk = `metal:${nodeKeyHash(JSON.stringify(MR))}`;
  m.material.customProgramCacheKey = () => rk;
 }
 /* wall weathering (wallWeather.json): colour + detail-normal nodes on the plain wall material; the pipeline key ignores node contents, so key = kind + hash of the params */
 if (WW.kinds[k] && WW.enabled) {
  const wx = wallWeather(k, WW, m.material.map, !!G.g[k].attributes.gy);
  if (wx) {
   m.material.colorNode = wx.colorNode;
   if (wx.normalNode) m.material.normalNode = wx.normalNode;
   const ck = `wall:${k}:${!!G.g[k].attributes.gy}:${nodeKeyHash(JSON.stringify(WW))}`;
   m.material.customProgramCacheKey = () => ck;
  }
 }
 /* emitters: per-lamp brightness from the vertex colour's r (1 on every unvaried bulb, so other lamps are unchanged); raster only, the tracer reads the plain emissive */
 if (k === 'bulbLant') {
  /* warm lantern bulb: rgb vertex colour = per-lamp dimming / warmth, own photocell threshold 'th'; by day only a faint globe (day / gain) */
  const g = smoothstep(attribute('th', 'float'), attribute('th', 'float').add(0.35), LAMP_PC);
  m.material.emissiveNode = materialEmissive.mul(vertexColor()).mul(mix(float(LAMP_KIT.vary.off), float(1), g));
 } else if (EMIT.has(k)) m.material.emissiveNode = materialEmissive.mul(vertexColor().r);
 if (k === 'lglass') {
  const LK = KIT.lantern;
  /* the glow spreads through the frosted glass: brighter toward the top (glowTop), corners darker than the pane centres (glowEdge); 'gl' = (height 0..1, corner 0..1) from streetProps put */
  const gl = attribute('gl', 'vec2');
  const shape = float(1).sub(float(LK.glowTop).mul(float(1).sub(gl.x))).mul(float(1).sub(float(LK.glowEdge).mul(gl.y.mul(gl.y))));
  m.material.emissiveNode = vec3(...LK.glowCol).mul(float(LK.glowDay).add(POOL.mul(float(LK.glowGain)).mul(shape)));
  const ck = `lglass:${nodeKeyHash(JSON.stringify(LK))}`;
  m.material.customProgramCacheKey = () => ck;
 }
 if (k === 'stallbulb') m.material.emissiveNode = vec3(...KIT.stall.bulbCol).mul(vertexColor()).mul(POOL.mul(float(KIT.stall.bulbGain)));
 if (/^wglassq[123]$/.test(k)) {
  const WG = LOOK.winGlow;
  const b = WG.base[+k[7]].map(x => Math.max(1e-3, Math.min(0.9, x ** 2.2)));
  const mul = vertexColor().div(vec3(...b)).clamp(0, WG.cap);
  const u0 = uv();
  const kx = floor(u0.x);
  const u = vec2(fract(u0.x).sub(0.001).div(0.998).clamp(0, 1), u0.y);
  const edge = min(min(u.x, float(1).sub(u.x)), min(u.y, float(1).sub(u.y)));
  const fall = mix(float(1).sub(WG.fall), float(1), pow(u.y, 0.8)).mul(WG.gain);
  const rim = mix(float(WG.rim), float(1), smoothstep(0, WG.rimW, edge));
  /* WG.room: the room behind the lit pane (per-window hash kx): the recess shadows one side and the top of the pane (reveal / revealW), a dark furniture band (sill-height cabinet / sofa back), one brighter lamp blob (lamp), a side-to-side light gradient (skew) and a wall tone drift (tone) - never one flat cream sheet */
  const RM = WG.room;
  const H = c => fract(sin(kx.mul(12.9898).add(c * 78.233)).mul(43758.5453));
  const sd = mix(u.x, float(1).sub(u.x), step(0.5, H(1)));
  const sdo = mix(float(1).sub(u.x), u.x, step(0.5, H(1)));
  const shade = float(1).sub(float(RM.reveal).mul(float(1).sub(smoothstep(0, RM.revealW, sd)))).mul(float(1).sub(float(RM.revealOther).mul(float(1).sub(smoothstep(0, RM.revealW * 0.7, sdo))))).mul(float(1).sub(float(RM.revealTop).mul(float(1).sub(smoothstep(0, RM.revealW * 1.6, float(1).sub(u.y))))));
  const furn = float(1).sub(float(RM.furn).mul(step(H(2), float(RM.furnOdds))).mul(float(1).sub(smoothstep(H(3).mul(0.2).add(0.06), H(3).mul(0.2).add(0.2), u.y))));
  const lampD = length(u.sub(vec2(H(4).mul(0.6).add(0.2), H(5).mul(0.25).add(0.55))).mul(vec2(1, 1.6)));
  const lamp = float(1).add(float(RM.lamp).mul(exp(lampD.mul(lampD).mul(-30)).mul(step(H(7), float(RM.lampOdds)))));
  const skew = mix(float(1).sub(RM.skew), float(1), mix(u.x, float(1).sub(u.x), step(0.5, H(6))));
  const tone = float(1).add(H(8).sub(0.5).mul(2 * RM.tone));
  m.material.emissiveNode = materialEmissive.mul(mul).mul(fall).mul(rim).mul(shade).mul(furn).mul(lamp).mul(skew).mul(tone);
 }
 if (k.startsWith('wglass') && G.g[k].attributes.frost) {
  const FRC = LOOK.facadeDetail.frost.crystal;
  const fm = frostMask(LOOK.facadeDetail.frost, FRC);
  const fc = LOOK.facadeDetail.frost.col;
  /* white frost over the pane colour (the vertex colour multiplies colorNode), rougher where frosted */
  m.material.colorNode = mix(vec3(1), vec3(...fc).div(vertexColor().max(0.03)), fm);
  m.material.roughnessNode = mix(float(m.material.roughness), float(FRC.rough), fm);
  const fk = `${k}:frost:${nodeKeyHash(JSON.stringify(FRC))}`;
  m.material.customProgramCacheKey = () => fk;
 }
 if (k === 'wlit') m.material.emissiveNode = materialEmissive.mul(vertexColor().mul(1 / 0.12));
 if (k === 'wsign') m.material.emissiveNode = materialEmissive.mul(vertexColor());
 if (k === 'wspill') {
  const SP = ML.shop.spill;
  const u = uv();
  const lat = smoothstep(float(0), float(SP.edge), u.x).mul(smoothstep(float(1), float(1 - SP.edge), u.x));
  m.material.emissiveNode = materialEmissive.mul(vertexColor()).mul(pow(float(1).sub(u.y).max(0), float(SP.exp))).mul(lat).mul(POOL);
  const ck = `wspill:${nodeKeyHash(JSON.stringify(SP))}`;
  m.material.customProgramCacheKey = () => ck;
 }
 if (k === 'wroom') m.material.emissiveNode = roomEmissive({ ...ML.room, ...ML.glass, night: POOL, enc: ML.light.enc, on: 2.4 });
 if (k === 'wdark') m.material.emissiveNode = darkEmissive({ ...ML.dark, ...ML.glass, night: POOL });
 if (k === 'wshop') m.material.emissiveNode = shopEmissive({ ...ML.shop, enc: ML.light.enc, on: 2.4 });
 if (k === 'wshopold') m.material.emissiveNode = shopEmissive({ ...OLDSHOP, on: 2.4 });
 if (k === 'wroom' || k === 'wshop') m.userData.room = true;
 /* three's render-object key for a plain (non-Node) material ignores emissiveNode (Material.customProgramCacheKey() is just onBeforeCompile.toString(), and getMaterialCacheKey reduces an object value to '{}'),
    so every MeshStandardMaterial of equal properties shared the first-compiled pipeline (wshop rendered the wroom shader). Key by node kind + the params feeding it: one pipeline per kind, fresh one when the JSON changes. */
 if (m.material.emissiveNode && !sn) {
  const j = k === 'wroom' ? [ML.room, ML.glass] : k === 'wdark' ? [ML.dark, ML.glass] : k === 'wshop' ? ML.shop : k === 'wshopold' ? OLDSHOP : null;
  const ck = `${k}:${nodeKeyHash(JSON.stringify([j, j && (k === 'wshopold' ? OLDSHOP.enc : ML.light.enc)]))}`;
  m.material.customProgramCacheKey = () => ck;
 }
 /* wet asphalt (modern / mixed carriageways): colour + roughness nodes on the plain material; the tracer keeps the baked plain wet-ish roughness and darker albedo (paving.json asphalt).
    Same cache-key reason: the pipeline key ignores node contents, so key = kind + hash of the road.wet params (a fresh pipeline when the JSON changes) */
 if (k === 'asphalt' && G.g[k].attributes.uv1) {
  const wr = wetRoad(KIT.road.wet);
  m.material.userData.wetNode = wr.wetNode;
  Object.assign(m.material, { colorNode: wr.colorNode, roughnessNode: wr.roughnessNode, normalNode: wr.normalNode });
  m.material.lqRoad = 1; /* Live: wider SSR ramp + streak (live/pipe.js) */
  const ck = `asphalt:${nodeKeyHash(JSON.stringify(KIT.road.wet))}`;
  m.material.customProgramCacheKey = () => ck;
 }
 if (k === 'mark' && G.g[k].attributes.pl) {
  const mw = markWear(KIT.road.markWear);
  m.material.colorNode = vec4(materialColor.rgb.mul(mw.rgb), materialColor.a);
 }
 /* lamp pools: street meshes carrying the baked light attribute 'pl'; the cache key adds the pool params (plain material, node contents are not in the pipeline key) */
 if (POOLK.has(k) && G.g[k].attributes.pl) {
  const pe = poolEmissive();
  if (sn) {
   m.material.userData.poolE = pe;
   m.material.emissiveNode = m.material.emissiveNode.add(pe);
  } else {
   const wn = m.material.userData.wetNode;
   const pe2 = wn ? pe.add(wetStreak(clamp(float(WS.roughWet).sub(wn).div(WS.roughSpan), 0, 1), false)) : pe;
   m.material.emissiveNode = m.material.emissiveNode ? m.material.emissiveNode.add(pe2) : pe2;
   const ck = `${k}:${nodeKeyHash(JSON.stringify([k === 'asphalt' ? [KIT.road.wet, WS] : null, KIT.road.poolLight, k === 'mark' ? KIT.road.markWear : null]))}:pool`;
   m.material.customProgramCacheKey = () => ck;
  }
 }
 m.castShadow = m.receiveShadow = k !== 'rune';
 return m;
};

// people's clothing: the figures' one baked material becomes matte cloth (roughness 1, a sheen fuzz lobe).
// Everything is baked in the figure's own UV space (repeat 1, nothing tiles): each triangle is rasterised into the atlas with its body-space position,
// from which a drape-fold field (vertical folds around the body, waist and limb creases, per-figure phase) is evaluated per texel.
// That field becomes the baked value variation (plus 12% desaturation and dirt toward the hem) and a tangent-space normal map with a fine weave.
const CLOTH = new WeakMap();
const cHash = (x, y) => {
 const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
 return s - Math.floor(s);
};
const cNoise = (x, y) => {
 const ix = Math.floor(x);
 const iy = Math.floor(y);
 const fx = x - ix;
 const fy = y - iy;
 const ux = fx * fx * (3 - 2 * fx);
 const uy = fy * fy * (3 - 2 * fy);
 const a = cHash(ix, iy) + (cHash(ix + 1, iy) - cHash(ix, iy)) * ux;
 const b = cHash(ix, iy + 1) + (cHash(ix + 1, iy + 1) - cHash(ix, iy + 1)) * ux;
 return a + (b - a) * uy;
};
const cFold = (x, y, z, sd) => {
 // x, z centred on the body axis, y = 0 at the feet to 1 at the top
 const a = Math.atan2(z, x) + sd;
 const drape = cNoise(a * 5, y * 2.2 + sd) * 0.6 + cNoise(a * 11, y * 3.5 + sd * 2) * 0.3;
 const wy = (y - 0.55) / 0.05;
 const waist = Math.exp(-wy * wy) * cNoise(a * 7, y * 40 + sd);
 const limb = cNoise(a * 3 + y * 3.4, y * 16 + sd) * 0.25;
 return drape + waist * 0.5 + limb;
};
const bakeCloth = (m, img, meshes) => {
 const W = Math.min(img.width, 2048);
 const H = Math.min(img.height, 2048);
 const c = document.createElement('canvas');
 c.width = W;
 c.height = H;
 const ctx = c.getContext('2d', { willReadFrequently: true });
 ctx.drawImage(img, 0, 0, W, H);
 const px = ctx.getImageData(0, 0, W, H);
 const d = px.data;
 const flip = m.map.flipY;
 const lo = new THREE.Vector3(1e9, 1e9, 1e9);
 const hi = new THREE.Vector3(-1e9, -1e9, -1e9);
 const v = new THREE.Vector3();
 const world = meshes.map(o => {
  const P = o.geometry.attributes.position;
  const w = new Float32Array(P.count * 3);
  for (let i = 0; i < P.count; i++) {
   v.fromBufferAttribute(P, i).applyMatrix4(o.matrixWorld);
   w[i * 3] = v.x;
   w[i * 3 + 1] = v.y;
   w[i * 3 + 2] = v.z;
   lo.min(v);
   hi.max(v);
  }
  return w;
 });
 const cx = (lo.x + hi.x) / 2;
 const cz = (lo.z + hi.z) / 2;
 const hy = Math.max(hi.y - lo.y, 1e-6);
 // per texel: body-space position (x, y, z) and a coverage flag
 const pos = new Float32Array(W * H * 3);
 const cov = new Uint8Array(W * H);
 meshes.forEach((o, mi) => {
  const G = o.geometry;
  const UV = G.attributes.uv;
  const w = world[mi];
  const idx = G.index;
  const n = idx ? idx.count : UV.count;
  for (let t = 0; t + 2 < n; t += 3) {
   const i0 = idx ? idx.getX(t) : t;
   const i1 = idx ? idx.getX(t + 1) : t + 1;
   const i2 = idx ? idx.getX(t + 2) : t + 2;
   const I = [i0, i1, i2];
   const X = I.map(i => UV.getX(i) * W);
   const Y = I.map(i => (flip ? 1 - UV.getY(i) : UV.getY(i)) * H);
   const minX = Math.max(0, Math.floor(Math.min(...X)) - 1);
   const maxX = Math.min(W - 1, Math.ceil(Math.max(...X)) + 1);
   const minY = Math.max(0, Math.floor(Math.min(...Y)) - 1);
   const maxY = Math.min(H - 1, Math.ceil(Math.max(...Y)) + 1);
   const den = (Y[1] - Y[2]) * (X[0] - X[2]) + (X[2] - X[1]) * (Y[0] - Y[2]);
   if (Math.abs(den) < 1e-9) continue;
   for (let y = minY; y <= maxY; y++) {
    for (let x = minX; x <= maxX; x++) {
     const qx = x + 0.5;
     const qy = y + 0.5;
     const l0 = ((Y[1] - Y[2]) * (qx - X[2]) + (X[2] - X[1]) * (qy - Y[2])) / den;
     const l1 = ((Y[2] - Y[0]) * (qx - X[2]) + (X[0] - X[2]) * (qy - Y[2])) / den;
     const l2 = 1 - l0 - l1;
     const e = -0.03;
     if (l0 < e || l1 < e || l2 < e) continue;
     const k = y * W + x;
     for (let a = 0; a < 3; a++) pos[k * 3 + a] = w[i0 * 3 + a] * l0 + w[i1 * 3 + a] * l1 + w[i2 * 3 + a] * l2;
     cov[k] = 1;
    }
   }
  }
 });
 const sd = ((parseInt(m.uuid.replace(/-/g, '').slice(0, 6), 16) % 1000) / 1000) * 6.28;
 const hf = new Float32Array(W * H);
 for (let k = 0; k < W * H; k++) {
  if (!cov[k]) continue;
  const yn = (pos[k * 3 + 1] - lo.y) / hy;
  const f = cFold(pos[k * 3] - cx, yn, pos[k * 3 + 2] - cz, sd);
  hf[k] = f;
  const o = k * 4;
  const r = d[o];
  const g = d[o + 1];
  const b = d[o + 2];
  const lum = 0.299 * r + 0.587 * g + 0.114 * b;
  // skin (warm, light) keeps its own colour and stays smooth; cloth gets the folds
  const skin = r > g * 1.1 && g > b * 1.04 && r > 120 && lum > 100;
  if (skin) {
   hf[k] = 0;
   continue;
  }
  // fold AO baked into the albedo (creases dark, ridges lit), light-struck shoulders/hood, darker wet lower coat, vertical seam lines (no painted snow: the white stripes of the old pass read as a decal)
  const px3 = pos[k * 3] - cx;
  const pz3 = pos[k * 3 + 2] - cz;
  const ang = Math.atan2(pz3, px3);
  const fa = Math.min(1.4, Math.max(-0.2, f));
  const ao = 0.62 + 0.62 * fa + 0.5 * (fa - 0.5) * (fa - 0.5);
  const lit = 1 + 0.32 * sstep(0.68, 0.9, yn) * (0.6 + 0.4 * cNoise(px3 * 30 / hy, pz3 * 30 / hy + sd));
  const wet = 1 - 0.3 * sstep(0.3, 0.1, yn) * (0.5 + 0.5 * cNoise(ang * 9 + sd, yn * 14));
  const seam = 1 - 0.07 * Math.exp(-Math.pow(Math.sin(ang * 2 + sd) * 7, 2)) * sstep(0.12, 0.3, yn) * sstep(0.88, 0.7, yn);
  const val = (0.72 + 0.5 * f) * (ao / 0.9) * lit * wet * seam;
  const dirt = sstep(0.4, 0, yn) * (0.45 + 0.55 * cNoise(pos[k * 3] * 14 / hy * 1.7, pos[k * 3 + 2] * 14 / hy * 1.7 + yn * 5)) * 0.45;
  const cr = (lum + (r - lum) * 0.88) * val;
  const cg = (lum + (g - lum) * 0.88) * val;
  const cb = (lum + (b - lum) * 0.88) * val;
  d[o] = Math.min(255, cr + (lum * 0.8 * val - cr) * dirt);
  d[o + 1] = Math.min(255, cg + (lum * 0.68 * val - cg) * dirt);
  d[o + 2] = Math.min(255, cb + (lum * 0.52 * val - cb) * dirt);
 }
 ctx.putImageData(px, 0, 0);
 const tex = new THREE.CanvasTexture(c);
 tex.flipY = flip;
 tex.colorSpace = m.map.colorSpace;
 tex.wrapS = m.map.wrapS;
 tex.wrapT = m.map.wrapT;
 tex.anisotropy = m.map.anisotropy;
 // normal map from the fold field plus a fine weave
 const nc = document.createElement('canvas');
 nc.width = W;
 nc.height = H;
 const nctx = nc.getContext('2d');
 const nd = nctx.createImageData(W, H);
 const S = 7;
 const hAt = (x, y) => {
  const xx = Math.min(W - 1, Math.max(0, x));
  const yy = Math.min(H - 1, Math.max(0, y));
  return hf[yy * W + xx] + 0.004 * Math.sin(xx * 1.9) * Math.sin(yy * 1.9);
 };
 for (let y = 0; y < H; y++) {
  for (let x = 0; x < W; x++) {
   const k = y * W + x;
   const o = k * 4;
   let nx = 0;
   let ny = 0;
   if (cov[k]) {
    nx = -(hAt(x + 1, y) - hAt(x - 1, y)) * 0.5 * S;
    // three.js normal maps are +Y = +v (OpenGL): ny = -dh/dv, and v runs against the canvas rows when flipY is on
    ny = -(hAt(x, y + 1) - hAt(x, y - 1)) * 0.5 * S * (flip ? -1 : 1);
   }
   const il = 1 / Math.hypot(nx, ny, 1);
   nd.data[o] = (nx * il * 0.5 + 0.5) * 255;
   nd.data[o + 1] = (ny * il * 0.5 + 0.5) * 255;
   nd.data[o + 2] = (il * 0.5 + 0.5) * 255;
   nd.data[o + 3] = 255;
  }
 }
 nctx.putImageData(nd, 0, 0);
 const nt = new THREE.CanvasTexture(nc);
 nt.flipY = flip;
 nt.wrapS = m.map.wrapS;
 nt.wrapT = m.map.wrapT;
 nt.anisotropy = m.map.anisotropy;
 // roughness (G channel): creases and hems matte, raised folds a touch smoother; skin and uncovered texels stay at the base value
 const rc = document.createElement('canvas');
 rc.width = W;
 rc.height = H;
 const rctx = rc.getContext('2d');
 const rd = rctx.createImageData(W, H);
 for (let k = 0; k < W * H; k++) {
  const v = cov[k] && hf[k] ? 255 * Math.min(1, 0.78 + 0.22 * (1 - Math.min(1, hf[k]))) : 255 * 0.85;
  rd.data[k * 4] = rd.data[k * 4 + 1] = rd.data[k * 4 + 2] = v;
  rd.data[k * 4 + 3] = 255;
 }
 rctx.putImageData(rd, 0, 0);
 const rt = new THREE.CanvasTexture(rc);
 rt.flipY = flip;
 rt.wrapS = m.map.wrapS;
 rt.wrapT = m.map.wrapT;
 m.roughnessMap = rt;
 m.map = tex;
 m.normalMap = nt;
 m.normalScale = new THREE.Vector2(1, 1);
 m.needsUpdate = true;
};
// meshes: the figure's meshes in rest pose (matrixWorld current); baked once per source material, as soon as its image has loaded
export const clothMat = (src, meshes = []) => {
 if (!CLOTH.has(src)) {
  /* vertexColors: the crowd figures carry their tint in the vertex colours (main.js tinted); a cool grey sheen at 0.3 lit the quilting ridges as pale stripes, so the fuzz is faint and warm */
  const m = new THREE.MeshPhysicalMaterial({ map: src.map, color: src.color, side: src.side, vertexColors: !!src.vertexColors });
  m.roughness = 1;
  m.metalness = 0;
  m.sheen = 0.14;
  m.sheenRoughness = 0.9;
  m.sheenColor = new THREE.Color('#a79c90');
  CLOTH.set(src, m);
  const mine = meshes.filter(o => o.material === src && o.geometry.attributes.uv);
  const img = src.map?.image;
  if (img && mine.length) {
   const go = () => bakeCloth(m, img, mine);
   if (img.complete === false) img.addEventListener('load', go, { once: true });
   else go();
  }
 }
 return CLOTH.get(src);
};
