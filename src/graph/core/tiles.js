/*
 * tiles.js - tiled scalar Field storage (pure, no three.js).
 *
 *   new TiledField({ nx, nz, x0, z0, cell, tile, fill })
 *     nx, nz   cells along x / z.   x0, z0  world corner.   cell  metres per cell.   tile  tile edge in cells (32).
 *     Cell (ix, iz) is centred at (x0 + (ix + .5) * cell, z0 + (iz + .5) * cell).
 *   f.sample(x, z)            bilinear, clamped at the edges (world coords)
 *   f.get(ix, iz) / f.set(ix, iz, v)   clamped read / write (write marks the tile dirty)
 *   f.fill((x, z, ix, iz) => v, rect?)  fill all cells, or only cells touching the world rect
 *   f.markDirty(rect) / f.takeDirty()   dirty tiles + union world rect {x0,z0,x1,z1}; takeDirty() clears
 *   f.toFlat() / TiledField.fromFlat(Float32Array, opts)
 *   f.clone(), f.bytes, f.toPlain() / TiledField.fromPlain(p)   (plain form is structured-clone safe, used by the worker)
 * Rect helpers: rectUnion(a, b), rectHit(a, b).
 */
export const rectUnion = (a, b) => !a ? b && { ...b } : !b ? { ...a } : { x0: Math.min(a.x0, b.x0), z0: Math.min(a.z0, b.z0), x1: Math.max(a.x1, b.x1), z1: Math.max(a.z1, b.z1) };
export const rectHit = (a, b) => a.x0 < b.x1 && b.x0 < a.x1 && a.z0 < b.z1 && b.z0 < a.z1;

export class TiledField {
 constructor({ nx = 1, nz = 1, x0 = 0, z0 = 0, cell = 1, tile = 32, fill = 0 } = {}) {
  this.nx = nx | 0;
  this.nz = nz | 0;
  this.x0 = x0;
  this.z0 = z0;
  this.cell = cell;
  this.tile = tile | 0;
  this.ntx = Math.ceil(this.nx / this.tile);
  this.ntz = Math.ceil(this.nz / this.tile);
  this.tiles = [];
  for (let i = 0; i < this.ntx * this.ntz; i++) this.tiles.push(new Float32Array(this.tile * this.tile).fill(fill));
  this._dirty = new Set();
 }
 get bytes() { return this.tiles.length * this.tile * this.tile * 4; }
 get(ix, iz) {
  ix = ix < 0 ? 0 : ix >= this.nx ? this.nx - 1 : ix;
  iz = iz < 0 ? 0 : iz >= this.nz ? this.nz - 1 : iz;
  const T = this.tile;
  return this.tiles[((iz / T) | 0) * this.ntx + ((ix / T) | 0)][(iz % T) * T + (ix % T)];
 }
 set(ix, iz, v) {
  if (ix < 0 || iz < 0 || ix >= this.nx || iz >= this.nz) return;
  const T = this.tile;
  const ti = ((iz / T) | 0) * this.ntx + ((ix / T) | 0);
  this.tiles[ti][(iz % T) * T + (ix % T)] = v;
  this._dirty.add(ti);
 }
 sample(x, z) {
  const u = (x - this.x0) / this.cell - 0.5;
  const v = (z - this.z0) / this.cell - 0.5;
  if (u !== u || v !== v) return 0;
  const ix = Math.floor(u);
  const iz = Math.floor(v);
  const fx = u - ix;
  const fz = v - iz;
  const a = this.get(ix, iz);
  const b = this.get(ix + 1, iz);
  const c = this.get(ix, iz + 1);
  const d = this.get(ix + 1, iz + 1);
  return (a + (b - a) * fx) * (1 - fz) + (c + (d - c) * fx) * fz;
 }
 cellRange(r) {
  const c = this.cell;
  return [Math.max(0, Math.floor((r.x0 - this.x0) / c)), Math.max(0, Math.floor((r.z0 - this.z0) / c)), Math.min(this.nx - 1, Math.floor((r.x1 - this.x0) / c)), Math.min(this.nz - 1, Math.floor((r.z1 - this.z0) / c))];
 }
 fill(fn, rect) {
  const [a, b, c, d] = rect ? this.cellRange(rect) : [0, 0, this.nx - 1, this.nz - 1];
  for (let iz = b; iz <= d; iz++) for (let ix = a; ix <= c; ix++) this.set(ix, iz, fn(this.x0 + (ix + 0.5) * this.cell, this.z0 + (iz + 0.5) * this.cell, ix, iz));
  return this;
 }
 markDirty(rect) {
  const [a, b, c, d] = this.cellRange(rect);
  const T = this.tile;
  for (let tz = (b / T) | 0; tz <= ((d / T) | 0); tz++) for (let tx = (a / T) | 0; tx <= ((c / T) | 0); tx++) this._dirty.add(tz * this.ntx + tx);
 }
 takeDirty() {
  if (!this._dirty.size) return null;
  const T = this.tile;
  const tiles = [...this._dirty].sort((p, q) => p - q);
  let rect = null;
  for (const t of tiles) {
   const x0 = this.x0 + (t % this.ntx) * T * this.cell;
   const z0 = this.z0 + ((t / this.ntx) | 0) * T * this.cell;
   rect = rectUnion(rect, { x0, z0, x1: x0 + T * this.cell, z1: z0 + T * this.cell });
  }
  this._dirty.clear();
  return { tiles, rect };
 }
 toFlat() {
  const out = new Float32Array(this.nx * this.nz);
  for (let iz = 0; iz < this.nz; iz++) for (let ix = 0; ix < this.nx; ix++) out[iz * this.nx + ix] = this.get(ix, iz);
  return out;
 }
 static fromFlat(data, o) {
  const f = new TiledField(o);
  for (let iz = 0; iz < f.nz; iz++) for (let ix = 0; ix < f.nx; ix++) f.tiles[((iz / f.tile) | 0) * f.ntx + ((ix / f.tile) | 0)][(iz % f.tile) * f.tile + (ix % f.tile)] = data[iz * f.nx + ix];
  return f;
 }
 meta() { return [this.nx, this.nz, this.x0, this.z0, this.cell, this.tile]; }
 hashParts() { return [this.meta(), ...this.tiles]; }
 clone() {
  const f = new TiledField({ nx: this.nx, nz: this.nz, x0: this.x0, z0: this.z0, cell: this.cell, tile: this.tile });
  f.tiles = this.tiles.map(t => t.slice());
  return f;
 }
 toPlain() { return { nx: this.nx, nz: this.nz, x0: this.x0, z0: this.z0, cell: this.cell, tile: this.tile, tiles: this.tiles }; }
 static fromPlain(p) {
  const f = new TiledField({ nx: p.nx, nz: p.nz, x0: p.x0, z0: p.z0, cell: p.cell, tile: p.tile });
  f.tiles = p.tiles;
  return f;
 }
}
