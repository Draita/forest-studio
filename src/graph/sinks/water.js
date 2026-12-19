/*
 * sinks/water.js - applies legacy.water outputs: the round lake plane + material numbers and the lake-bank shore skirt.
 * Mirrors main.js buildTerrain() lines 664-682, same order. The painted-lake masks (outputs.mask / outputs.ice) are not used here:
 * water.js still reads S.terrain.water / frozen itself until the lake nodes are split.
 *
 * ctx: S, THREE-free: water (Mesh), shore (Group), waterMat, waterPT, buildShore, clear, circle(r, segments) -> CircleGeometry rotated flat
 * (the caller passes `circle` so this file needs no three import: (r, n) => new THREE.CircleGeometry(r, n).rotateX(-Math.PI / 2))
 */
export function apply(outputs, ctx) {
 const { water, waterMat } = ctx;
 const T = ctx.S.terrain;
 const l = outputs.lake.items[0];
 water.visible = l.visible;
 water.geometry.dispose();
 water.geometry = ctx.circle(l.radius, l.segments);
 water.position.set(l.x, l.y, l.z);
 waterMat.userData.c = l.color;
 if (!waterMat.transmission) waterMat.color.setScalar(waterMat.userData.c);
 waterMat.userData.r = l.roughness;
 waterMat.userData.ns = l.ripple;
 waterMat.normalMap.repeat.setScalar((2 * l.radius) / 2.6); /* ripple tile ~2.6 m over the disc uv (2 x radius wide) at any lake size; painted lakes share the disc's uv scale. The roughness map is one patch over the disc, not tiled */
 ctx.waterPT(!!waterMat.transmission);
 ctx.clear(ctx.shore);
 if (T.lake) ctx.buildShore(T);
}

export function dispose() {
 /* the water mesh and materials belong to main.js / water.js */
}
