import * as THREE from 'three/webgpu';
import { trackQuads } from '../graph/lib/trackPlace.js';
import { printAtlas } from '../gen/life.js';
import { S, LIM } from '../state.js';
import { pcam } from '../view.js';
import { tCol, Ht } from '../terrainField.js';
import { wet, snowMat, LIFE } from '../main.js';

// animal tracks. Each trail's start, heading, length, species and wander come from the seed only (base path, 1 m steps, independent of the terrain); a lateral offset then
// pulls it toward forest edges and bends it around trunks and objects with short smoothing windows, so an obstacle only reshapes the stretch near it; water ends it with a U-turn
let PRM;
export function lifeTracks(TR, ob, rho, n, sn) {
 const sd = S.terrain.seed * 101 + (S.nature.reroll | 0) * 7919;
 const { P, U, C, I } = trackQuads({ TR, ob, rho, n, sd, cam: pcam.position, snowOn: S.snowfall.on, snowCount: S.snowfall.count, wet, ht: Ht, tcol: tCol });
 trackMesh({ P, U, C, I });
}
// the print mesh of ground.trackQuads arrays { P, U, C, I } (the sink calls this; nothing when there are no prints)
export function trackMesh({ P, U, C, I }) {
 if (!I.length) return;
 const g = new THREE.BufferGeometry();
 g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
 g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2));
 g.setAttribute('color', new THREE.Float32BufferAttribute(C, 3));
 g.setIndex(I);
 g.computeVertexNormals();
 /* a snowMat clone: sss, userData.snowL (main.js lqMats gives it the Live nodes) and the snow colour; the print atlas replaces the 12 m snow tiles, no crust clearcoat as before */
 PRM ??= Object.assign(snowMat.clone(), {
  map: printAtlas().map,
  normalMap: printAtlas().nor,
  roughnessMap: null,
  clearcoat: 0,
  alphaTest: 0.5,
  vertexColors: true,
  polygonOffset: true,
  polygonOffsetFactor: -2,
  polygonOffsetUnits: -2
 });
 PRM.normalScale.setScalar(1);
 PRM.color.copy(snowMat.color); /* the cache follows a snow colour change at the next rebuild */
 LIFE.add(Object.assign(new THREE.Mesh(g, PRM), { receiveShadow: true, name: 'tracks' }));
}
// registry entry (src/features.js): defaults, limits and GUI rows per state section, the LIFE builder, the path-tracer switch
export default {
 key: 'tracks',
 defaults: { nature: { tracks: true, trackN: 3 } },
 lim: { nature: { trackN: [0, 8] } },
 gui: {
  nature: (f, n) => {
   f.add(n, 'tracks').name('Tracks');
   f.add(n, 'trackN', ...LIM.nature.trackN, 1).name('  Count');
  }
 },
 life: ({ a, st }) => st && a.tr && lifeTracks(st.TR, st.ob, st.rho, a.tr, st.s)
};
