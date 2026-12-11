/* stand-in for src/gen/props.js in ground-floor-check: propMake gives a deterministic log-shaped scan mesh per seed; bld() is a no-op geometry builder. */
import * as THREE from 'three';
import { scanArrays } from './scan.js';

export const propMake = (type, seed) => {
 const { P, N } = scanArrays(seed);
 const g = new THREE.BufferGeometry();
 g.setAttribute('position', new THREE.BufferAttribute(P, 3));
 g.setAttribute('normal', new THREE.BufferAttribute(N, 3));
 return { g: { scan: g, bark: g.clone() } };
};
export const bld = () => ({ rib() {}, geo: () => new THREE.BufferGeometry() });
