/* WebGPU limit counts of one mesh (geometry + node material), from three's own WGSL node builder with a stub renderer, the Live pass's MRT included (output, diffuse, normal, velocity):
   measure(mesh) -> { buffers (vertex buffers, the backend's rule: one per distinct underlying buffer, interleaved views share), locations (vertex attributes), varyings, samplers, textures, uniformBuffers }
   LIMITS = WebGPU's defaults (src/view.js raises only the storage buffer sizes). Run through: node --import ./tools/graph/gptHook.mjs <script>. */
import * as THREE from 'three/webgpu';
import { mrt, output, vec4, normalView, packNormalToRGB, velocity, diffuseColor } from 'three/tsl';

export const LIMITS = { buffers: 8, locations: 16, varyings: 16, samplers: 16, textures: 16 };
const canvas = { width: 100, height: 100, style: {}, addEventListener() {}, removeEventListener() {}, getContext: () => null };
const R = new THREE.WebGPURenderer({ canvas });
R.backend.device = { limits: { maxUniformBufferBindingSize: 65536, maxStorageBufferBindingSize: 134217728, maxBindGroups: 4, maxTextureDimension2D: 8192 } };
R._bindings = { getSharedBindGroup: g => g };
R.getMRT = () => mrt({ output, diffuseColor: vec4(diffuseColor.rgb, 1), normal: vec4(packNormalToRGB(normalView), 1), velocity });
const scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera();
export function measure(mesh) {
 scene.add(mesh);
 const b = new THREE.WGSLNodeBuilder(mesh, R);
 b.scene = scene; b.camera = cam; b.material = mesh.material;
 b.build();
 scene.remove(mesh);
 const geo = mesh.geometry, bufs = new Set();
 let locations = 0;
 for (const na of b.getAttributesArray()) {
  const a = na.node?.attribute ? na.node.getObjectAttribute(mesh) : geo.getAttribute(na.name);
  if (!a) continue;
  locations++;
  bufs.add(a.isInterleavedBufferAttribute ? a.data : a);
 }
 const count = (code, re) => (code.match(re) || []).length;
 const f = b.fragmentShader, v = b.vertexShader;
 const stage = c => ({ samplers: count(c, /var\s+\w+\s*:\s*sampler\b/g) + count(c, /var\s+\w+\s*:\s*sampler_comparison\b/g), textures: count(c, /var\s+\w+\s*:\s*texture_\w+/g) });
 const sv = stage(v), sf = stage(f);
 return { buffers: bufs.size, locations, varyings: count(v.split('struct VaryingsStruct')[1]?.split('};')[0] ?? '', /@location/g), samplers: Math.max(sv.samplers, sf.samplers), textures: Math.max(sv.textures, sf.textures), vertex: sv, fragment: sf };
}
