/*
 * ground-frost-check - the pure frost maths (src/graph/lib/frostPlace.js, the code of the ground.frost node) equals the original gen/frost.js.
 *   always      icePoints / icicleArrays / frostTintInto / cardRime on synthetic overhangs and water banks, hashed against tools/graph/ground-golden.json (made from the original with --bless)
 *   when FOREST_THREE=<a node_modules/three folder> is set: the frozen original (ref/frost.ref.js) and the real src/gen/frost.js run on a three.js scene (a table, rocks, a lake bank,
 *     grass and a fence with vertex colours); icicle mesh arrays and tinted colours must be identical
 *   node tools/graph/ground-frost-check.mjs [--bless]
 */
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { register } from 'node:module';
import { pathToFileURL } from 'node:url';
import { rootDir } from './loadNodes.mjs';

const THREE = process.env.FOREST_THREE;
if (THREE) register('./floorLoader.mjs', import.meta.url);
const imp = p => import(pathToFileURL(join(rootDir, p)).href);
const { hashAny } = await imp('src/graph/core/types.js');
const F = await imp('src/graph/lib/frostPlace.js');
const bless = process.argv.includes('--bless');
const GOLD = join(rootDir, 'tools/graph/ground-golden.json');
const gold = existsSync(GOLD) ? JSON.parse(readFileSync(GOLD, 'utf8')) : {};
const fails = [];
const fail = m => {
 fails.push(m);
 console.error('FAIL ' + m);
};
const gate = (key, v) => {
 const h = hashAny(v);
 if (bless) gold[key] = h;
 else if (gold[key] !== h) fail(key + ': hash differs from the original');
};

/* a slab at height y (downward face over open air) as plain arrays + a column-major translation matrix */
const slab = (w, d, t) => {
 const x = w / 2;
 const z = d / 2;
 const P = new Float32Array([-x, 0, -z, x, 0, -z, x, 0, z, -x, 0, z, -x, t, -z, x, t, -z, x, t, z, -x, t, z]);
 const I = new Uint16Array([0, 2, 1, 0, 3, 2, 4, 5, 6, 4, 6, 7, 0, 1, 5, 0, 5, 4, 1, 2, 6, 1, 6, 5, 2, 3, 7, 2, 7, 6, 3, 0, 4, 3, 4, 7]);
 return { P, I };
};
const mat = (x, y, z) => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1];
const ht = (x, z) => 0.05 * Math.sin(x * 0.3) + 0.04 * z * 0.1;
const wet = (x, z) => x > 14 + Math.sin(z * 0.2);
const bankHt = (x, z) => (x > 12 ? -0.8 : 0.1 * Math.sin(z * 0.3));
const mk = (tx, ty, tz, w, d) => {
 const s = slab(w, d, 0.12);
 return { P: s.P, I: s.I, M: mat(tx, ty, tz) };
};
const jobs = [[[mk(2, 1.2, 1, 2.2, 1.4)], 18], [[mk(-3, 0.9, 4, 1.4, 1.4), mk(-3, 1.6, 4, 0.6, 0.6)], 18], [[mk(5, 0.5, -2, 1, 1)], 6]];
let n = 0;
for (const [seed, amt] of [[11, 1], [12, 0.5], [13, 0.9]]) {
 for (const [tag, h] of [['plain', ht], ['bank', bankHt]]) {
  const pts = F.icePoints({ jobs, cam: { x: 5, z: 0 }, ht: h, wet, amt, seed });
  n += pts.length;
  gate(`frost pts ${tag} ${seed}`, pts);
  gate(`frost geo ${tag} ${seed}`, F.icicleArrays(pts));
 }
}
if (!n) fail('no icicles placed by the synthetic scenes');
const c0 = Float32Array.from({ length: 90 }, (_, i) => 0.3 + 0.01 * (i % 17));
const Pg = Float32Array.from({ length: 90 }, (_, i) => Math.sin(i * 1.7) * 2 + i * 0.01);
const Ng = Float32Array.from({ length: 90 }, (_, i) => Math.cos(i * 0.9));
for (const [kind, k] of [[0, 0.7], [1, 0.9], [1, 0.2]]) {
 const out = new Float32Array(90);
 F.frostTintInto(out, c0, Pg, kind ? Ng : null, k, kind, 0.4, -1, 5, [0.82, 0.845, 0.87]);
 gate(`frost tint ${kind} ${k}`, Array.from(out));
}
gate('frost cardRime', Array.from({ length: 40 }, (_, i) => F.cardRime(Math.sin(i), i / 40, Math.cos(i * 1.3), 2, 8)));
/* plasterInto vs the original sinks/wind.js windCol loop (verbatim, on arrays instead of BufferAttribute getters) */
const { plasterInto } = await imp('src/graph/lib/plasterBake.js');
const { sstep } = await imp('src/lib/util.js');
const origCol = (c0, P, N, kind, k, ST, R, bb) => {
 const out = new Float32Array(c0.length);
 const wc = Math.cos(0.52);
 const ws = Math.sin(0.52);
 const top = bb.maxY || 1;
 const rad = Math.max(bb.maxX, -bb.minX, bb.maxZ, -bb.minZ) || 1;
 for (let i = 0; i < P.length / 3; i++) {
  const x = P[i * 3];
  const y = P[i * 3 + 1] / top;
  const z = P[i * 3 + 2];
  const q = i * 3;
  if (kind) {
   const f = 1 + k * 0.35 * sstep(0.05, 0.7, (x * wc + z * ws) / (Math.hypot(x, z) + 0.02 * top)) * sstep(0.1, 0.6, y);
   const rm = R ? Math.min(0.7, R * 0.6 * F.cardRime(x, y, z, rad, top)) : 0;
   for (let d = 0; d < 3; d++) {
    const v = c0[q + d] * f;
    out[q + d] = v + (1.7 - v) * rm;
   }
  } else {
   const w = Math.min(0.7, k * sstep(0.1, 0.7, N[q] * wc + N[q + 2] * ws) * sstep(-0.6, 0.1, N[q + 1]) * sstep(0.02, 0.12, y) * (0.55 + 0.45 * Math.sin(((x * 9.1) / top) * 10 + y * 23) * Math.sin(((z * 8.7) / top) * 10 - y * 19)));
   for (let d = 0; d < 3; d++) out[q + d] = c0[q + d] + (ST - c0[q + d]) * w;
  }
 }
 return out;
};
const bb = { minX: -1.2, maxX: 1.4, minY: 0, maxY: 6, minZ: -1, maxZ: 1.1 };
for (const [kind, k, ST, R] of [[0, 0.6, 2.3, 0], [0, 0.3, 7, 0], [1, 0.5, 0, 0.4], [1, 0.2, 0, 0]]) {
 const a = new Float32Array(90);
 plasterInto(a, c0, Pg, Ng, kind, k, ST, R, bb);
 if (hashAny(Array.from(a)) !== hashAny(Array.from(origCol(c0, Pg, Ng, kind, k, ST, R, bb)))) fail(`plasterInto kind ${kind} differs from the original windCol`);
}
console.log(`ground-frost-check: icePoints 6 cases (${n} icicles), tints, cardRime`);

if (THREE) {
 const T = await import(pathToFileURL(join(THREE, 'build/three.module.js')).href);
 const ref = await imp('tools/graph/ref/frost.ref.js');
 const real = await imp('src/gen/frost.js');
 const scene = () => {
  const objs = new T.Group();
  const prop = new T.Group();
  prop.userData = { kind: 'prop', p: {} };
  const mat0 = new T.MeshBasicMaterial();
  for (const [x, y, z, w, d] of [[2, 1.2, 1, 2.2, 1.4], [-3, 0.9, 4, 1.4, 1.4]]) {
   const g = new T.BoxGeometry(w, 0.12, d);
   g.translate(x, y, z);
   const col = new Float32Array(g.attributes.position.count * 3).fill(0.4);
   g.setAttribute('color', new T.BufferAttribute(col, 3));
   const m = new T.Mesh(g, mat0);
   prop.add(m);
  }
  objs.add(prop);
  const rocks = new T.Group();
  rocks.userData = { kind: 'scatter', p: { type: 'rocks' } };
  const inner = new T.Group();
  const rg = new T.BoxGeometry(1.2, 0.3, 0.8);
  inner.userData.lod = { geo: rg, M: [new T.Matrix4().makeTranslation(4, 0.6, -2), new T.Matrix4().makeTranslation(-5, 0.7, 3)] };
  rocks.add(inner);
  objs.add(rocks);
  return objs;
 };
 const dump = f => {
  const o = f.iceLife({ objs: scene(), cam: new T.Vector3(0, 0, 0), Ht: bankHt, wet, amt: 1, seed: 77 });
  return o && { p: Array.from(o.geometry.attributes.position.array), c: Array.from(o.geometry.attributes.color.array), i: Array.from(o.geometry.index.array) };
 };
 const a = dump(ref);
 const b = dump(real);
 if (!a || !a.p.length) fail('the original placed no icicles on the three.js scene');
 else if (hashAny(a) !== hashAny(b)) fail('iceLife differs from the original');
 for (const kind of [0, 1]) {
  const tint = f => {
   const g = new T.BoxGeometry(1, 2, 1);
   g.setAttribute('color', new T.BufferAttribute(new Float32Array(g.attributes.position.count * 3).fill(0.35), 3));
   f.frostTint(g, 0.8, kind, 0.3);
   return Array.from(g.attributes.color.array);
  };
  if (hashAny(tint(ref)) !== hashAny(tint(real))) fail('frostTint kind ' + kind + ' differs from the original');
 }
 if (ref.cardRime(0.3, 0.6, -0.2, 2, 6) !== real.cardRime(0.3, 0.6, -0.2, 2, 6)) fail('cardRime differs');
 console.log(`ground-frost-check: original vs gen/frost.js (${a?.i.length / 3 | 0} icicle triangles)`);
} else console.log('ground-frost-check: FOREST_THREE not set, original comparison skipped (golden hashes only)');

if (bless) {
 writeFileSync(GOLD, JSON.stringify(gold, null, 1) + '\n');
 console.log('blessed ' + GOLD);
}
if (fails.length) {
 console.error(`ground-frost-check: ${fails.length} failure(s)`);
 process.exit(1);
}
console.log('ground-frost-check: ok');
process.exit(0);
