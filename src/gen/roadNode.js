/*
 * roadNode.js - TSL colour + roughness nodes of the wet asphalt (propmats.js propMesh, key 'asphalt'): wheel tracks, puddles, salt-dried patches and a wet slush band along the kerb.
 * Numbers: streetKit.json road.wet. Lane layout rides the ribbon (gen/streets.js): uv.y = signed lateral offset (m), uv1.x = carriageway half width, uv1.y = 1 on junction patches (no lanes, only noise).
 * Raster only: the path tracer reads the baked plain roughness / colour (paving.json asphalt). Every constant goes through float() so no NaN / Infinity reaches the WGSL.
 */
import { float, vec3, vec4, uv, abs, exp, max, mix, smoothstep, positionWorld, materialColor, materialRoughness, mx_noise_float, bumpMap, positionView, vertexColor } from 'three/tsl';

export function wetRoad(W) {
 const f = v => float(v);
 const c3 = a => vec3(f(a[0]), f(a[1]), f(a[2]));
 const n01 = (p, sc, off) => mx_noise_float(vec3(p.x, p.y.mul(0.37), p.z).mul(f(sc)).add(f(off))).mul(0.5).add(0.5).clamp(0, 1);
 const p = positionWorld;
 const o = uv().y;
 const hw = uv(1).x;
 const lay = f(1).sub(uv(1).y).clamp(0, 1);
 const a = abs(o);
 const lane = hw.mul(0.5);
 const g2 = (d, w) => exp(d.div(f(w)).mul(d.div(f(w))).negate());
 const tb = mx_noise_float(vec3(uv().x.mul(f(W.track.along)), o.mul(f(W.track.across)), f(3.7))).mul(0.5).add(0.5);
 const brk = f(1).sub(f(W.track.broken)).add(smoothstep(f(W.track.lo), f(W.track.hi), tb).mul(f(W.track.broken)));
 const track0 = max(g2(a.sub(lane.sub(f(W.track.off))), W.track.w), g2(a.sub(lane.add(f(W.track.off))), W.track.w)).mul(lay);
 const track = track0.mul(brk);
 const kerbD = max(hw.sub(a), 0);
 const kerb = f(1).sub(smoothstep(f(0), f(W.kerb.band), kerbD)).mul(lay);
 const centre = g2(a, W.dry.centreW).mul(lay);
 const between = f(1).sub(track).mul(f(1).sub(kerb)).mul(lay);
 /* puddles: the blobby world noise broken up by a lane-stretched fine noise (long thin patches along travel, not round mirrors) */
 const PF = W.puddle.fine;
 const nS = mx_noise_float(vec3(uv().x.mul(f(PF.along)), o.mul(f(PF.across)), f(19.1))).mul(0.5).add(0.5);
 const nP = n01(p, W.puddle.scale, 11.3).mul(f(1 - PF.mix)).add(nS.mul(f(PF.mix)));
 const nD = n01(p, W.dry.scale, 37.1);
 const nK = n01(p, W.kerb.scale, 5.7);
 const nG = n01(p, W.grain.scale, 71.9);
 const dry = smoothstep(f(W.dry.thresh - W.dry.soft), f(W.dry.thresh + W.dry.soft), nD.add(between.mul(W.dry.between)).add(centre.mul(W.dry.centre)).sub(track.mul(0.4)));
 const pud = smoothstep(f(W.puddle.thresh - W.puddle.soft), f(W.puddle.thresh + W.puddle.soft), nP.add(track.mul(W.puddle.trackBias)).add(kerb.mul(W.puddle.kerbBias))).mul(f(1).sub(dry));
 const kmask = kerb.mul(smoothstep(f(0.25), f(0.6), nK)).mul(f(W.kerb.mix));
 const rough = (() => {
  let r = W.base == null ? materialRoughness : f(W.base); /* base: roughness of the wet asphalt between the tracks (the baked plain value is the tracer's) */
  r = mix(r, f(W.track.rough), track.mul(f(W.track.mix)));
  r = mix(r, f(W.dry.rough), dry);
  r = mix(r, f(W.kerb.rough), kmask);
  r = r.add(nG.sub(0.5).mul(f(W.grain.amp)));
  r = mix(r, f(W.puddle.rough), pud);
  return max(r, f(W.min)).clamp(0, 1);
 })();
 const D = W.detail;
 const near = f(1).sub(smoothstep(f(D.fadeA), f(D.fadeB), positionView.z.negate()));
 const nA = n01(p, D.grain, 3.1);
 const cn = mx_noise_float(vec3(p.x, p.y.mul(0.2), p.z).mul(f(D.crackScale)).add(f(41.7)));
 const crack = f(1).sub(smoothstep(f(0), f(D.crackW), abs(cn))).mul(smoothstep(f(D.crackLo), f(D.crackHi), nD)).mul(near);
 const col = (() => {
  let c = materialColor.rgb;
  c = c.mul(mix(f(1), f(W.track.dark), track));
  c = mix(c, c.add(c3(W.dry.salt)), dry.mul(f(W.dry.mix)));
  c = mix(c, c3(W.kerb.colour), kmask);
  const MT = W.puddle.mottle;
  const m1 = n01(p, MT.scale, 53.3).sub(0.5).mul(f(MT.amp)).add(1);
  const m2 = n01(p, MT.scale2, 59.9);
  c = c.mul(m1).mul(m2.sub(0.5).mul(f(MT.amp2)).add(1));
  c = mix(c, c.add(0.25), smoothstep(f(MT.dust), f(MT.dust + 0.12), n01(p, MT.scale2 * 2.3, 61.7)).mul(f(MT.dustMix)).mul(f(1).sub(pud)));
  c = c.mul(mix(f(1), f(W.puddle.dark), pud));
  /* aggregate speckle (light / dark stones) and sealed cracks (tar lines) at close range, faded out with distance */
  c = c.mul(f(1).add(nA.sub(0.5).mul(f(D.speck))));
  c = c.mul(f(1).sub(crack.mul(f(D.crackDark))));
  return c;
 })();
 /* wetness 0..1 of the glossy share for the lamp streak (gen/snowSurface.js wetStreak, paving.json snowLook.wetStreak.roughWet / roughSpan) */
 /* normal detail: aggregate grain + cracks as a bump on the geometry normal (replaces the baked normal map, whose grain is too faint at 2-5 m) */
 const hgt = nA.mul(f(D.bump)).sub(crack.mul(f(D.crackDepth))).mul(near);
 return { colorNode: vec4(col, materialColor.a), roughnessNode: rough, wetNode: rough, normalNode: bumpMap(hgt, f(1)) };
}

/* fragment wear of the painted marks (road.markWear): colour multiplier on the vertex colour. Paint stays flat and bright; wear = small chips where the bare asphalt shows through (chip noise at chipScale per m above chipLo..chipHi, clustered where a broad noise (scale per m) passes wearLo..wearHi, shown as chipMul x the paint) plus a faint broad fade (wear) and a fine speckle */
export function markWear(M) {
 const f = v => float(v);
 const p = positionWorld;
 const n = (sc, off) => mx_noise_float(vec3(p.x, p.y.mul(0.37), p.z).mul(f(sc)).add(f(off))).mul(0.5).add(0.5);
 const a = n(M.scale, 5.1);
 const broad = smoothstep(f(M.wearLo), f(M.wearHi), a);
 const chip = smoothstep(f(M.chipLo), f(M.chipHi), n(M.chipScale, 31.1)).mul(broad);
 const mulc = f(1).sub(broad.mul(f(M.wear))).mul(mix(f(1), f(M.chipMul), chip));
 return vec4(mulc, mulc, mulc, 1);
}

/* carriageway snow cover look (road.roadSnow.edgeNoise + grit; the 'rwet' mesh covers the asphalt in most lanes). uv1.y = cover factor per vertex. The cover stays opaque: where the factor falls below lo + amp x noise the colour goes to dark wet asphalt (asph, with its own speckle aspeck) through a soft ramp (sharp) with a grey slush rim (rimCol, rim), never a cut-out. Packed snow stays bright and smooth: speckle and darkening only where the vertex colour is dark (the ruts: lum between rutLo and rutHi), broad patches low-contrast (patch / patchAmp). Bump on the geometry normal faded with view distance (fadeA..fadeB). Returns { colorNode (multiplier on the vertex colour), normalNode } */
export function coverLook(E, G) {
 const f = v => float(v);
 const c3 = a => vec3(f(a[0]), f(a[1]), f(a[2]));
 const p = positionWorld;
 const n = (sc, off) => mx_noise_float(vec3(p.x, p.y.mul(0.37), p.z).mul(f(sc)).add(f(off))).mul(0.5).add(0.5);
 const nn = n(E.scale, 17.3).mul(f(1 - E.mix2)).add(n(E.scale2, 23.9).mul(f(E.mix2)));
 const k = uv(1).y.sub(f(E.lo).add(nn.mul(f(E.amp)))).mul(f(E.sharp)).add(0.5).clamp(0, 1);
 const vc = vertexColor().rgb.max(0.04);
 const lum = vc.x.add(vc.y).add(vc.z).div(3);
 const rut = f(1).sub(smoothstep(f(G.rutLo), f(G.rutHi), lum));
 const near = f(1).sub(smoothstep(f(G.fadeA), f(G.fadeB), positionView.z.negate()));
 const g = n(G.grain, 3.1);
 const snow = f(1).add(g.sub(0.5).mul(f(G.speck)).mul(near).mul(rut));
 const asph = c3(G.asph).div(vc).mul(f(1).add(g.sub(0.5).mul(f(G.aspeck)).mul(near)));
 const rim = k.mul(f(1).sub(k)).mul(4).mul(f(G.rim));
 const col = mix(mix(asph, vec3(snow, snow, snow), k), c3(G.rimCol).div(vc), rim);
 const h = g.mul(f(G.bump)).mul(near).mul(rut.add(f(1).sub(k)).clamp(0, 1));
 return { colorNode: vec4(col, 1), normalNode: bumpMap(h, f(1)) };
}
