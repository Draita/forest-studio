/* Macro river paint: the rivers drawn into the ground material itself, so they cannot float, tear or clip like a ribbon mesh.
   A field on the 5 m eroded grid (fine.js NF, FCELL), four half floats a cell, from the drawn lines (riverLine.js, g.rl: smooth, meandering, 3.6-30 m wide, the same lines the bed is carved along and
   the trees keep clear of): R the metres from the drawn edge (negative inside, clamped +-40), G the signed offset from the centre line (+ to the left of the flow), B the curvature x 100 (signed),
   A the braid share of the reach (wide river on flat ground). chunks.js groundNodes reads riverNodes(P): water 0..1 (open dark water: smooth, reflective), paint 0..1 (water or gravel bar: replaces
   the ground colour, no snow coat), ice (the grey-blue snow-covered shelf ice), col, nrm.
   What the channel shows: a shelf of snow-covered ice along both banks, thicker on the inside of bends, with a ragged edge; open dark water in the middle, broken by ice bridges along about a third
   of its length, and split by snow islands on the braided reaches; grey gravel bars, dusted with snow, on the inside of bends. The water is shallow brown-grey at the shelf and dark green-blue
   at the thalweg: no outline. All the noise sits behind the distance test, so ground away from a river pays one texture read. */
import * as THREE from 'three/webgpu';
import { Fn, If, texture, vec2, vec3, vec4, float, mix, uniform, mx_noise_float, mx_worley_noise_vec2, cameraPosition, cameraProjectionMatrix, screenSize, positionWorld, normalWorld, smoothstep } from 'three/tsl';
import { NF, FCELL } from './fine.js';
import { HALF } from './height.js';
import { macro, onMacro } from './world.js';
import { bakeField } from './riverLine.js';

const FAR = 40;
let tex = null;
const tl = uniform(1900);

const makeTex = () => {
 const t = new THREE.DataTexture(new Uint16Array(NF * NF * 4), NF, NF, THREE.RGBAFormat, THREE.HalfFloatType);
 t.minFilter = t.magFilter = THREE.LinearFilter;
 t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
 t.generateMipmaps = false;
 return t;
};

/* bake: every segment stamps the cells within its half width + FAR metres; the minimum of (distance to the segment - interpolated half width) wins, with its centre offset, curvature and braid */
export let bakeMs = 0;
const bake = () => {
 const g = macro.grid;
 if (!g?.rl) return;
 const t0 = performance.now();
 const H = THREE.DataUtils.toHalfFloat;
 const { d, o, kc, bd } = bakeField(g.rl, NF, FCELL, HALF, FAR);
 const out = tex.image.data, h40 = H(FAR);
 for (let c = 0; c < d.length; c++) {
  const far = d[c] >= FAR;
  out[c * 4] = far ? h40 : H(Math.max(-FAR, d[c]));
  out[c * 4 + 1] = far ? 0 : H(o[c]);
  out[c * 4 + 2] = far ? 0 : H(Math.max(-8, Math.min(8, kc[c])));
  out[c * 4 + 3] = far ? 0 : H(bd[c]);
 }
 tex.needsUpdate = true;
 bakeMs = performance.now() - t0;
 tl.value = (macro.world.treeline ?? 1800) + 100;
};
export const initRiverPaint = () => onMacro(() => {
 if (!(macro.S && macro.grid)) return;
 tex ??= makeTex();
 bake();
});

/* the pixel's size in metres at this distance (the vertical field of view over the drawing buffer): the water's octaves and the pebble bed fade out as they fall under it */
export const pixelM = d => d.div(cameraProjectionMatrix.element(1).y.mul(screenSize.y).mul(0.5));
const uvAt = (x, z) => vec2(x.add(HALF).div(FCELL).add(0.5).div(NF), z.add(HALF).div(FCELL).add(0.5).div(NF));

/* the river's geometry at P (macro coordinates), s the baked texel: noise n(size, y), the half width, the distance m in from the bank (wobbled), the shelf width and the bend (+ inside) */
const geom = (P, s) => {
 const n = (k, y) => mx_noise_float(vec3(P.x.div(k), y, P.z.div(k)));
 const hw = s.y.abs().sub(s.x).max(1.2); /* half width here */
 /* the banks wander: 40-100 m swings of a couple of metres, 5-15 m ragged edges, a broken rim; in metres in from the bank */
 const n97 = n(97, 3.1).toVar(), wob = n97.mul(2.4).add(n(41, 8.3).mul(1.5)).add(n(13, 5.7)).add(n(5, 1.9).mul(0.6)).add(n(1.7, 6.4).mul(0.3)),
  m = s.x.add(wob.mul(hw.div(12).min(1))).negate(),
  bend = s.z.div(1.5).clamp(-1, 1),
  sideIn = s.y.div(hw).clamp(-1, 1).mul(bend); /* + on the inside of a bend, - on the outside */
 /* the ice shelf: 15-75 % of the half width each side (the open lead swells and pinches over 40-100 m), thicker on the inside of bends where the water is slow */
 const shelf = hw.mul(float(0.34).add(sideIn.max(0).mul(0.16)).add(n(37, 2.2).mul(0.45)).add(n97.mul(0.35))).clamp(hw.mul(0.15).min(0.5), hw.mul(0.75));
 return { n, n97, hw, m, bend, sideIn, shelf };
};

/* the channel at P (macro coordinates), s the baked texel: (open water 0..1, shelf ice 0..1, depth 0..1 from the shelf's edge to the thalweg, gravel bar 0..1). pix: the pixel's size in metres here, pf: its footprint on this slope */
const channel = Fn(([P, s, pix, pf]) => {
 const o = vec4(0, 0, 0, 0).toVar();
 If(s.x.lessThan(pf.max(9)), () => {
  const { n, n97, hw, m, sideIn, shelf } = geom(P, s);
  /* ice and snow bridges close the water over about half of its length, in long closed reaches and short bridges; the braided reaches split it round snow islands. An octave under two pixels is left out */
  const oct = (k, y) => n(k, y).mul(smoothstep(0.5, 0.25, pf.div(k))),
   br = n(83, 11.3).add(n97.mul(0.6)).add(oct(29, 2.2).mul(0.25)).add(oct(11, 3.3).mul(0.18)).add(oct(4.5, 4.4).mul(0.12)).add(oct(2, 9.1).mul(0.05)), bw = pf.mul(0.006), /* a bridge's end is never sharper than a pixel */
   kb = smoothstep(3, 8, hw), /* narrow streams are bridged less */
   bb = smoothstep(0.35, 0.7, s.w),
   isl = n(31, 4.1).add(n(11, 6.2).mul(0.4)),
   island = bb.mul(smoothstep(0.25, 0.45, isl)).mul(smoothstep(0.75, 0.25, s.y.abs().div(hw)));
  /* the water's edge is crisp (about 15 cm, never under a pixel) and ragged at the scale of a hand: it was a 0.9 m blur */
  const ew = pix.mul(1.5).max(0.15),
   rag = n(0.55, 7.7).mul(0.1).add(n(0.17, 2.9).mul(0.05)).mul(smoothstep(0.3, 0.08, pix));
  const alt = smoothstep(tl.add(100), tl, P.y),
   /* the water's share of a pixel: near by the crisp edge above, from half a metre a pixel on the length of the open lead (2 (hw - shelf) wide) inside the footprint, so a stream thinner than a pixel is as dark as the part it
      fills and not one black line of even width */
   lead = m.sub(shelf), sat = v => v.div(pf.max(0.15)).add(0.5).clamp(0, 1),
   part = mix(smoothstep(ew.mul(-0.4), ew.mul(0.6), lead.add(rag)), sat(lead).sub(sat(lead.sub(hw.sub(shelf).mul(2)))), smoothstep(0.3, 0.8, pf)),
   water = part.mul(smoothstep(mix(float(0.22), float(0.05), kb).add(bw), mix(float(0.15), float(-0.02), kb).sub(bw), br)).mul(island.oneMinus()).mul(alt);
  /* gravel bars on the inside of bends, in lumps, dusted with snow */
  const lump = n(9, 7.7).mul(0.6).add(n(3.3, 1.3).mul(0.4)),
   dust = smoothstep(0.0, 0.5, n(2.1, 3.3).add(n(0.7, 5.5).mul(0.3))),
   bar = smoothstep(0.0, 0.4, sideIn).mul(smoothstep(-0.3, 0.2, lump)).mul(smoothstep(0.3, 1.5, m)).mul(smoothstep(3, 1.2, pf)).mul(water.oneMinus()).mul(island.oneMinus()).mul(dust.mul(0.7).oneMinus()).mul(alt);
  o.assign(vec4(water, mix(smoothstep(-0.6, 0.8, m), sat(m).sub(sat(m.sub(hw.mul(2)))), smoothstep(0.3, 0.8, pf)).mul(water.oneMinus()).mul(island.oneMinus()).mul(alt), smoothstep(shelf, hw, m), bar));
 });
 return o;
});
/* where the snow meets the water (only inside the edge zone, so only there it pays the bank noise again): x a thin crisp irregular ice rim on the snow side, y a thin wet dark line on the water side */
const edge = Fn(([P, s, c, pix]) => {
 const o = vec2(0, 0).toVar();
 If(c.x.greaterThan(0.002).and(c.x.lessThan(0.998)).and(pix.lessThan(0.6)), () => {
  const { n, m, shelf } = geom(P, s);
  const ew = pix.mul(1.5).max(0.15), e = m.sub(shelf).add(n(0.55, 7.7).mul(0.1).add(n(0.17, 2.9).mul(0.05)).mul(smoothstep(0.3, 0.08, pix))).div(ew); /* in edge widths: < 0 snow side, > 0 water */
  const rw = float(0.5).add(n(1.3, 4.2).mul(0.35)).add(n(0.4, 8.8).mul(0.25)).max(0.12).mul(0.1).max(pix.mul(1.1)).div(ew); /* the rim's width: 3-10 cm, irregular */
  const fade = smoothstep(0.6, 0.15, pix); /* sub-pixel at a distance: dropped, the shelf colour carries it */
  o.assign(vec2(smoothstep(rw.negate().sub(0.15), rw.negate(), e).mul(smoothstep(0.1, 0.0, e)).mul(fade), smoothstep(0.0, 0.2, e).mul(smoothstep(2.2, 0.6, e)).mul(fade)));
 });
 return o;
});
/* one size of stones: worley cells of size sz m, each a rounded dome (bright on top, falling off to its rim, a thin soft dark seam where two meet), fade 0..1 = resolved (a stone under a pixel is dropped).
   x: the shade (about 0.6..1.1, 1 = flat), y: a per-stone value for the colour */
const stones = Fn(([P, sz, fade]) => {
 const o = vec2(1, 0).toVar();
 If(fade.greaterThan(0.01), () => {
  const w = mx_worley_noise_vec2(P.xz.div(sz).add(sz.mul(37))), dome = float(1.1).sub(w.x.mul(w.x).mul(1.1)), seam = smoothstep(0.0, 0.18, w.y.sub(w.x)).mul(0.25).add(0.75);
  o.assign(vec2(mix(float(1), dome.mul(seam), fade), mx_noise_float(vec3(P.x.div(sz.mul(0.7)), 4.1, P.z.div(sz.mul(0.7)))).mul(fade)));
 });
 return o;
});
/* the surface colour: shallow pebble bed at the shelf, dark green-blue at the thalweg; gravel where a bar is. Stones of 3 to 30 cm in three mixed sizes, rounded, fading as they fall under a pixel; their contrast drops with the water over them */
const waterCol = Fn(([P, c, pix]) => {
 const o = vec3(0.05, 0.07, 0.085).toVar();
 If(c.x.greaterThan(0.001).or(c.w.greaterThan(0.001)), () => {
  const t = mx_noise_float(vec3(P.x.div(3.1), 2.7, P.z.div(3.1))),
   f1 = smoothstep(0.5, 0.12, pix.div(0.14)), /* the 14 cm pebbles are resolved */
   f2 = smoothstep(0.5, 0.12, pix.div(0.4));
  /* the worley noise only where its pebbles are still bigger than a pixel */
  const fs = smoothstep(0.5, 0.12, pix.div(0.05)), a = stones(P, float(0.05), fs), b = stones(P, float(0.12), f1), cc = stones(P, float(0.3), f2);
  /* contrast: full on dry gravel, less under water (the sky and the depth wash it out) */
  const k = float(1).sub(c.x.mul(0.45)).sub(c.z.mul(0.35)).max(0.2);
  const sh = a.x.pow(0.8).mul(b.x).mul(cc.x.pow(1.2)), tint = a.y.mul(0.4).add(b.y.mul(0.35)).add(cc.y.mul(0.25)), cell = float(1).sub(sh.mul(0.5));
  const peb = mix(float(1), sh.mul(tint.mul(0.2).add(1)), k),
   bed = mix(vec3(0.125, 0.105, 0.085), vec3(0.2, 0.18, 0.152), t.mul(0.5).add(0.5)).mul(peb),
   deep = vec3(0.034, 0.058, 0.068),
   wc = mix(bed, deep, smoothstep(0.0, 0.9, c.z.add(t.mul(0.15)))),
   gravel = mix(vec3(0.17, 0.162, 0.15), vec3(0.26, 0.25, 0.235), t.mul(0.5).add(0.5)).mul(mix(float(1), sh.mul(tint.mul(0.2).add(1)), k));
  o.assign(mix(gravel, wc, c.x.div(c.x.max(c.w).max(1e-3))));
 });
 return o;
});
/* the river's surface: three scales (about 1.2, 0.4 and 0.15 m) of ripples stretched across the flow, stronger in the fast middle and at bends, calm by the shelf. The flow runs along the isolines of the
   baked signed offset (G): its gradient comes from two more reads of the same texture, only inside the water. An octave that falls under about 1.5 pixels is faded out and its slope variance goes to the
   roughness instead, so distance gives a soft vertical smear in the mirror image and no sparkle. Returns (normal, roughness) */
const OCT = [[1.2, 0.08], [0.4, 0.065], [0.15, 0.05]];
const ripple = Fn(([P, s, c, pix]) => {
 const o = vec4(0, 1, 0, 0.05).toVar();
 If(c.x.greaterThan(0.001), () => {
  const rd = (x, z) => texture(tex, uvAt(x, z)).level(0).y;
  const gx = rd(P.x.add(FCELL), P.z).sub(s.y), gz = rd(P.x, P.z.add(FCELL)).sub(s.y), gl = vec2(gx, gz).length().max(1e-4);
  const a = vec2(gx, gz).div(gl), t = vec2(a.y.negate(), a.x); /* a across the flow, t along it */
  const u = P.x.mul(t.x).add(P.z.mul(t.y)), v = P.x.mul(a.x).add(P.z.mul(a.y));
  const k = mix(float(0.35), float(1), smoothstep(0.0, 0.8, c.z)).mul(float(1).add(s.z.div(1.5).clamp(-1, 1).abs().mul(0.6)));
  const su = float(0).toVar(), sv = float(0).toVar(), lost = float(0).toVar();
  OCT.forEach(([lam, amp], i) => {
   const f = smoothstep(1.5, 5, float(lam).div(pix)), A = k.mul(amp);
   lost.addAssign(f.oneMinus().mul(A.mul(A)));
   If(f.greaterThan(0.01), () => {
    const q = vec3(u.div(lam), 3.7 * i + 0.3, v.div(lam * 3)), h = mx_noise_float(q), e = 0.06;
    su.addAssign(mx_noise_float(q.add(vec3(e, 0, 0))).sub(h).div(e).mul(A).mul(f));
    sv.addAssign(mx_noise_float(q.add(vec3(0, 0, e))).sub(h).div(e).mul(A).mul(f).div(3));
   });
  });
  o.assign(vec4(vec3(su.mul(t.x).add(sv.mul(a.x)).negate(), 1, su.mul(t.y).add(sv.mul(a.y)).negate()).normalize(), lost.mul(6).min(0.3).add(0.05)));
 });
 return o;
});
/* P: the position in macro coordinates (world + wx, wz), tx: the texel of a bake from above in m (the path tracer's maps: its flat camera has no pixel size of its own). Returns { water, paint, ice, col, nrm, rough } (see the top) */
export const riverNodes = (P, tx) => {
 tex ??= makeTex();
 const s = texture(tex, uvAt(P.x, P.z)), eye = cameraPosition.sub(positionWorld), pix = tx ? float(tx) : pixelM(eye.length()),
  pf = tx ? pix : pix.div(normalWorld.dot(eye.normalize()).max(0.15).sqrt()), /* the slope stretches it one way only: the mean of the two sides */
  c0 = channel(P, s, pix, pf).toVar();
 /* gravel lies only on nearly flat ground by the water: the bar fades out over the slope of the ground under it (normal y 0.90 to 0.965, 26 to 15 degrees) */
 const c = vec4(c0.xyz, c0.w.mul(smoothstep(0.9, 0.965, normalWorld.y))).toVar(); /* not an assign: this runs outside an Fn, where it is dropped */
 const ed = edge(P, s, c, pix).toVar(), r = ripple(P, s, c, pix).toVar();
 const base = waterCol(P, c, pix), rimCol = vec3(0.8, 0.88, 0.96);
 /* the rim is ice on the snow side (paints over the ground), the wet line darkens the water at its edge */
 const col = mix(base.mul(float(1).sub(ed.y.mul(0.55))), rimCol, ed.x.mul(c.x.oneMinus()));
 return { water: c.x, paint: c.x.max(c.w.mul(0.9)).max(ed.x), ice: c.y, col, nrm: r.xyz, rough: r.w };
};
