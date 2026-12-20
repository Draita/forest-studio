/*
 * wallWeather.js - TSL weathering + masonry for the building wall materials (propmats.js propMesh keys plaster / brick / concrete / cpanel / stone). Numbers: wallWeather.json.
 * World-space on top of the scan albedo and the vertex colours: area drift, rain run-off streaks under every ledge line, a damp / dirty / salty / spalled foot band, a render detail normal, and a procedural
 * coursed ashlar (recessed lime joints, narrow per-stone tone) for 'stone'. y = mesh local y (metres above the building base), u = metres along the wall from the geometry normal.
 * Raster only (the path tracer reads the plain maps). Every constant goes through float() so no NaN / Infinity reaches the WGSL; no If / toVar outside Fn.
 */
import * as THREE from 'three/webgpu';
import { createNoise4D } from 'simplex-noise';
import { float, vec2, vec3, vec4, positionWorld, positionLocal, positionView, normalWorldGeometry, materialColor, materialNormal, attribute, floor, fract, sin, abs, mix, smoothstep, fwidth, max, min, pow, texture } from 'three/tsl';
import { mul } from '../lib/util.js';

const f = v => float(v);
const c3 = a => vec3(f(a[0]), f(a[1]), f(a[2]));
const h1 = x => fract(sin(x.mul(12.9898).add(78.233)).mul(43758.5453));
const h2 = (a, b) => fract(sin(a.mul(127.1).add(b.mul(311.7))).mul(43758.5453));

/* one tiling 256^2 RGBA8 fbm noise (4 decorrelated channels, 16 features across the tile): every noise of the shader is a lookup in it, at its own scale */
let NT;
const noiseTex = () =>
 (NT ??= (() => {
  const N = 256;
  const n4 = createNoise4D(mul(917));
  const d = new Uint8Array(N * N * 4);
  const R = 16 / 6.2832;
  for (let j = 0; j < N; j++)
   for (let i = 0; i < N; i++) {
    const a = (i / N) * 6.2832;
    const b = (j / N) * 6.2832;
    for (let c = 0; c < 4; c++) {
     const o = c * 7.7;
     const v = 0.65 * n4(Math.cos(a) * R + o, Math.sin(a) * R, Math.cos(b) * R, Math.sin(b) * R + o) + 0.35 * n4(Math.cos(a) * R * 2 + o, Math.sin(a) * R * 2, Math.cos(b) * R * 2, Math.sin(b) * R * 2 + o);
     d[(j * N + i) * 4 + c] = Math.max(0, Math.min(255, Math.round((v * 0.5 + 0.5) * 255)));
    }
   }
  const t = new THREE.DataTexture(d, N, N, THREE.RGBAFormat);
  Object.assign(t, { wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, magFilter: THREE.LinearFilter, minFilter: THREE.LinearMipmapLinearFilter, generateMipmaps: true, colorSpace: THREE.NoColorSpace, anisotropy: 4, needsUpdate: true });
  return t;
 })());
/* lookup at wall coords (x, y) with fx / fy features per metre; returns vec4 0..1 */
const T = (x, y, fx, fy = fx) => texture(noiseTex(), vec2(x.mul(fx / 16), y.mul(fy / 16)));
const sg = v => v.mul(2).sub(1);

/* Mikkelsen bump in true units: h in metres (any node), N = view normal to perturb */
const bumpN = (h, N) => {
 const sx = positionView.dFdx();
 const sy = positionView.dFdy();
 const R1 = sy.cross(N);
 const R2 = N.cross(sx);
 const det = sx.dot(R1);
 return det.abs().mul(N).sub(det.sign().mul(h.dFdx().mul(R1).add(h.dFdy().mul(R2)))).normalize();
};

export function wallWeather(key, W, map, hasGy) {
 const K = W.kinds[key];
 if (!W.enabled || !K) return null;
 const p = positionWorld;
 const y = positionLocal.y;
 /* ground-relative height: the building's per-vertex ground (attribute gy, bgeo) when the geometry has it, else mesh-local y */
 const yg = hasGy ? y.sub(attribute('gy', 'float')) : y;
 const n = normalWorldGeometry;
 const vert = f(1).sub(smoothstep(f(W.vert[0]), f(W.vert[1]), abs(n.y)));
 const u = p.x.mul(n.z.negate()).add(p.z.mul(n.x));
 const px = max(fwidth(u), fwidth(y));
 const fadeB = f(1).sub(smoothstep(f(W.bump.fadeLo), f(W.bump.fadeHi), px));
 const D = W.damp;
 const S = W.streak;
 const dr = W.drift;
 /* the six lookups (budget): S1 drift, S2 patches, S3 streaks, S4 foot (ragged top, dirt, salt, spall), S5 + S6 bump / ashlar grain */
 const S1 = T(u, y, dr.scale);
 const S2 = T(u, y.mul(1.6), dr.patchScale);
 const S3 = T(u, y, S.u, S.y);
 const S4 = T(u, yg, D.scale);
 const top = f(D.h).add(sg(S4.r).mul(D.rag));
 const zone = f(1).sub(smoothstep(f(0.25), f(0.95), yg));
 const spall = smoothstep(f(D.spall), f(D.spall + 0.06), S4.a).mul(zone).mul(f(K.spall));
 const colorFor = base => {
  let c = base;
  const dk = f(K.drift);
  c = c.mul(f(1).add(sg(S1.r).mul(dr.val).mul(dk))).mul(f(1).add(sg(S2.r).mul(dr.patch).mul(dk)));
  const d2 = sg(S1.g);
  c = c.mul(vec3(f(1).add(d2.mul(dr.hue[0]).mul(dk)), f(1).add(d2.mul(dr.hue[1]).mul(dk)), f(1).add(d2.mul(dr.hue[2]).mul(dk))));
  /* run-off streaks under ledge lines (faint: the vertex colours already darken under every real window) */
  const sM = smoothstep(f(S.thr), f(S.thr + S.soft), S3.r);
  const lenN = S3.g.mul(0.6).add(0.4);
  const ph = fract(y.sub(S.ledge).div(S.storey));
  const st = sM.mul(pow(f(1).sub(ph), f(S.fall))).mul(lenN).mul(f(K.streak)).clamp(0, 1);
  c = c.mul(mix(f(1), c3(S.tint), st)).mul(f(1).sub(st.mul(S.k)));
  /* damp band (ragged top), road-spray dirt at the very foot, ground-relative */
  const band = f(1).sub(smoothstep(top.sub(0.14), top.add(0.04), yg)).mul(f(K.damp));
  c = c.mul(mix(f(1), c3(D.tint).mul(f(1).sub(D.k)), band));
  const dirt = f(1).sub(smoothstep(f(0), f(D.dirtH), yg.add(sg(S4.g).mul(0.04)))).mul(f(0.55).add(S4.g.mul(0.9))).mul(f(K.damp));
  c = c.mul(mix(f(1), c3(D.dirtTint).mul(f(1).sub(D.dirt)), dirt.clamp(0, 1)));
  /* efflorescence above the damp edge */
  const saltN = smoothstep(f(D.saltThr), f(D.saltThr + 0.15), S4.b);
  const salt = saltN.mul(smoothstep(top.sub(0.1), top.add(0.1), yg)).mul(f(1).sub(smoothstep(top.add(0.2), top.add(0.9), yg))).mul(f(D.salt * K.salt)).clamp(0, 1);
  c = mix(c, c.mul(0.5).add(vec3(0.42, 0.42, 0.4)), salt);
  /* missing render: exposed brick */
  c = mix(c, c3(D.brick).mul(f(0.8).add(S4.g.mul(0.5))), spall);
  return c;
 };
 const A = W.ashlar;
 let ash = null;
 const S5 = T(u, y, key === 'stone' ? A.grain : W.bump.coarse);
 const S6 = T(u, y, key === 'stone' ? A.grain * 3.7 : W.bump.fine);
 if (key === 'stone') {
  const row = floor(y.div(A.course));
  const ryv = fract(y.div(A.course));
  const rowSeed = row.add(f(0.5));
  const Lr = mix(f(A.len[0]), f(A.len[1]), h1(rowSeed.mul(1.7)));
  const uu = u.add(h1(rowSeed.mul(3.3)).mul(A.len[1] * 3));
  const cell = floor(uu.div(Lr));
  const cx = fract(uu.div(Lr));
  const dX = min(cx, f(1).sub(cx)).mul(Lr);
  const dY = min(ryv, f(1).sub(ryv)).mul(A.course);
  const d = min(dX, dY);
  const half = f(A.joint * 0.5);
  const jm = f(1).sub(smoothstep(half.sub(px.mul(0.7)), half.add(px.mul(0.7)).add(0.0005), d));
  const hs = h2(cell, rowSeed);
  const tone = f(1).add(hs.sub(0.5).mul(2 * A.tone));
  const hue = hs.sub(0.5).mul(2 * A.hue);
  const grain = f(1).add(sg(S5.r).mul(A.grainAmp)).mul(f(1).add(sg(S6.g).mul(A.grainAmp * 0.6)));
  const pil = f(1).sub(abs(cx.sub(0.5)).mul(2).pow(2)).mul(f(1).sub(abs(ryv.sub(0.5)).mul(2).pow(2)));
  const hgt = pil.mul(A.pillow).sub(jm.mul(A.recess));
  const ao = f(1).sub(f(1).sub(smoothstep(half, half.add(0.03), d)).mul(A.ao));
  ash = { jm, tone: tone.mul(grain).mul(vec3(f(1).add(hue), f(1), f(1).sub(hue))), ao, hgt };
 }
 return {
  colorNode: (() => {
   let base = materialColor.rgb;
   if (ash) {
    const sc = texture(map).level(f(A.lod)).rgb;
    const stone = mix(sc, base, f(A.fine)).mul(ash.tone);
    const mortar = mix(sc, base, f(A.fine)).mul(A.mortar);
    base = mix(base, mix(stone, mortar, ash.jm).mul(ash.ao), vert);
   }
   return vec4(mix(base, colorFor(base), vert), materialColor.a);
  })(),
  normalNode: (() => {
   let h = f(0);
   if (K.bump) {
    const B = W.bump;
    const crack = f(1).sub(smoothstep(f(0), f(B.crackW), abs(sg(S5.b)))).mul(smoothstep(f(0.6), f(0.7), S2.g));
    h = sg(S5.r).mul(B.coarseAmp).add(sg(S6.r).mul(B.fineAmp)).sub(crack.mul(B.crackDepth)).mul(f(K.bump));
    h = h.sub(spall.mul(D.spallDepth));
   }
   if (ash) h = h.add(ash.hgt);
   if (!K.bump && !ash) return null;
   return bumpN(h.mul(fadeB).mul(vert), materialNormal);
  })()
 };
}
