/*
 * heightField.js - a Field whose sample(x, z) is an analytic function (pure, no three.js).
 * This is "H becomes a Field sampler": the fine terrain nodes (terrain/noise, shape, sculpt, riverCarve) each return one, stacking
 * the same arithmetic as terrainField.js H(), so sample() gives the exact height at any point, not a bilinear grid value.
 * It still is a TiledField (301 x 301 vertices of the 3 m terrain grid, same layout as legacy.terrain `height`), so every Field
 * consumer works: the grid is baked lazily, only when get() / tiles / toPlain() / clone() asks for it.
 *   new HeightField(fn, key)   fn(x, z) -> height;  key: array that identifies the function (params + upstream keys), used as its hash
 *   hf.sample(x, z)            fn(x, z)
 *   keyOf(field)               hf.key, or a content hash for ordinary Fields
 *   asFn(field)                (x, z) => height of a HeightField (analytic) or any other Field (bilinear)
 *   gridOf(field)              the 301 x 301 vertex values as a Float32Array, or null for a Field of another size
 * The grid is a snapshot: after a worker transfer only the grid survives (sample() turns bilinear, exact on the vertices).
 */
import { TiledField } from '../core/tiles.js';
import { hashAny } from '../core/types.js';

const GRID = { nx: 301, nz: 301, x0: -451.5, z0: -451.5, cell: 3, tile: 32 };

export class HeightField extends TiledField {
 constructor(fn, key = []) {
  super(GRID);
  this.fn = fn;
  this.key = hashAny(key);
  this.baked = false;
 }
 sample(x, z) {
  return this.fn(x, z);
 }
 bake() {
  if (this.baked) return;
  this.baked = true;
  this.fill((x, z) => this.fn(x, z));
  this.takeDirty();
 }
 get(ix, iz) {
  this.bake();
  return super.get(ix, iz);
 }
 hashParts() {
  return ['HeightField', this.key];
 }
 toPlain() {
  this.bake();
  return super.toPlain();
 }
 /* a baked plain TiledField copy: fn / key must not survive, or sample() would keep returning the source height and the cache key would match it */
 clone() {
  this.bake();
  return super.clone();
 }
 toFlat() {
  this.bake();
  return super.toFlat();
 }
}

export const keyOf = f => (f && f.key !== undefined ? f.key : hashAny(f));
export const asFn = f => (f instanceof HeightField ? f.fn : (x, z) => f.sample(x, z));
export const gridOf = f => (f && f.nx === 301 && f.nz === 301 ? f.toFlat() : null);
