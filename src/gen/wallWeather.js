/*
 * wallWeather.js - TSL weathering + masonry for the building wall materials (propmats.js propMesh keys plaster / brick / concrete / cpanel / stone). Numbers: wallWeather.json.
 * World-space on top of the scan albedo and the vertex colours: area drift, rain run-off streaks under every ledge line, a damp / dirty / salty / spalled foot band, a render detail normal, and a procedural
 * coursed ashlar (recessed lime joints, narrow per-stone tone) for 'stone'. y = mesh local y (metres above the building base), u = metres along the wall from the geometry normal.
 * Raster only (the path tracer reads the plain maps). Every constant goes through float() so no NaN / Infinity reaches the WGSL; no If / toVar outside Fn.
 */
import { float, vec3, vec4, positionWorld, positionLocal, positionView, normalWorldGeometry, materialColor, materialNormal, mx_noise_float, floor, fract, sin, abs, mix, smoothstep, fwidth, max, min, pow, texture } from 'three/tsl';

const f = v => float(v);
const c3 = a => vec3(f(a[0]), f(a[1]), f(a[2]));
const h1 = x => fract(sin(x.mul(12.9898).add(78.233)).mul(43758.5453));
const h2 = (a, b) => fract(sin(a.mul(127.1).add(b.mul(311.7))).mul(43758.5453));
const n11 = (x, y, z) => mx_noise_float(vec3(x, y, z));
const n01 = (x, y, z) => n11(x, y, z).mul(0.5).add(0.5);

/* Mikkelsen bump in true units: h in metres (any node), N = view normal to perturb */
const bumpN = (h, N) => {
 const sx = positionView.dFdx();
 const sy = positionView.dFdy();
 const R1 = sy.cross(N);
 const R2 = N.cross(sx);
 const det = sx.dot(R1);
 return det.abs().mul(N).sub(det.sign().mul(h.dFdx().mul(R1).add(h.dFdy().mul(R2)))).normalize();
};

export function wallWeather(key, W, map) {
 const K = W.kinds[key];
 if (!W.enabled || !K) return null;
 const p = positionWorld;
 const y = positionLocal.y;
 const n = normalWorldGeometry;
 const vert = f(1).sub(smoothstep(f(W.vert[0]), f(W.vert[1]), abs(n.y)));
 const u = p.x.mul(n.z.negate()).add(p.z.mul(n.x));
 const px = max(fwidth(u), fwidth(y));
 const fadeB = f(1).sub(smoothstep(f(W.bump.fadeLo), f(W.bump.fadeHi), px));
 const D = W.damp;
 const S = W.streak;
 const dr = W.drift;
 /* damp band top with a ragged edge (also the base of the salt marks) */
 const top = f(D.h).add(n11(u.mul(D.scale), y.mul(0.4), f(1.7)).mul(D.rag));
 const spallN = n01(u.mul(D.spallScale), y.mul(D.spallScale * 1.3), f(8.3));
 const zone = f(1).sub(smoothstep(f(0.25), f(0.95), y));
 const spall = smoothstep(f(D.spall), f(D.spall + 0.06), spallN).mul(zone).mul(f(K.spall));
 /* ---- colour ---- */
 const colorFor = base => {
  let c = base;
  /* area drift + repair patches */
  const d1 = n11(p.x.mul(dr.scale), p.y.mul(dr.scale), p.z.mul(dr.scale));
  const d2 = n11(p.x.mul(dr.scale), p.y.mul(dr.scale), p.z.mul(dr.scale).add(40));
  const pt = n11(p.x.mul(dr.patchScale), p.y.mul(dr.patchScale * 1.6), p.z.mul(dr.patchScale).add(21));
  const dk = f(K.drift);
  c = c.mul(f(1).add(d1.mul(dr.val).mul(dk))).mul(f(1).add(pt.mul(dr.patch).mul(dk)));
  c = c.mul(vec3(f(1).add(d2.mul(dr.hue[0]).mul(dk)), f(1).add(d2.mul(dr.hue[1]).mul(dk)), f(1).add(d2.mul(dr.hue[2]).mul(dk))));
  /* run-off streaks under ledge lines */
  const sN = n01(u.mul(S.u), y.mul(S.y), f(7.3));
  const sM = smoothstep(f(S.thr), f(S.thr + S.soft), sN);
  const lenN = n01(u.mul(0.9), y.mul(0.35), f(13.1)).mul(0.6).add(0.4);
  const ph = fract(y.sub(S.ledge).div(S.storey));
  const st = sM.mul(pow(f(1).sub(ph), f(S.fall))).mul(lenN).mul(f(K.streak)).clamp(0, 1);
  c = c.mul(mix(f(1), c3(S.tint), st)).mul(f(1).sub(st.mul(S.k)));
  /* damp band (ragged top), road-spray dirt at the very foot */
  const band = f(1).sub(smoothstep(top.sub(0.14), top.add(0.04), y)).mul(f(K.damp));
  c = c.mul(mix(f(1), c3(D.tint).mul(f(1).sub(D.k)), band));
  const dirt = f(1).sub(smoothstep(f(0), f(D.dirtH), y.add(n11(u.mul(5), y.mul(8), f(2.2)).mul(0.04)))).mul(f(0.55).add(n01(u.mul(3.1), y.mul(5), f(4.4)).mul(0.9))).mul(f(K.damp));
  c = c.mul(mix(f(1), c3(D.dirtTint).mul(f(1).sub(D.dirt)), dirt.clamp(0, 1)));
  /* efflorescence above the damp edge */
  const saltN = smoothstep(f(D.saltThr), f(D.saltThr + 0.15), n01(u.mul(D.saltScale), y.mul(2.2), f(5.5)));
  const salt = saltN.mul(smoothstep(top.sub(0.1), top.add(0.1), y)).mul(f(1).sub(smoothstep(top.add(0.2), top.add(0.9), y))).mul(f(D.salt * K.salt)).clamp(0, 1);
  c = mix(c, c.mul(0.5).add(vec3(0.42, 0.42, 0.4)), salt);
  /* missing render: exposed brick */
  c = mix(c, c3(D.brick).mul(f(0.8).add(n01(u.mul(14), y.mul(26), f(6)).mul(0.5))), spall);
  return c;
 };
 /* ---- ashlar ---- */
 const A = W.ashlar;
 let ash = null;
 if (key === 'stone') {
  const row = floor(y.div(A.course));
  const ryv = fract(y.div(A.course));
  const rowSeed = row.add(f(0.5));
  /* per-course height wobble is folded into the joint line position (cheap): the joint sits at ryv = 0 shifted by the course hash */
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
  const grain = f(1).add(n11(u.mul(A.grain), y.mul(A.grain), f(3.3)).mul(A.grainAmp)).mul(f(1).add(n11(u.mul(A.grain * 3.7), y.mul(A.grain * 3.7), f(9.1)).mul(A.grainAmp * 0.6)));
  const pil = f(1).sub(abs(cx.sub(0.5)).mul(2).pow(2)).mul(f(1).sub(abs(ryv.sub(0.5)).mul(2).pow(2)));
  const hgt = pil.mul(A.pillow).sub(jm.mul(A.recess));
  /* joint ao: the recess edge shades the stone a little */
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
    const masonry = mix(stone, mortar, ash.jm).mul(ash.ao);
    base = mix(base, masonry, vert);
   }
   return vec4(mix(base, colorFor(base), vert), materialColor.a);
  })(),
  normalNode: (() => {
   let h = f(0);
   if (K.bump) {
    const B = W.bump;
    const crackN = f(1).sub(smoothstep(f(0), f(B.crackW), abs(n11(u.mul(B.crack), y.mul(B.crack), f(3.1))))).mul(smoothstep(f(0.3), f(0.5), n01(u.mul(0.35), y.mul(0.35), f(17.2))));
    h = n11(u.mul(B.coarse), y.mul(B.coarse), f(1.3)).mul(B.coarseAmp).add(n11(u.mul(B.fine), y.mul(B.fine), f(2.9)).mul(B.fineAmp)).sub(crackN.mul(B.crackDepth)).mul(f(K.bump));
    h = h.sub(spall.mul(D.spallDepth));
   }
   if (ash) h = h.add(ash.hgt);
   if (!K.bump && !ash) return null;
   return bumpN(h.mul(fadeB).mul(vert), materialNormal);
  })()
 };
}
