import * as THREE from 'three/webgpu';
import { mul } from '../lib/util.js';
import { moundGeo, propGeo } from './props.js';
import { rockMat } from './propmats.js';
import { snowMat, lodInst } from '../main.js';
import { Ht } from '../terrainField.js';
import { waterY } from '../water.js';
import TYPES from './scatterTypes.json' with { type: 'json' };

// instance the variants of a prop (scatterTypes.json: 8, dry grass 24) at world points [x, z, scale], sunk slightly into the snow
export function scatterInto(parent, type, color, snow, seed, pts) {
 const T = TYPES[type] ?? TYPES.default,
  gr = !!T.mounds,
  V = T.variants,
  G = [...Array(V)].map((_, i) => propGeo(type, seed + i * 31, snow, gr && i >= T.mounds, color)),
  M = G.map(() => []),
  MG = gr && G.map((_, i) => (i < T.mounds ? moundGeo(mul(seed * 5 + i)) : null)),
  r = mul(seed * 17 + 9),
  inv = parent.matrixWorld.clone().invert(),
  q = new THREE.Quaternion(),
  Y = new THREE.Vector3(0, 1, 0),
  X = new THREE.Vector3(1, 0, 0),
  v = new THREE.Vector3();
 const thin = !!T.thin,
  mat = new THREE[thin ? 'MeshPhysicalMaterial' : 'MeshStandardMaterial']({
   vertexColors: true,
   roughness: 0.95,
   side: thin ? THREE.DoubleSide : THREE.FrontSide,
   ...(T.rock && rockMat())
  }),
  smat = Object.assign(snowMat.clone(), { vertexColors: false }); // any prop geo may carry a snow shell (rocks, grass mounds, stick drifts)
 if (thin) mat.userData.thin = 0.12; // render only: faint thin-sheet transmission so backlit blades glow straw instead of going black (cardMats)
 pts.forEach(([x, z, sc, sk = 0.03], i) => {
  v.set(x, T.rock ? Math.max(Ht(x, z) - sk, waterY(x, z) - T.waterLine * sc) : Ht(x, z) - sk, z).applyMatrix4(inv); // stones in a lake stand on the water line, not the bed
  q.setFromAxisAngle(Y, r() * 6.283).premultiply(new THREE.Quaternion().setFromAxisAngle(X, (r() - 0.5) * 0.25));
  M[gr ? (r() < T.sparse ? T.mounds + ((r() * (V - T.mounds)) | 0) : (r() * T.mounds) | 0) : i % V].push(
   new THREE.Matrix4().compose(v, q, new THREE.Vector3().setScalar(sc * (0.6 + r() * 0.8)))
  );
 });
 G.forEach((g, i) => {
  if (!M[i].length) return;
  for (const [gg, mm] of [[g, mat], ...(MG?.[i] ? [[MG[i], smat]] : []), ...(g.userData.snow ? [[g.userData.snow, smat]] : [])])
   lodInst(parent, gg, mm, M[i], thin);
 });
}
