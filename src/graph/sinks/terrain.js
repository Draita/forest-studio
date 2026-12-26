/*
 * sinks/terrain.js - applies legacy.terrain (+ legacy.erosion) outputs to the scene. The only place the terrain grid touches three.js.
 * Mirrors the terrain half of main.js buildTerrain() (lines 643-672 and 683), same order, same calls.
 *
 * ctx (the integration step builds it once from main.js / terrainField.js, so this file imports nothing from them):
 *   S, createNoise2D, mul, terrain (the Mesh), shore (Group), GT, snowLook, buildFar, Hg, tCol, carve, skirtMat,
 *   tf: { setNoise, setBank, setSink, scDec, getScKey, setScKey }       (terrainField.js)
 * Call order of a rebuild:  terrain.apply -> water.apply (plane + shore, sinks/water.js) -> terrain.applyStreams -> rebuild objects -> atmosphere.applyFog
 * Before apply() the graph has run legacy.erosion (GT.prep) and legacy.terrain.
 */
import * as THREE from 'three/webgpu';
import { MF } from '../../macro/field.js';

/* before the nodes run: buildTerrain's head (the field's noise, bank, sink and sculpt cache that H reads, so a painted lake re-preps on the new seed) */
export function prelude(ctx) {
 const { S, tf } = ctx;
 const T = S.terrain;
 ctx.snowLook();
 tf.setBank(null);
 tf.setSink(null);
 tf.setNoise(ctx.createNoise2D(ctx.mul(T.seed * 7919)));
 if (T.sculpt !== tf.getScKey()) {
  tf.scDec(T.sculpt);
  tf.setScKey(T.sculpt);
 }
}

export function apply(outputs, ctx) {
 const { S, terrain } = ctx;
 const T = S.terrain;
 const m = outputs.mesh;
 const g = new THREE.BufferGeometry();
 g.setAttribute('position', new THREE.BufferAttribute(m.position.slice(), 3));
 g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(m.position.length), 3));
 g.setAttribute('uv', new THREE.BufferAttribute(m.uv.slice(), 2));
 g.setAttribute('color', new THREE.BufferAttribute(m.attrs.color.slice(), 3));
 g.setIndex(new THREE.BufferAttribute(m.index.slice(), 1));
 const gr = m.attrs.groups;
 for (let k = 0; k < gr.length; k += 3) g.addGroup(gr[k], gr[k + 1], gr[k + 2]);
 ctx.buildFar(T.seed);
 g.userData.base = Float32Array.from(g.attributes.position.array);
 ctx.GT.fairBanks?.(g.userData.base); /* a macro river's banks (none: nothing changes), smoothed along the water (carve() copies base into the drawn grid) */
 terrain.geometry.dispose();
 terrain.geometry = g;
 ctx.carve();
}

/* stream and river ribbons + ice (gen/terrain.js GT.build, three.js); after water.apply, which clears the shore group */
export function applyStreams(outputs, ctx) {
 const T = ctx.S.terrain;
 /* with the 10 km world on, the window's rivers come from the macro world (field.js riverT), not from the scene's own stream / river switches */
 if (MF.M ? MF.riv : T.stream || T.river) ctx.GT.build({ THREE, group: ctx.shore, Hg: ctx.Hg, tCol: ctx.tCol, snow: ctx.skirtMat(), bank: MF.M && ctx.riverMat?.(), base: ctx.terrain.geometry.userData.base, carve: ctx.carve });
}

export function dispose() {
 /* the terrain mesh, shore group and GT state belong to main.js; nothing owned here */
}
