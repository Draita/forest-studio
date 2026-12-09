// Camera effects for the Live preview: depth of field from the PhysicalCamera lens (S.cam.focus / S.cam.fStop, see main.js applyCamera)
// and velocity-based motion blur scaled by the shutter. Both are three.js r187 examples (MIT, three.js authors):
// tsl/display/DepthOfFieldNode.js (near/far CoC, 64/16-tap bokeh) and tsl/display/MotionBlur.js.
// bentSky (bent-normal sky occlusion) is NOT provided: r187 GTAONode exposes only the AO term, no bent normals.
import { float, clamp, perspectiveDepthToViewZ } from 'three/tsl';
import { dof } from 'three/addons/tsl/display/DepthOfFieldNode.js';
import { motionBlur } from 'three/addons/tsl/display/MotionBlur.js';

// focusDist (m), fStop, shutter (s) may be numbers or uniforms (pass uniforms to change live without rebuilding the graph).
// depthNode = raw depth sample at the pixel; velocityNode = vec2 screen-space velocity (the pipe's MRT velocity, uv units per frame).
// fps converts the shutter time to a fraction of the frame (180 degrees at 30 fps = 1/60 s -> 0.5). Chain after fog, before bloom/TRAA.
// Physical blur: circle of confusion at infinity f^2 / (N (s - f)) on a 36 mm sensor, in pixels of the frame (focalMm, widthPx plain numbers read at build).
// Returns null for the DOF when that stays under half a pixel (a 50 mm f/8 at 15 m is ~0.2 px: nothing to draw, and the 64-tap blur is not free).
export function camFx({ cam, colorNode, depthNode, velocityNode = null, focusDist, fStop, shutter = 0, fps = 30, samples = 8, focalMm = 50, widthPx = 1000, s0 = 15, n0 = 8 }) {
  const fd = float(focusDist);
  const fs = float(fStop);
  let c = colorNode;
  if (velocityNode && shutter) c = motionBlur(c, velocityNode.mul(clamp(float(shutter).mul(fps), 0, 1)), samples);
  const coc = ((focalMm * focalMm) / (n0 * (s0 * 1000 - focalMm)) / 36) * widthPx;
  if (coc < 0.25) return c;
  const vz = perspectiveDepthToViewZ(depthNode, cam.near, cam.far);
  // dof(node, viewZ, focusDistance, focalLength = depth range that goes fully blurred, bokehScale)
  return dof(c, vz, fd, fd.mul(0.6), float(coc * 2));
}
