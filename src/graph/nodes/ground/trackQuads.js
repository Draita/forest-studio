/* ground.trackQuads - animal trails and their footprint quads as flat arrays { P, U, C, I } (positions, uvs, colours, indices), no three.js (lib/trackPlace.js trackQuads, the pure half of
   features/tracks.js lifeTracks). The sink builds the print mesh. Inputs: stands (per-layer tree rows), height / wet / tint (functions or Fields; tint -> [r,g,b]), cam {x,z}, life (amount),
   snow {on, count} (S.snowfall), seed. */
import { defineNode, num } from '../../core/define.js';
import { T } from '../../core/types.js';
import { standCtx, trackQuads } from '../../lib/trackPlace.js';
import { legacyHost } from '../../lib/legacyHost.js';

const fn = (f, d) => (f && typeof f.sample === 'function' ? (x, z) => f.sample(x, z) : typeof f === 'function' ? f : () => d);

export default defineNode({
 id: 'ground.trackQuads',
 title: 'Track Quads',
 domain: 'ground',
 version: 1,
 cost: 'slow',
 inputs: { stands: T.Any, height: T.Any, wet: T.Any, tint: T.Any, cam: T.Any, env: T.Any, life: T.Any, snow: T.Any, seed: num(0, { min: 0, max: 1e9 }), amount: num(1, { min: 0, max: 4 }) },
 outputs: { quads: T.Any },
 run(i) {
  const stands = Array.isArray(i.stands) ? i.stands : [];
  const env = i.env ?? legacyHost().ground?.() ?? {};
  const { TR, ob, rho } = standCtx(stands, env.obstacles?.() ?? []);
  /* life.a.tr = the tracks amount legacy.life scaled by the nature amount (what lifeTracks gets as n); without life: this node's own `amount` */
  const n = typeof i.life?.a?.tr === 'number' ? i.life.a.tr : i.amount;
  const cam = i.cam ?? env.cam ?? { x: 0, z: 0 };
  const quads = trackQuads({ TR, ob, rho, n, sd: env.seed ?? i.seed, cam, snowOn: !!(i.snow ?? env.snow)?.on, snowCount: (i.snow ?? env.snow)?.count ?? 0, wet: fn(i.wet ?? env.wet, false), ht: fn(i.height ?? env.ht, 0), tcol: fn(i.tint ?? env.tint, [0.8, 0.8, 0.85]) });
  return { quads };
 }
});
