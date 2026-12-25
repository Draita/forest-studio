/* node --import ./tools/graph/gptHook.mjs tools/graph/macro-limits-selftest.mjs : limits.mjs on a plain instanced mesh (what three adds: the previous instance matrix of the velocity pass), and on one with 7 extra attributes */
import * as THREE from 'three/webgpu';
import { measure, LIMITS } from './limits.mjs';
const mk = extra => {
 const g = new THREE.BoxGeometry(1, 1, 1);
 for (let i = 0; i < extra; i++) g.setAttribute('x' + i, new THREE.BufferAttribute(new Float32Array(24 * 4), 4));
 const m = new THREE.MeshStandardNodeMaterial();
 if (extra) { const { attribute } = THREE_TSL; m.colorNode = [...Array(extra).keys()].reduce((a, i) => a.add(attribute('x' + i, 'vec4').rgb), THREE_TSL.vec3(0)); }
 const im = new THREE.InstancedMesh(g, m, 4);
 im.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(12), 3);
 return im;
};
const THREE_TSL = await import('three/tsl');
for (const e of [0, 3, 6]) {
 const r = measure(mk(e));
 console.log(e + ' extra attributes:', JSON.stringify({ buffers: r.buffers, locations: r.locations, varyings: r.varyings, samplers: r.samplers, textures: r.textures }), r.buffers > LIMITS.buffers ? 'OVER the buffer limit' : 'ok');
}
process.exit(0);
