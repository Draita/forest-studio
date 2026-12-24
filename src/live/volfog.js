// Volumetric height fog with sun shafts for the raster editor.
// Adapted from three.js r187 examples/webgpu_volume_lighting.html (MIT, three.js authors): a box with VolumeNodeMaterial
// (ray steps, hash dither, scattering density), a 1/4-res pass that stops at the main-scene depth, gaussianBlur, additive composite.
// Shadows: the sun's own shadow map, sampled by the volume's lighting model (a directional light is skipped by three's
// VolumetricLightingModel, so SunModel accepts it and multiplies by light.shadowNode).
// Density = FOGD * exp(-FKK (y - FB0)) inside [FB0, FTOP]: the integrand of fog.js fogOD, so the shafts track the editor haze.
// Scattering colour = FOGC. Phase: dual-lobe Henyey-Greenstein (g 0.7 weight 0.7, g -0.3 weight 0.3), isotropic = 1.
import * as THREE from 'three/webgpu';
import { Fn, float, uniform, pass, hash, screenCoordinate, cameraPosition } from 'three/tsl';
import { gaussianBlur } from 'three/addons/tsl/display/GaussianBlurNode.js';
import { FB0, FTOP, FKK, FOGD, FOGC } from '../fog.js';

const LAYER = 10; // fog box, sun and the volumetric pass share this layer; layer 0 stays on, so the main pass still sees the sun
const SIZE = 400; // box side in metres, centred on the camera in xz

// dual-lobe HG phase, normalised so isotropic = 1 (the 1/4pi of the physical form is folded out)
const phase = Fn(([c]) => {
  const lobe = (g) => {
    const k = 1 - g * g;
    return float(k).div(float(1 + g * g).sub(c.mul(2 * g)).pow(1.5));
  };
  return lobe(0.7).mul(0.7).add(lobe(-0.3).mul(0.3));
});

// lighting model: three's VolumetricLightingModel ignores directional lights (no distance); this one keeps them,
// with the sun's shadow map (shadowNode, sampled at the ray position) and the fog colour as tint
const BaseLM = new THREE.VolumeNodeMaterial().setupLightingModel().constructor;
class SunModel extends BaseLM {
  direct(o, builder) {
    if (!o.lightNode.light.isDirectionalLight) return super.direct(o, builder);
    const L = o.lightColor.xyz.mul(FOGC);
    this.scatteringLight(o.lightNode.shadowNode ? L.mul(o.lightNode.shadowNode) : L, builder);
  }
}

export function volFog({ scene, camera, sun, depthNode = null }) {
  // direction from the scene toward the sun, refreshed each render (sun may move)
  const toSunV = new THREE.Vector3();
  const toSun = uniform(toSunV).onRenderUpdate(() => toSunV.copy(sun.position).sub(sun.target.position).normalize());

  // sigma(y) * phase(view . toSun), x100 because the volume lighting model scales density by 0.01
  const scatter = Fn(({ positionRay }) => {
    const sigma = FOGD.mul(FKK.mul(positionRay.y.sub(FB0)).negate().exp());
    const c = positionRay.sub(cameraPosition).normalize().dot(toSun);
    return phase(c).mul(sigma).mul(100);
  });

  const mat = new THREE.VolumeNodeMaterial();
  mat.setupLightingModel = () => new SunModel();
  mat.steps = 16;
  mat.offsetNode = hash(screenCoordinate.x.add(screenCoordinate.y.mul(4096))); // per-pixel dither, static
  mat.scatteringNode = scatter;
  mat.depthNode = depthNode;

  const mesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), mat);
  mesh.receiveShadow = true;
  mesh.layers.disableAll();
  mesh.layers.enable(LAYER);
  scene.add(mesh);
  sun.layers.enable(LAYER);

  const layers = new THREE.Layers();
  layers.disableAll();
  layers.enable(LAYER);

  const volPass = pass(scene, camera, { depthBuffer: false, samples: 0 });
  volPass.setLayers(layers);
  volPass.setResolutionScale(0.25);
  /* the box samples the scene pass's depth, so it may only be drawn by its own volPass: a pass that writes that depth and drew the box too read and wrote
     "depth" in one render pass (WebGPU validation error, the whole frame's commands dropped: tools/live-audit/logscan.py), and with two Live pipelines
     (still / moving) each volPass drew both boxes. PassNode renders in updateBefore */
  mesh.visible = false;
  const ub = volPass.updateBefore.bind(volPass);
  volPass.updateBefore = (f) => {
    mesh.visible = true;
    try {
      return ub(f);
    } finally {
      mesh.visible = false;
    }
  };
  const node = gaussianBlur(volPass, uniform(0.6));

  // box follows the camera in xz and spans the fog layer in y
  const update = (cam) => {
    mesh.position.set(cam.position.x, (FB0.value + FTOP.value) / 2, cam.position.z);
    mesh.scale.set(SIZE, FTOP.value - FB0.value, SIZE);
  };
  update(camera);

  /* the box, its material, the 1/4-res pass and the blur own GPU resources: removing the mesh from the scene alone leaked them on every pipeline rebuild */
  const dispose = () => {
    scene.remove(mesh);
    mesh.geometry.dispose();
    mat.dispose();
    node.dispose();
    volPass.dispose();
  };

  return { node, mesh, update, dispose };
}
