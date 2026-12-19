// Hoarfrost, rime and icicles. Everything is plain vertex colours / meshes / one physical material, so the raster view and the path tracer agree.
// Rime: feathery ice that grows into the wind (WIND) in freezing fog. cardRime() whitens windward crown tips (called from main.js windCol, on the pristine colour copy);
// frostTints() whitens grass / reed tips and the windward faces of fences and benches. Icicles: tapered wavy cones with drip bulbs hung from overhang edges found by
// sampling prop / rock meshes (downward faces over open air) and from water banks (lip over a drop); one merged mesh, clear ice with milky roots.
// the placement maths (rime tints, icicle points and arrays) is pure and lives in src/graph/lib/frostPlace.js (ground.frost node); this file reads the scene into it and builds the meshes
import * as THREE from 'three';
import { sstep } from '../lib/util.js';
import { cardRime as cardRimeP, frostTintInto, icePoints, icicleArrays } from '../graph/lib/frostPlace.js';
import { SNOW } from './snow.js';
import { lodC } from './lod.js';
import RIME from '../graph/lib/rime.json' with { type: 'json' };
import ST from './scatterTypes.json' with { type: 'json' };
// rime strength factor of the fog 0..1 (fog = S.fog { on, density }): one ramp for every rime user
export const rimeFog = fog => (fog.on ? sstep(RIME.fog[0], RIME.fog[1], fog.density) : 0);
// crown rime 0..1: windward side, outer crown (tips / card edges), upper two thirds; ragged. x, z: tree-local; y: height / tree height; rad: crown radius
export const cardRime = cardRimeP;
// white crystal tips from a pristine colour copy. kind 0: grass / reed blade tips (top 45%); kind 1: props, windward-facing surfaces (rot: the object's y rotation); k: strength 0..1
export function frostTint(g, k, kind, rot = 0) {
 const c = g?.attributes.color, key = k + '|' + rot; if (!c || g.userData.fk === key) return false;
 const c0 = g.userData.c0f ??= c.array.slice(), P = g.attributes.position, N = g.attributes.normal, bb = g.boundingBox ?? (g.computeBoundingBox(), g.boundingBox), top = bb.max.y - bb.min.y || 1;
 frostTintInto(c.array, c0, P.array, N?.array ?? null, k, kind, rot, bb.min.y, top, SNOW);
 c.needsUpdate = true; g.userData.fk = key; lodC.delete(g); return true;
}
// tint the scene's grass / reed scatters and prop meshes (fences, benches ... anything with vertex colours); k = rime strength; returns nothing, resets the LOD records
export function frostTints(objs, k) {
 objs.children.forEach(o => { const t = o.userData.kind, p = o.userData.p;
  if (t === 'prop') o.children.forEach(m => m.isMesh && m.material.vertexColors && !m.material.transmission && frostTint(m.geometry, k, 1, o.rotation.y));
  else if (t === 'scatter' && ST[p.type]?.rime) o.traverse(m => { const L = m.userData.lod; if (L && L.mat.vertexColors && frostTint(L.geo, k, 0)) L.G = [L.geo]; }); });
}
// clear ice, vertex colour for milky roots; the tracer gets real transmission (render only: raster would pay for a transmission pass)
export const ICEM = new THREE.MeshPhysicalMaterial({ vertexColors: true, color: '#e4f0f6', roughness: .2, ior: 1.31, clearcoat: .5, clearcoatRoughness: .1 });
export const frostPT = on => { const t = on ? .9 : 0; if (ICEM.transmission === t) return; Object.assign(ICEM, { transmission: t, thickness: on ? .03 : 0, attenuationDistance: on ? .15 : Infinity, roughness: on ? .08 : .2 }); ICEM.attenuationColor.set('#cfe6f2'); ICEM.needsUpdate = true; };
// icicle mesh from points [x, y, z, maxLen, seed] (ground.frost icicles output); null when there is none
export function icicleMesh(pts) {
 if (!pts?.length) return null; const { P, C, I } = icicleArrays(pts), g = new THREE.BufferGeometry();
 g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(C, 3)); g.setIndex(I); g.computeVertexNormals();
 const m = new THREE.Mesh(g, ICEM); m.name = 'icicles'; m.castShadow = true; return m;
}
// the scene's overhang sources near the camera as plain arrays (props and rock instances): [[[{ P, I, M }], cap], ...]
export function iceJobs({ objs, cam }) {
 const near = (m, R) => m.getWorldPosition(new THREE.Vector3()).distanceTo(cam) < R; objs.updateMatrixWorld(true);
 const job = (g, M) => ({ P: g.attributes.position.array, I: g.index?.array ?? null, M: M.elements }), jobs = [];
 objs.children.forEach(o => { const t = o.userData.kind, p = o.userData.p;
  if (t === 'prop' && near(o, RIME.propNear)) jobs.push([o.children.filter(m => m.isMesh && !m.material.transmission).map(m => job(m.geometry, m.matrixWorld)), RIME.propEdges]);
  else if (t === 'scatter' && ST[p.type]?.icicles) { const [R, mx, cap] = ST[p.type].icicles; o.traverse(m => { const L = m.userData.lod; if (L) L.M.map(M => new THREE.Matrix4().multiplyMatrices(o.matrixWorld, M)).filter(M => new THREE.Vector3().setFromMatrixPosition(M).distanceTo(cam) < R).slice(0, mx).forEach(M => jobs.push([[job(L.geo, M)], cap])); }); } });
 return jobs;
}
// icicle mesh for the scene: jobs = props and rock instances near the camera, plus banks; amt scales how many edges grow icicles; null when there is nothing
export function iceLife({ objs, cam, Ht, wet, amt, seed }) {
 return icicleMesh(icePoints({ jobs: iceJobs({ objs, cam }), cam, ht: Ht, wet, amt, seed }));
}
