/* field/noise - fbm value noise Field over a square of the world. Pure integer hash (deterministic everywhere), no three.js. */
import { defineNode, num, int } from '../../core/define.js';
import { T } from '../../core/types.js';
import { TiledField } from '../../core/tiles.js';

const lat = (x, z, s) => {
 let h = Math.imul(x, 0x27d4eb2d) ^ Math.imul(z, 0x165667b1) ^ s;
 h = Math.imul(h ^ h >>> 15, 0x2c1b3c6d);
 h = Math.imul(h ^ h >>> 12, 0x297a2d39);
 return ((h ^ h >>> 15) >>> 0) / 4294967296;
};
const smooth = t => t * t * (3 - 2 * t);
const vnoise = (x, z, s) => {
 const ix = Math.floor(x);
 const iz = Math.floor(z);
 const fx = smooth(x - ix);
 const fz = smooth(z - iz);
 const a = lat(ix, iz, s);
 const b = lat(ix + 1, iz, s);
 const c = lat(ix, iz + 1, s);
 const d = lat(ix + 1, iz + 1, s);
 return (a + (b - a) * fx) * (1 - fz) + (c + (d - c) * fx) * fz;
};

export default defineNode({
 id: 'field.noise',
 title: 'Noise',
 domain: 'field',
 version: 1,
 cost: 'slow',
 inputs: {
  size: num(100, { min: 10, max: 400, unit: 'm' }),
  res: int(32, { min: 2, max: 128 }),
  scale: num(20, { min: 1, max: 100, unit: 'm' }),
  octaves: int(3, { min: 1, max: 6 }),
  gain: num(0.5, { min: 0.1, max: 0.9 })
 },
 outputs: { field: T.Field },
 examples: [{ params: { res: 2, octaves: 1 }, expect: o => o.field.nx === 2 || 'res not honoured' }],
 run(i, ctx) {
  const s = (ctx.rng() * 4294967296) | 0;
  const n = Math.max(1, Math.round(i.res));
  const f = new TiledField({ nx: n, nz: n, x0: -i.size / 2, z0: -i.size / 2, cell: i.size / n, tile: 16 });
  const oct = Math.max(1, Math.round(i.octaves));
  f.fill((x, z) => {
   let a = 1;
   let fr = 1 / Math.max(i.scale, 1e-3);
   let sum = 0;
   let norm = 0;
   for (let o = 0; o < oct; o++) {
    sum += a * vnoise(x * fr, z * fr, s + o * 101);
    norm += a;
    a *= i.gain;
    fr *= 2;
   }
   return sum / norm;
  });
  f.takeDirty();
  return { field: f };
 }
});
