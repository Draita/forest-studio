// Camera effects for the Live preview: depth of field from the PhysicalCamera lens (S.cam.focus / S.cam.fStop, see main.js applyCamera)
// and velocity-based motion blur scaled by the shutter. Both use three.js:
// tsl/display/DepthOfFieldNode.js (near/far CoC, 64/16-tap bokeh) and tsl/display/MotionBlur.js (here with jittered taps, see mBlur).
// bentSky (bent-normal sky occlusion) is NOT provided: r187 GTAONode exposes only the AO term, no bent normals.
import { float, clamp, min, mix, uniform, perspectiveDepthToViewZ, Fn, Loop, int, uv, vec4, fract, screenCoordinate, frameId, screenSize, convertToTexture } from 'three/tsl';
import { dof } from 'three/addons/tsl/display/DepthOfFieldNode.js';

/* MotionBlur.js's taps sit at fixed steps along the velocity: a fast camera move stamped n hard copies of every edge (striped walls, streaked sky).
   Here each pixel shifts its taps by an interleaved-gradient-noise offset that changes every frame (Jimenez 2014), so the copies become grain that TRAA averages into a smooth smear.
   The span is capped at 6% of the frame, so one long frame (a hitch while orbiting) does not smear the whole view. Taps: one per ~3 px of the span (2..n*2): a fixed 12 left ~5 px gaps on a long
   smear, bright dashes TRAA cannot average at orbit speed (artifacts.py FIREFLY on the Forest Path orbit); short smears take fewer */
const mBlur = (tex, vel, n) =>
  Fn(() => {
    const u = uv();
    const j = fract(fract(screenCoordinate.x.mul(0.06711056).add(screenCoordinate.y.mul(0.00583715))).mul(52.9829189).add(float(frameId.mod(4096)).mul(0.6180339887)));
    const v = vel.mul(min(1, float(0.06).div(vel.length().max(1e-6))));
    const nt = v.mul(screenSize).length().div(3).ceil().clamp(2, n * 2);
    const acc = vec4(0).toVar();
    Loop({ start: int(0), end: int(nt), type: 'int', condition: '<' }, ({ i }) => {
      acc.addAssign(tex.sample(u.add(v.mul(float(i).add(j).div(nt).sub(0.5)))));
    });
    return acc.div(nt);
  })();

// focusDist (m), fStop, shutter (s) may be numbers or uniforms (pass uniforms to change live without rebuilding the graph).
// depthNode = raw depth sample at the pixel; velocityNode = vec2 screen-space velocity (the pipe's MRT velocity, uv units per frame).
// fps converts the shutter time to a fraction of the frame (180 degrees at 30 fps = 1/60 s -> 0.5); pass fps 1 with shutter = shutter time / this frame's real duration for a blur true to the shutter at any frame rate. Chain after fog, before bloom/TRAA.
// Physical blur: circle of confusion at infinity f^2 / (N (s - f)) on a 36 mm sensor, in pixels of the frame (cocPx).
/* focal (mm), f-stop, focus distance (m), frame width (px) -> the blur circle at infinity in px */
export const cocPx = (focalMm, n, s, widthPx) => ((focalMm * focalMm) / (n * Math.max(1e-3, s * 1000 - focalMm)) / 36) * widthPx;
/* under a quarter pixel there is nothing to draw (a 50 mm f/8 at 15 m is ~0.2 px) and the 64-tap blur is not free: the caller builds the pipeline without it */
export const dofOn = (focalMm, n, s, widthPx) => cocPx(focalMm, n, s, widthPx) >= 0.25;
// coc: the blur circle in px, a number or a uniform (a uniform follows the lens without a rebuild).
// useDof: false leaves the blur out of the graph; a function is asked every frame, and while it says no the blur's passes are skipped and the unblurred frame
// goes through (the graph stays the same, so a lens that brings the blur in or out builds no shaders: that rebuild froze Live for 1-2 s on Forest Path).
// own: an array that receives the nodes holding render targets (the blur's six and its input copy), for the caller to dispose: nothing else frees them.
export function camFx({ cam, colorNode, depthNode, velocityNode = null, focusDist, shutter = 0, fps = 30, samples = 8, coc = 0, useDof = true, own = [] }) {
  const fd = float(focusDist);
  let c = colorNode;
  if (velocityNode && shutter) c = mBlur(c, velocityNode.mul(clamp(float(shutter).mul(fps), 0, 1)), samples);
  if (!useDof) return c;
  /* near / far as uniforms that follow the camera: the 10 km world switches pcam.far without rebuilding the pipeline */
  const camN = uniform(cam.near).onRenderUpdate(() => (camN.value = cam.near));
  const camF = uniform(cam.far).onRenderUpdate(() => (camF.value = cam.far));
  const vz = perspectiveDepthToViewZ(depthNode, camN, camF);
  // dof(node, viewZ, focusDistance, focalLength = depth range that goes fully blurred, bokehScale)
  const t = convertToTexture(c);
  if (t !== c) own.push(t);
  const d = dof(t, vz, fd, fd.mul(0.6), float(coc).mul(2));
  own.push(d);
  if (typeof useDof !== 'function') return d;
  const ub = d.updateBefore.bind(d);
  let n = 0; /* the first two frames always run the passes, so their shaders are built with the rest of the pipeline and not on the first lens that blurs */
  d.updateBefore = (f) => (n < 2 || useDof()) && (n++, ub(f));
  const k = uniform(0).onRenderUpdate(() => (k.value = useDof() ? 1 : 0));
  return mix(t, d, k);
}
