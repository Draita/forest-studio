/*
 * sinks/atmosphere.js - applies legacy.fog / legacy.snowfall outputs: writes the Volume item back into S and runs today's applyFog() / buildSnow()
 * (fog.js owns the fog volume mesh, the scene fog uniforms and the flake InstancedMesh).
 *
 * ctx: S, applyFog (fog.js), buildSnow (fog.js)
 * outputs may hold either or both of { fog, snow }; call after the terrain rebuild (applyFog lifts the slabs over Ht).
 */
const take = (dst, item) => {
 const { kind, ...rest } = item;
 Object.assign(dst, rest);
};

export function apply(outputs, ctx) {
 if (outputs.fog) {
  take(ctx.S.fog, outputs.fog.items[0]);
  ctx.applyFog();
 }
 if (outputs.snow) {
  take(ctx.S.snowfall, outputs.snow.items[0]);
  ctx.buildSnow();
 }
}

export function dispose() {
 /* fog.js owns the fog mesh and the flakes (buildSnow disposes the old flake mesh itself) */
}
