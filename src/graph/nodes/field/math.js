/* field/math - combine Field a with Field b (or the number k when b is unlinked). Output follows a's grid. */
import { defineNode, num, enumOf } from '../../core/define.js';
import { T } from '../../core/types.js';

const OPS = {
 add: (a, b) => a + b,
 sub: (a, b) => a - b,
 mul: (a, b) => a * b,
 min: Math.min,
 max: Math.max
};

export default defineNode({
 id: 'field.math',
 title: 'Field Math',
 domain: 'field',
 version: 1,
 cost: 'fast',
 inputs: {
  a: T.Field,
  b: T.Field,
  op: enumOf(Object.keys(OPS), 'add'),
  k: num(0, { min: -10, max: 10 })
 },
 outputs: { field: T.Field },
 run(i) {
  const f = i.a.clone();
  const op = OPS[i.op] || OPS.add;
  /* an unlinked b is the 1x1 default Field: use k instead */
  const useB = !(i.b.nx === 1 && i.b.nz === 1);
  f.fill((x, z, ix, iz) => op(i.a.get(ix, iz), useB ? i.b.sample(x, z) : i.k));
  f.takeDirty();
  return { field: f };
 }
});
