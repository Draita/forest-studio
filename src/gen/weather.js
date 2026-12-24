// Light weather particles, after Infinigen's weather / particle assets (princeton-vl/infinigen, BSD-3-Clause): snow blown off the crowns and low ground drift.
// Both reuse the snowfall flakes' approach: camera-facing quads with the soft gaussian alpha (the flake material's map), laid out for the render camera.
// Wind: the prevailing WIND (trees.js; snow plasters on the +(cos, sin) side, so the air moves toward -(cos, sin)) turned by the snowfall "Wind angle", strength from snowfall.gust.
import * as THREE from 'three/webgpu';
import { mul, D2R } from '../lib/util.js';
import { windNow, ampAt } from '../graph/lib/windstate.js';
import W from './weather.json' with { type: 'json' }; /* veil / drift intensities: base + gust share of each range [at gust 0, extra at gust 1] */

let PLANE, PUFF, STREAK; // shared geometry / materials: clones of the flake material at low opacity
/** Group of blown-snow veils (F.blow) and ground drift streamers (F.drift) near the camera, or null.
 * ctx = { objs (scene layers, trees carry userData.W = [[x, z, crown radius, height]]), Ht (rendered terrain height), flake (the flake material), cam (render camera), WIND } */
export function buildWeather(F, { objs, Ht, flake, cam, WIND }) {
 if (!F.blow && !F.drift) return null;
 const wn = windNow(), ang = WIND + (F.wind ?? 0) * D2R + Math.atan2(wn.dir[1], wn.dir[0]) - 30 * D2R, dx = -Math.cos(ang), dz = -Math.sin(ang), g = Math.min(1, Math.max(0, (F.gust ?? .5) * wn.amp)), /* the world wind (atmosphere.windField) turns and scales it; 30 deg and 1 = today's */ r = mul(4177), G = new THREE.Group(), gl = (x, z) => Math.min(1, Math.max(0, (F.gust ?? .5) * ampAt(x, z))); G.name = 'weather';
 cam.updateMatrixWorld(); const cp = cam.getWorldPosition(new THREE.Vector3()), cq = cam.getWorldQuaternion(new THREE.Quaternion()), cd = cam.getWorldDirection(new THREE.Vector3());
 PLANE ??= new THREE.PlaneGeometry(2, 2);
 PUFF ??= Object.assign(flake.clone(), W.puff); STREAK ??= Object.assign(flake.clone(), W.streak); /* soft veils: no depth, only the empty texels discarded (the flake's own .3 cut would drop every texel at these opacities) */
 const crowns = []; for (const o of objs.children) if (o.userData.kind === 'trees' && o.visible && o.userData.W) for (const w of o.userData.W) if (Math.hypot(w[0] - cp.x, w[1] - cp.z) < W.reach) crowns.push(w);
 const m = new THREE.Matrix4(), q = new THREE.Quaternion(), v = new THREE.Vector3(), s = new THREE.Vector3(), qz = new THREE.Quaternion(), Z = new THREE.Vector3(0, 0, 1), ci = cq.clone().invert();
 const mesh = (mat, L, name) => { if (!L.length) return; const im = new THREE.InstancedMesh(PLANE, mat, L.length); L.forEach((l, i) => im.setMatrixAt(i, l)); im.castShadow = im.receiveShadow = false; im.name = name; im.computeBoundingSphere(); G.add(im); };
 if (F.blow) { // veils trailing downwind from a few crown tops: a run of soft puffs that grows, drifts down and thins out
  const L = [];
  for (const [x, z, cr, h] of crowns) {
   const g = gl(x, z), pr = W.blow.chance[0] + W.blow.chance[1] * g; /* the local gust: leeward shelter (windField Region) calms the crowns inside it */
   if (r() > pr || L.length > W.blow.max) continue; const n = 9 + (r() * 8 | 0), len = (W.blow.len[0] + W.blow.len[1] * g) * (.6 + r() * .8), top = Ht(x, z) + h * (.86 + r() * .1), side = (r() - .5) * cr * .5;
   for (let i = 0; i < n; i++) {
    const u = (i + r()) / n, d = u * len, sz = (.25 + 1.1 * u) * (.5 + .6 * Math.sin(Math.PI * Math.min(1, u * .9 + .1)) ** .7) * (.7 + r() * .6) * (.6 + .6 * g);
    v.set(x + dx * d - dz * side + (r() - .5) * .5, top - d * (.1 + .12 * r()) + (r() - .5) * .3, z + dz * d + dx * side + (r() - .5) * .5);
    q.copy(cq).multiply(qz.setFromAxisAngle(Z, r() * 6.283)); L.push(m.clone().compose(v, q, s.set(sz, sz, sz)));
   }
  }
  mesh(PUFF, L, 'blown snow');
 }
 if (F.drift) { // low streamers skimming the surface along the wind, in the open (no crown near the start), a few cm to .5 m up
  const L = [], N = Math.round(W.drift.count[0] + W.drift.count[1] * g), open = (x, z) => crowns.every(([cx, cz, cr]) => Math.hypot(cx - x, cz - z) > cr * 1.3 + 2.5);
  // streak axis on screen: the downwind direction in camera space, so every quad lies along it
  const sw = v.set(dx, 0, dz).applyQuaternion(ci), roll = Math.atan2(sw.y, sw.x); qz.setFromAxisAngle(Z, roll);
  for (let t = 0, k = 0; k < N && t < N * 12; t++) {
   const a = Math.atan2(cd.x, cd.z) + (r() - .5) * 1.5, dd = 4 + r() ** 1.3 * 56, x = cp.x + Math.sin(a) * dd, z = cp.z + Math.cos(a) * dd; if (!open(x, z)) continue; k++;
   const g = gl(x, z), len = (W.drift.len[0] + W.drift.len[1] * g) * (.5 + r()), n = 10 + (r() * 6 | 0), h0 = .03 + r() ** 2 * .45, ph = r() * 6.283;
   for (let i = 0; i < n; i++) {
    const u = i / (n - 1), d = u * len, px = x + dx * d, pz = z + dz * d, w = Math.sin(Math.PI * u) ** .6, sz = (.05 + .12 * r()) * (.4 + .8 * w);
    v.set(px, Ht(px, pz) + h0 * (.6 + .4 * Math.sin(ph + u * 5)) + .02, pz); q.copy(cq).multiply(qz); L.push(m.clone().compose(v, q, s.set(sz * (1.8 + 2 * g), sz, sz)));
   }
  }
  mesh(STREAK, L, 'ground drift');
 }
 return G.children.length ? G : null;
}
