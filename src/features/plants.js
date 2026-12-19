import * as THREE from 'three/webgpu';
import { mul } from '../lib/util.js';
import { grassGeo } from '../gen/props.js';
import { frostTint, rimeFog } from '../gen/frost.js';
import { fernGeo, brambleGeo, spruceGeo } from '../gen/life.js';
import { S, LIM } from '../state.js';
import { pcam } from '../view.js';
import { NAT, hashQ, wet, LIFE, lodInst, snowMat } from '../main.js';
import { needleTex } from '../gen/trees.js';
import { cardLOD } from '../gen/lod.js';
import { Ht, snDepth } from '../terrainField.js';
import { registerGrassSway } from '../graph/sinks/windsway.js';
import { seedlingGeo } from '../graph/lib/foliageGeo.js';
import { PLANT_KINDS, CELL, SLOTS, VARIANTS, MAXU, REACH, sinkOf, densityOf } from '../graph/lib/plantRules.js';
// plants poking through the snow, from a density map: dead grass with seed heads in the open, bent dead bracken and bramble stems at forest edges, half-buried young spruces
// around big spruces. Per 3 m cell seeded by its index (stable), within 60 m in front of the camera; deeper snow (base + drifts) sinks them to their tips. Instanced, editor LOD
const PLC = new Map();
let PLM, SPM, SPCM, SPSM;
export function lifePlants(TR, ob, rho, amt, sn, R_, inst) {
 const sk = Math.round(sn * 4) / 4,
  G =
   PLC.get(sk) ??
   PLC.set(sk, {
    g: [...Array(VARIANTS[0])].map((_, i) => grassGeo(mul(PLANT_KINDS[0].seed + i * PLANT_KINDS[0].seedStep), true, sn, new THREE.Color(PLANT_KINDS[0].tint))),
    f: [...Array(VARIANTS[1]).keys()].map(fernGeo),
    b: [...Array(VARIANTS[2]).keys()].map(brambleGeo),
    s: [...Array(VARIANTS[3]).keys()].map(i => spruceGeo(i, sn))
   }).get(sk),
  M = {};
 /* the optional seedling kind (foliage.seedling, only when the graph places any): plain geometry -> BufferGeometry, sunk and tilted like the other plants */
 if (inst?.[4]?.n)
  G.e ??= [...Array(VARIANTS[4]).keys()].map(i => {
   const s = seedlingGeo(i, i % 2),
    g = new THREE.BufferGeometry();
   g.setAttribute('position', new THREE.BufferAttribute(s.position, 3));
   g.setAttribute('normal', new THREE.BufferAttribute(s.normal, 3));
   g.setAttribute('color', new THREE.BufferAttribute(s.color, 3));
   g.setIndex(new THREE.BufferAttribute(s.index, 1));
   return g;
  });
 G.g.forEach(g => frostTint(g, Math.min(1, NAT().ri * rimeFog(S.fog)), 0));
 for (const k in G) M[k] = G[k].map(() => []);
 const c = pcam.position,
  fw = pcam.getWorldDirection(new THREE.Vector3()),
  R = 60,
  CS = CELL,
  sd = S.terrain.seed,
  big = hashQ(
   TR.filter(t => t[4] && t[3] > 6),
   12
  ),
  q = new THREE.Quaternion(),
  e = new THREE.Euler(),
  T0 = S.terrain;
 const depth = (x, z) => snDepth(x, z, sn);
 if (!inst) for (let iz = Math.floor((c.z - R) / CS); iz <= (c.z + R) / CS; iz++)
  for (let ix = Math.floor((c.x - R) / CS); ix <= (c.x + R) / CS; ix++) {
   const dx = ix * CS - c.x,
    dz = iz * CS - c.z;
   if (dx * dx + dz * dz > R * R || dx * fw.x + dz * fw.z < -8) continue;
   const r = mul(((ix * 73856093) ^ (iz * 19349663) ^ (sd * 83492791)) | 0);
   for (const [kd, rate] of SLOTS) {
    const k = 'gfbs'[kd];
    const x = (ix + r()) * CS,
     z = (iz + r()) * CS,
     u = r(),
     ry = r() * 6.283,
     sc = 0.75 + r() * 0.5,
     vi = (r() * G[k].length) | 0;
    if (u > MAXU * amt) continue;
    const rh = rho(x, z),
     d = densityOf(
      kd,
      rh,
      kd === 3
       ? (() => {
          let y = 0;
          big(x, z, t => {
           const dd = Math.hypot(x - t[0], z - t[1]);
           if (dd > t[2]) y += Math.exp(-(((dd - t[2] * 1.8) / (t[2] * 0.8)) ** 2));
          });
          return Math.min(1, y);
         })()
       : 0
     );
    if (u > d * rate * amt * R_.dens('plant', x, z) || wet(x, z)) continue;
    let hit = 0;
    ob(x, z, t => (hit ||= Math.hypot(x - t[0], z - t[1]) < t[2] + 0.2));
    if (hit) continue;
    if (!R_.put(x, z, REACH[kd])) continue;
    const sink = sinkOf(kd, depth(x, z), sc);
    q.setFromEuler(e.set((r() - 0.5) * 0.15, ry, (r() - 0.5) * 0.15));
    M[k][vi].push(new THREE.Matrix4().compose(new THREE.Vector3(x, Ht(x, z) - sink, z), q, new THREE.Vector3().setScalar(sc)));
   }
  }
 /* placement from the graph (sinks/foliage.js): inst[kind] = Points kept by the plant nodes (P, rot = yaw, scale, attrs variant / tiltX / tiltZ / u / density); only the camera cull and the ground reserve stay here */
 if (inst)
  inst.forEach((p, k) => {
   const key = 'gfbse'[k];
   for (let j = 0; j < p.n; j++) {
    const x = p.P[3 * j],
     z = p.P[3 * j + 2],
     dx = x - c.x,
     dz = z - c.z;
    if (dx * dx + dz * dz > R * R || dx * fw.x + dz * fw.z < -8) continue;
    if (p.attrs.u[j] > p.attrs.density[j] * R_.dens('plant', x, z) || !R_.put(x, z, PLANT_KINDS[k].reach)) continue;
    q.setFromEuler(e.set(p.attrs.tiltX[j], p.rot[j], p.attrs.tiltZ[j]));
    M[key][Math.min(p.attrs.variant[j], G[key].length - 1)].push(new THREE.Matrix4().compose(new THREE.Vector3(x, p.P[3 * j + 1], z), q, new THREE.Vector3().setScalar(p.scale[j])));
   }
  });
 PLM ??= new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.95, side: THREE.DoubleSide });
 registerGrassSway(PLM);
 SPM ??= new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, side: THREE.DoubleSide });
 const out = new THREE.Group();
 out.name = 'plants';
 LIFE.add(out);
 out.updateMatrixWorld(true);
 SPCM ??= new THREE.MeshPhysicalMaterial({ map: needleTex(), normalMap: needleTex().userData.nor, color: PLANT_KINDS[3].cardColor, alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.8 });
 SPSM ??= Object.assign(snowMat.clone(), { vertexColors: false });
 for (const k in G) {
  G[k].forEach((g, i) => M[k][i].length && (k === 's' ? [[g.c, SPCM, cardLOD], [g.w, SPM], [g.s, SPSM]].forEach(([a, m, lod]) => a && lodInst(out, a, m, M[k][i], false, lod && { lod })) : lodInst(out, g, PLM, M[k][i], true)));
 }
}
// registry entry (src/features.js): defaults, limits and GUI rows per state section, the LIFE builder, the path-tracer switch
export default {
 key: 'plants',
 defaults: { nature: { plants: true, plantAmt: 1 } },
 lim: { nature: { plantAmt: [0, 2] } },
 gui: {
  nature: (f, n) => {
   f.add(n, 'plants').name('Ground plants');
   f.add(n, 'plantAmt', ...LIM.nature.plantAmt, 0.05).name('  Density');
  }
 },
 life: ({ a, st, inst }) => st && a.pl && lifePlants(st.TR, st.ob, st.rho, a.pl, st.s, st.R_, inst || undefined)
};
