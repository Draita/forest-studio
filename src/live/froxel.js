// Froxel volumetric fog for the Live preview (replaces scene.fogNode haze while Live is on).
// After Wronski, "Volumetric Fog: Unified Compute Shader-Based Solution to Atmospheric Scattering" (Assassin's Creed 4, SIGGRAPH 2014),
// with the analytic slice integral of Hillaire 2015 / 2020 (Frostbite, energy conserving), the multi-scatter octave approximation of
// Wrenninge 2010 (a = b = c = 0.5), and the TSL compute + Storage3DTexture usage.
// Grid 240x135x96, exponential depth slices 0.5..300 m. Pass 1: per-froxel density (the fog.js height falloff, as fogOD) + in-scatter
// (sun x shadow map x dual-lobe HG, plus sky ambient), jittered inside the slice per frame and blended 0.9 with the reprojected previous froxel.
// Pass 2: front-to-back integration along z -> (inscatter rgb, transmittance a). apply() = colour * T + inscatter at the pixel's depth.
//
// CALLER: the editor haze is scene.fogNode (fog.js). Live passes set FOGE.value = 0 (editor haze off for that pass), other panes 1. Never apply both: haze would count twice.
// On Live exit fx.dispose(); on a restart fx.reset() drops the history.
// Per frame before rp.render(): fx.update(cam). In the chain: c = fx.apply(c) (pass the raw depth sample as depthNode at creation or as 2nd arg).
import * as THREE from 'three/webgpu';
import { Fn, If, uniformArray, float, vec2, vec3, vec4, ivec2, uvec3, uniform, instanceIndex, textureStore, texture, texture3D, texture3DLevel, hash, fract, exp, log, max, mix, dot, normalize, pow, Loop, select, screenUV, perspectiveDepthToViewZ, renderGroup } from 'three/tsl';
import { FB0, FTOP, FKK, FOGD, FOGC, FARK, FPK, fogVols } from '../fog.js';
import { valleyOff, cloudCover, cloudBand, cloudBounds, cloudVo, FVK, FVO, FVW, CLD, CLY } from '../macro/atmos.js';
import { S } from '../state.js';
import { envK } from '../skyBalance.js';
import LQ from './quality.json' with { type: 'json' }; /* fxt: Live fog handle start values */

/* diffuse sky light that reaches a point under a fog layer of vertical optical depth tau: two-stream transmission of a conservative scatterer, 1 / (1 + 3/4 (1 - g) tau) (Eddington; Hillaire's multi-scatter fog sees the same fall-off). FXT.k scales the exponent (console handle) */
/* Live fog handles (console: fs.lqDbg().FXT). k = 1 is the two-stream law itself: the old 8x dimmed the fog below the snow it hides, so every horizon and far ridge showed as a line (the tracer has none).
 a = .75: the ambient in-scatter took the full sky radiance from every direction; under an overcast layer the lower half is snow (albedo ~.8) and the sky's horizon is darker than its zenith, so the mean is about 3/4 of it (matches the tracer within ~5/255 on Fog Grove and Hill Line).
 kc / L: extra dimming of the analytic fog colour and a global fog light scale, both neutral; s: sun in-scatter scale; sky: sky pixels fogged too */
export const FXT = { ...LQ.fxt }; /* tf: the fog-on tail past the grid (FAR). 1: far hills fade to the fog colour; 0 left them at the grid's last slice, a dark band that flickered with the TRAA jitter */
/* the sky ambient's share: a under fog (an overcast layer: snow below, the horizon darker than the zenith), ac in clear air (fog off: a clear sky brightens toward the horizon, so the haze along low rays takes more of it) */
export const fxA = () => (S.fog.on ? FXT.a : FXT.ac);
/* the tracer's fog slab is thinner than the editor haze when valley pockets are on (fog.js applyFog: slab 0.3 vs editor 0.65 (FPK) of the full density; the pockets add the rest locally), so Live scales the editor's extinction by the same ratio */
export const fogDk = () => (FARK.value && !S.fog.on ? 0 : (S.fog.on && S.fog.pockets ? FPK : 1) * FXT.d);
export const tauAbove = (y, d, k, b0, top) => (d * (Math.exp(-k * (Math.min(Math.max(y, b0), top) - b0)) - Math.exp(-k * (top - b0)))) / Math.max(k, 1e-4);
export const ambT = (y, k = FXT.k) => 1 / (1 + 0.75 * (1 - S.fog.aniso) * k * tauAbove(y, FOGD.value * fogDk(), FKK.value, FB0.value, FTOP.value));

const W0 = 240;
const H0 = 135;
const D = 96;
const NEAR = 0.5;
export const FAR = 1500; /* far enough for the tracer's distant fog banks (up to ~1.4 km): past it the pipe carries on with the analytic law */
const LR = Math.log(FAR / NEAR);
const OCT = 3;
const MAXV = 72; /* fog volumes the grid adds to the main layer: 12 pockets x 2 domes + 12 wisps, the pockets' 2x layering wisps (fog.js buildPockets) + 9 banks = 69 */
let SM = 4096; // sun shadow map size (texel offset for the 4-tap PCF), read from sun.shadow.mapSize in build()

// HG phase incl. 1/4pi
const hg = (c, g) => float(1 - g * g).div(float(1 + g * g).sub(c.mul(2 * g)).max(1e-3).pow(1.5)).mul(0.0795775);
// dual lobe (g .7 w .7, g -.3 w .3), summed over multi-scatter octaves: octave i has g*0.5^i, weight 0.5^i (Wrenninge 2010)
const phaseMS = (c) => {
  let s = float(0);
  for (let i = 0; i < OCT; i++) {
    const f = Math.pow(0.5, i);
    s = s.add(hg(c, 0.7 * f).mul(0.7).add(hg(c, -0.3 * f).mul(0.3)).mul(f));
  }
  return s;
};

export function froxelFog({ renderer, cam, sun, depthNode = null, shadow = sun, ambient = null, xy = 1 }) {
  /* perf-live: xy scales the grid across the screen (the moving Live pipeline draws at LQM.scale resolution: its grid keeps the same froxels per pixel, 4x fewer threads at 0.5) */
  const W = Math.round(W0 * xy);
  const H = Math.round(H0 * xy);
  const mk = () => {
    const t = new THREE.Storage3DTexture(W, H, D);
    t.type = THREE.HalfFloatType;
    t.format = THREE.RGBAFormat;
    t.minFilter = t.magFilter = THREE.LinearFilter;
    t.generateMipmaps = false;
    return t;
  };
  const scat = [mk(), mk()]; // pass 1 output, ping-pong (history = the other one)
  const integ = mk(); // pass 2 output: rgb inscatter, a transmittance
  const frame = uniform(0, 'uint');
  const ready = uniform(0).setGroup(renderGroup); // read by apply() in the pipeline's output quad: an object-group uniform set from update() never reached it (stuck at 0 = the fog never showed), render-group ones are written every render call
  const first = uniform(1);
  const hw = uniform(0.9); /* history weight: 0.9 normally, k/(k+1) in cold pass k (an even average of the cold passes) */
  const camW = uniform(new THREE.Matrix4());
  const projInv = uniform(new THREE.Matrix4());
  const prevVP = uniform(new THREE.Matrix4());
  const shM = uniform(new THREE.Matrix4());
  const toSun = uniform(new THREE.Vector3());
  const sunCol = uniform(new THREE.Color());
  const amb = uniform(ambient || new THREE.Color(0.25, 0.3, 0.4));
  const camPos = uniform(new THREE.Vector3());
  const fogD = uniform(0); // FOGD, FOGC and the height falloff are renderGroup uniforms that compute passes do not refresh (the kernel kept their load-time values, FOGC black = fog without in-scatter): mirror them here
  const fogC = uniform(new THREE.Color());
  const fogA = uniform(new THREE.Color());
  const fogS = uniform(new THREE.Color()); /* the ambient's fog colour: FOGC's light level holds the sun (.57) as if it lit the fog evenly; the sun is its own term here, so the ambient keeps only the sky's part */ /* FOGC without tintFog's light level: the fog's albedo tint, for the direct sun term */
  const fb0 = uniform(0);
  const ftop = uniform(0);
  const fkk = uniform(0);
  const va = { FVK: uniform(0), FVO: uniform(0), FVW: uniform(new THREE.Vector2()) }; /* phase 5 valley fog and low cloud (atmos.js), mirrored like fb0 */
  const cld = uniform(0);
  const cly = uniform(new THREE.Vector2(1e5, 1e5));
  const ambK = uniform(0);
  const sunS = uniform(1); /* FXT.s: scale of the direct sun in-scatter */
  const ambS = uniform(1); /* FXT.a: scale of the sky ambient in-scatter */
  const shOn = uniform(1); /* 0 while the sun casts no shadow (intensity < .3) or is hidden: its map is stale then, so the fog is lit everywhere */
  /* the tracer's local fog volumes (fog.js pockets, wisps, banks), as ellipsoids: 3 rows of the world -> unit-sphere affine map, then (density, ground height) */
  const vol = uniformArray(Array.from({ length: MAXV * 4 }, () => new THREE.Vector4()), 'vec4');
  const nV = uniform(0, 'int');
  const sliceZ = (s) => float(NEAR).mul(pow(float(FAR / NEAR), s.div(D))); // exponential slices
  let cs = null;
  let csT = null; // the shadow depth texture the compute graph was built on: a shadow-map type switch (VSM) destroys it, so the graph is rebuilt on the new one
  let wait = -1; // frames left before rebuilding after the shadow map was disposed (-1: not waiting)
  let old = null; // the passes built on a shadow map that is gone: freed at the next rebuild, not inside three's dispose event
  const onGone = () => {
    old = cs ?? old;
    cs = null;
    ready.value = 0; /* apply falls back to the analytic fog until the rebuild: the stale grid no longer matches the scene */
    wait = 2;
  };

  const build = () => {
    SM = shadow.shadow.mapSize.x;
    const sdt = shadow.shadow.map?.depthTexture; // absent until the sun has rendered a shadow once: lit everywhere meanwhile
    const flipY = renderer.coordinateSystem === THREE.WebGPUCoordinateSystem;
    const visAt = (wp) => {
      if (!sdt) return float(1);
      const s = shM.mul(vec4(wp, 1));
      const p = s.xyz.div(s.w);
      const uv = vec2(p.x, flipY ? p.y.oneMinus() : p.y);
      const inside = uv.x.greaterThan(0).and(uv.x.lessThan(1)).and(uv.y.greaterThan(0)).and(uv.y.lessThan(1)).and(p.z.lessThan(1));
      let v = float(0);
      for (const [dx, dy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
        const d = texture(sdt).load(ivec2(uv.mul(SM).add(vec2(dx, dy).mul(0.5)).floor())).r;
        v = v.add(select(p.z.sub(0.002).lessThanEqual(d), 0.25, 0));
      }
      return select(inside.and(shOn.greaterThan(0.5)), v, 1);
    };
    const pass1 = (hist, out) => Fn(() => {
      const id = instanceIndex;
      const x = id.mod(W);
      const y = id.div(W).mod(H);
      const z = id.div(W * H);
      const fk = float(frame.mod(4096)); /* per-froxel rotation of a low-discrepancy sequence (golden ratio in depth, R2 across): each froxel's offsets spread evenly over time, so the 0.9 history settles on the mean; white noise per frame left ~1/4 of its variance, which TRAA passed through as shimmer whenever the camera moved (micro moves: flat flicker x10 with the grid on) */
      const sf = float(z).add(fract(hash(id).add(fk.mul(0.6180339887)))); // jittered fractional slice
      const vz = sliceZ(sf);
      const ndc = vec2(float(x).add(fract(hash(id.mul(3).add(11)).add(fk.mul(0.7548776662)))).div(W), float(y).add(fract(hash(id.mul(3).add(23)).add(fk.mul(0.5698402910)))).div(H)).mul(2).sub(1); // jittered across the froxel too: the 0.9 history then averages the shadow map over the froxel, and the sun shafts' edges stop stepping in froxel-sized blocks
      const vd = projInv.mul(vec4(ndc, 1, 1));
      const vp = vd.xyz.div(vd.z.negate()).mul(vz); // view-space position at view depth vz
      const wp = camW.mul(vec4(vp, 1)).xyz;
      const rd = normalize(wp.sub(camPos)); // camera -> froxel; toSun = scene -> sun, so dot = 1 looking into the sun (forward lobe)
      const vo = valleyOff(wp.xz, va); /* the layer follows the low-passed macro land (0 without the world) */
      const sigma = select(wp.y.greaterThanEqual(fb0.add(vo)).and(wp.y.lessThanEqual(ftop.add(vo))), fogD.mul(fkk.mul(wp.y.sub(fb0.add(vo))).negate().exp()), 0).add(cld.mul(cloudBand(wp.y, cloudBounds(wp.xz, cloudVo(wp.xz, va), { CLY: cly }))).mul(cloudCover(wp.xz)));
      const sv = float(0).toVar();
      const p4 = vec4(wp, 1);
      Loop(nV, ({ i }) => {
        const b = i.mul(4);
        const q = vec3(dot(vol.element(b), p4), dot(vol.element(b.add(1)), p4), dot(vol.element(b.add(2)), p4));
        const e = vol.element(b.add(3));
        If(dot(q, q).lessThan(1), () => {
          sv.addAssign(e.x.mul(fkk.mul(wp.y.sub(e.y)).negate().exp())); /* same height falloff as the main layer, from the volume's own ground (the tracer's heightBase) */
        });
      });
      const sigmaT = sigma.add(sv);
      const yy = wp.y.clamp(fb0, ftop);
      const tauA = fogD.mul(fkk.mul(yy.sub(fb0)).negate().exp().sub(fkk.mul(ftop.sub(fb0)).negate().exp())).div(fkk.max(1e-4)); // optical depth of the fog above this froxel
      /* sun + isotropic sky ambient (dimmed by the fog layer above). FOGC carries tintFog's light level (sky .8 + sun .57): it lights the ambient term, but the direct sun term takes the plain tint, else the sun counted twice and a sunny clear day washed out at 200 m */
      const L = sunCol.mul(visAt(wp)).mul(phaseMS(dot(rd, toSun))).mul(fogA).mul(sunS).add(amb.mul(ambS).mul(0.0795775).div(tauA.mul(ambK).add(1)).mul(fogS));
      const cur = vec4(L.mul(sigmaT), sigmaT);
      const pc = prevVP.mul(vec4(wp, 1)); // where this world point was last frame
      const pn = pc.xyz.div(pc.w);
      const puv0 = vec3(pn.x.mul(0.5).add(0.5), pn.y.mul(0.5).add(0.5), log(max(pc.w, NEAR).div(NEAR)).div(LR));
      const inXY = puv0.x.greaterThan(0).and(puv0.x.lessThan(1)).and(puv0.y.greaterThan(0)).and(puv0.y.lessThan(1));
      const puv = vec3(puv0.x.clamp(0, 1), puv0.y.clamp(0, 1), puv0.z); /* froxels entering at the screen border: the edge texel of the history at half weight instead of a single jittered sample */
      const ok = puv0.z.greaterThan(0).and(puv0.z.lessThan(1)).and(pc.w.greaterThan(0)).and(first.lessThan(0.5));
      textureStore(out, uvec3(x, y, z), select(ok, mix(cur, texture3DLevel(hist, puv, 0), hw.mul(select(inXY, 1, 0.5))), cur)).toWriteOnly();
    })().compute(W * H * D, [64]);
    const pass2 = (src) => Fn(() => {
      const id = instanceIndex;
      const x = id.mod(W);
      const y = id.div(W);
      const acc = vec3(0).toVar();
      const T = float(1).toVar();
      const nd = vec2(float(x).add(0.5).div(W), float(y).add(0.5).div(H)).mul(2).sub(1);
      const vr = projInv.mul(vec4(nd, 1, 1));
      const rl = vr.xyz.div(vr.z).length(); /* ray length per metre of view depth: slices are view-z thick, the ray through a corner froxel crosses more fog */
      Loop(D, ({ i }) => {
        const s = texture3DLevel(src, vec3(float(x).add(0.5).div(W), float(y).add(0.5).div(H), float(i).add(0.5).div(D)), 0);
        const sg = max(s.a, 1e-5);
        const Ts = exp(sg.negate().mul(sliceZ(float(i).add(1)).sub(sliceZ(float(i)))).mul(rl));
        acc.addAssign(T.mul(s.rgb.sub(s.rgb.mul(Ts)).div(sg))); // Hillaire 2015: analytic integral over the slice
        T.mulAssign(Ts);
        textureStore(integ, uvec3(x, y, i), vec4(acc, T)).toWriteOnly();
      });
    })().compute(W * H, [64]);
    return [[pass1(scat[1], scat[0]), pass2(scat[0])], [pass1(scat[0], scat[1]), pass2(scat[1])]];
  };

  const prev = new THREE.Matrix4(); // this frame's view-projection
  const prevM = new THREE.Matrix4(); // the one of this grid's last update
  const COLD = 8; /* cold passes: the jitter sequence averages in evenly (hw = k/(k+1)) */
  let lastT = 0;
  const vpM = new THREE.Matrix4();
  const fr = new THREE.Frustum();
  const update = (c = cam) => {
    c.updateMatrixWorld();
    const sdt = shadow.shadow.map?.depthTexture;
    if (wait > 0 && --wait) return;
    if (sdt !== csT || !wait) {
      (cs ?? old)?.flat().forEach((k) => k.dispose?.());
      old = null;
      if (csT !== sdt) csT?.removeEventListener('dispose', onGone);
      cs = sdt ? build() : null; // wait one frame for the shadow map
      csT = sdt;
      wait = -1;
      first.value = 1;
      /* three disposes a shadow map in place (same depthTexture object, GPU texture destroyed) when the map is resized or its type changes: the old bindings
         then fed a destroyed texture to the next submit. Drop the grid and rebuild once the shadow has rendered into the new one (two frames later) */
      sdt?.addEventListener('dispose', onGone); // three's dispatcher adds the same listener only once
    }
    if (!cs) return;
    camW.value.copy(c.matrixWorld);
    projInv.value.copy(c.projectionMatrixInverse);
    camPos.value.setFromMatrixPosition(c.matrixWorld);
    fogD.value = FOGD.value * fogDk();
    fogC.value.copy(FOGC.value).multiplyScalar(FXT.L);
    fogA.value.copy(FOGC.value).multiplyScalar(FXT.L /  Math.max(1e-3, (S.sky.intensity * 0.8 + S.sun.intensity * 0.57) * Math.min(1, S.fog.glow * 1.4)));
    fb0.value = FB0.value;
    ftop.value = FTOP.value;
    fkk.value = FKK.value;
    va.FVK.value = FVK.value;
    va.FVO.value = FVO.value;
    va.FVW.value.copy(FVW.value);
    cld.value = CLD.value;
    cly.value.copy(CLY.value);
    ambK.value = 0.75 * (1 - S.fog.aniso) * FXT.k;
    ambS.value = fxA();
    fogS.value.copy(fogA.value).multiplyScalar(S.sky.intensity * envK(S) * 0.8 * Math.min(1, S.fog.glow * 1.4));
    sunS.value = FXT.s;
    const V = fogVols(MAXV, fr.setFromProjectionMatrix(vpM.multiplyMatrices(c.projectionMatrix, c.matrixWorldInverse))); /* only the volumes in view: the grid's loop walks every one per froxel */
    V.forEach((v, j) => {
      for (let r = 0; r < 4; r++) vol.array[j * 4 + r].copy(v[r]);
    });
    nV.value = V.length;
    toSun.value.copy(sun.position).sub(sun.target.position).normalize();
    sunCol.value.copy(sun.color).multiplyScalar(sun.intensity);
    shM.value.copy(shadow.shadow.matrix);
    shOn.value = +(shadow.castShadow && sun.visible);
    /* cold: a rebuilt grid or one idle for > 250 ms (the other pipeline drew meanwhile, xy differs so the two cannot share a grid): its history and prev matrix are stale, so a 0.9 blend of it flashed the fog at every hand-over.
       Drop the history for the first pass, then run COLD-1 more with prev = this view (identity reprojection) so the jitter sequence averages in before the grid is shown. Cost: COLD compute pairs once per hand-over, never per frame */
    const now = performance.now();
    const cold = first.value > 0 || now - lastT > 250;
    lastT = now;
    prev.multiplyMatrices(c.projectionMatrix, c.matrixWorldInverse);
    if (cold) {
      first.value = 1;
      prevVP.value.copy(prev);
    } else prevVP.value.copy(prevM);
    ready.value = frame.value > 0 ? 1 : 0;
    for (let i = 0, n = cold ? COLD : 1; i < n; i++) {
      hw.value = cold ? i / (i + 1) : 0.9;
      const [a, b] = cs[frame.value & 1];
      renderer.compute(a);
      renderer.compute(b);
      first.value = 0; /* history off only for the first frame and the frame after a rebuild (first = 1 there): resetting it from frame === 0 above undid the rebuild's reset */
      frame.value++;
    }
    prevM.copy(prev);
  };

  // apply(colorNode, rawDepth?) -> fogged colour; rawDepth = non-linear depth at the pixel (lqPipe: depth.sample(screenUV)).
  // Until the grid exists apply returns fb (the caller's analytic fog), so a rebuilt pipeline does not flash unfogged.
  /* near / far as uniforms that follow the camera: the 10 km world switches cam.far without rebuilding the pipeline */
  const camN = uniform(cam.near).onRenderUpdate(() => (camN.value = cam.near));
  const camF = uniform(cam.far).onRenderUpdate(() => (camF.value = cam.far));
  const apply = (colorNode, dNode = depthNode, fb = colorNode) => {
    const vz = perspectiveDepthToViewZ(dNode, camN, camF).negate().clamp(NEAR, FAR);
    const t = log(vz.div(NEAR)).div(LR);
    /* texel i holds the integral up to sliceZ(i + 1), so sample half a slice back; inside the first slice fade from no fog */
    const f = mix(vec4(0, 0, 0, 1), texture3D(integ, vec3(screenUV.x, screenUV.y.oneMinus(), t.sub(0.5 / D))), t.mul(D).clamp(0, 1));
    return mix(fb, colorNode.mul(f.a).add(f.rgb), ready);
  };

  /* farFog(fb) -> the fog's own radiance along this pixel's ray at the grid's end: in-scatter / opacity of the last slice, what a fully fogged surface fades to.
     Where the grid is nearly clear (opacity < 5 %) it keeps fb (the analytic colour) */
  const farFog = fb => {
    const f = texture3D(integ, vec3(screenUV.x, screenUV.y.oneMinus(), 1));
    const o = float(1).sub(f.a);
    return mix(fb, o.greaterThan(0.05).select(f.rgb.div(o.max(1e-3)), fb), ready);
  };

  const dispose = () => {
    for (const t of [...scat, integ]) t.dispose();
    (cs ?? old)?.flat().forEach((k) => k.dispose?.()); /* the compute pipelines and bindings, and the listener on the sun's shadow texture: both outlived every rebuilt grid */
    csT?.removeEventListener('dispose', onGone);
    cs = csT = old = null;
  };
  return { apply, farFog, update, dispose, reset: () => (first.value = 1) };
}
