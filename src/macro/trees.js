// Macro tree placement: pure (no three.js, no DOM), runs in Node and a Worker. See docs/giant-forest-plan.md 4a-4c, G3, G9.
// Matern type II thinning on a global 2 m candidate grid. Every candidate blocks; it survives if it passes the density test p
// and no higher-priority candidate lies within its own species spacing. Local rule: chunks agree with no shared state.
import { vn, SP, SPECIES } from '../gen/forest.js';
import { mul } from '../lib/util.js';

const cl = (v, a, b) => Math.min(b, Math.max(a, v));
const ss = (a, b, x) => {
 const t = cl((x - a) / (b - a), 0, 1);
 return t * t * (3 - 2 * t);
};
const fr = v => v - Math.floor(v);
const fbm = (x, z, s) => vn(x, z, s) * 0.65 + vn(x * 2.1 + 7, z * 2.1, s + 1) * 0.35;
const TAU = Math.PI * 2;
export const ROW = 8; // [x, y, z, yaw, scale, shape, species, flags]; y = S.M (relative height)
export const FLAG = { VET: 1, SNAG: 2, KRUM: 4, BIRCH_GROUP: 8, WIDE: 16 };
export const SHAPES_PER_SPECIES = 3; // shape = species * 3 + 0..2; snag shapes are 15 and 16 (17 shapes in all)
const PAD = 6.5; // birch group radius: survivors this far outside the chunk can still spawn children inside it
const BPAD = 5; // cells beyond the survivor pad, enough to see every blocker (7 m spacing max)
const CELL = 2;
const D = 8;

// clump noise of forest.js:143 plus 150 m stands and 600 m patches, normalised to mean 1 (sampled once, seed-free)
const clump0 = (x, z, s) =>
 cl(0.55 + 0.45 * fbm(x / 26 + 3, z / 26, 33 + s), 0.1, 1) * cl(0.6 + 0.6 * fbm(x / 150, z / 150, 41 + s), 0.1, 1.5) * cl(0.65 + 0.7 * fbm(x / 600, z / 600, 47 + s), 0.1, 1.6);
let CM = 0;
for (let n = 0; n < 4000; n++) CM += clump0(n * 37.31 + 11, n * 53.17 - 5000 * ((n * 7) % 13), 0);
CM /= 4000;
const clump = (x, z, s) => clump0(x, z, s) / CM;

// species at a point: altitude zones on aEff (true altitude + wobble + aspect shift), 20 m transitions
function pickSpecies(u, aEff, water, burn) {
 const z = fr(u * 131.7),
  v = fr(u * 977.3);
 if (burn && v < 0.7) return 3;
 const pLow = 1 - ss(490, 510, aEff),
  pHigh = ss(890, 910, aEff);
 if (aEff < 900 && water < 8 && fr(u * 17.9) < 0.6) return 4;
 if (z < pLow) return v < 0.7 ? 1 : 2;
 if (z > 1 - pHigh) return 0;
 return v < 0.35 ? 0 : v < 0.75 ? 1 : v < 0.9 ? 2 : 3;
}

export function chunkTrees(world, S, x0, z0, size) {
 const { seed, cover, treeline: TL, windDir = 0 } = world,
  s = seed & 0xffff,
  flat = !!world.noClump;
 const si0 = Math.floor((x0 - PAD) / CELL),
  si1 = Math.floor((x0 + size + PAD) / CELL),
  sj0 = Math.floor((z0 - PAD) / CELL),
  sj1 = Math.floor((z0 + size + PAD) / CELL),
  ei0 = si0 - BPAD,
  ej0 = sj0 - BPAD,
  W = si1 + BPAD - ei0 + 1,
  H = sj1 + BPAD - ej0 + 1;
 // hashed draws per cell: 0 rx, 1 rz, 2 priority, 3 density, 4 species, 5 spacing, 6 extras, 7 child seed
 const Dr = new Float64Array(W * H * D);
 for (let j = 0; j < H; j++) {
  for (let i = 0; i < W; i++) {
   const r = mul(seed ^ Math.imul(ei0 + i, 73856093) ^ Math.imul(ej0 + j, 19349663)),
    o = (j * W + i) * D;
   for (let k = 0; k < D; k++) Dr[o + k] = r();
  }
 }
 const px = (i, o) => (ei0 + i + Dr[o]) * CELL;
 const pz = (j, o) => (ej0 + j + Dr[o + 1]) * CELL;
 const sv = [], // survivors in the pad: [x, z, species, pri, flags, k, shape, birchGroupSeed or -1]
  grid = new Map();
 for (let j = sj0 - ej0; j <= sj1 - ej0; j++) {
  for (let i = si0 - ei0; i <= si1 - ei0; i++) {
   const o = (j * W + i) * D,
    x = px(i, o),
    z = pz(j, o),
    uDen = Dr[o + 3],
    uSp = Dr[o + 4],
    uX = Dr[o + 6];
   const c = flat ? 1 : clump(x, z, s),
    mead = ss(-0.34, -0.37, fbm(x / 220 + 5, z / 220, 71 + s)),
    mv = mead > 0.5 && uX < 2e-4; // a lone veteran in a meadow, about 1 per 2 ha
   if (!mv && uDen >= cover * c) continue;
   const R = S.region(x, z),
    alt = S.alt(x, z),
    slope = S.slope(x, z),
    burn = R.kind === 'burn' && R.disturbance > 0.5,
    wt = R.kind === 'windthrow' && R.disturbance > 0.5,
    water = S.water(x, z),
    rock = S.rock(x, z),
    av = S.avalanche(x, z);
   const wob = 40 * vn(x / 90, z / 90, s + 5),
    aEff = alt + 100 * Math.cos((S.aspect(x, z) * Math.PI) / 180) * Math.min(1, slope / 0.2) + wob,
    aT = aEff + 40 * vn(x / 110, z / 110, s + 9) - wob;
   const kr = ss(TL - 10, TL + 10, aT),
    fade = 1 - ss(TL + 100, TL + 150, aT),
    zf = 1 - kr + kr * 0.15 * fade;
   if (zf <= 0) continue;
   const isK = fr(uSp * 53.1) * zf < kr * 0.15 * fade;
   const sp = isK ? 0 : pickSpecies(uSp, aEff, water, burn);
   // edges of contrast: water, rock/steep and avalanche gullies cut p to 0 over 3-6 m; meadows by noise
   const mk = (sp === 4 ? ss(1, 2.5, water) : ss(2, 5.5, water)) * (1 - ss(0.75, 0.85, slope)) * (1 - ss(0.4, 0.7, rock)) * (1 - ss(0.3, 0.6, av));
   let pn = c;
   if (wt) pn *= 1 - 0.9 * ss(0.3, 0.5, fbm((Math.cos(windDir) * x + Math.sin(windDir) * z) / 160, (-Math.sin(windDir) * x + Math.cos(windDir) * z) / 25, 83 + s));
   if (burn) pn *= 0.45;
   const p = cover * pn * R.density * zf * mk * (1 - mead);
   if (mv ? mk < 0.5 : uDen >= p) continue;
   // Matern II: any candidate (passed or not) with higher priority inside this candidate's spacing blocks it
   const spc = SP[SPECIES[sp]],
    matN = 0.5 + 0.5 * cl(fbm(x / 150, z / 150, 61 + s) * 2, -1, 1),
    d = isK ? 1.5 : (spc.d[0] + (spc.d[1] - spc.d[0]) * Dr[o + 5]) * (0.85 + 0.15 * matN),
    pr = Dr[o + 2],
    nc = Math.ceil(d / CELL) + 1;
   let blocked = false;
   for (let b = j - nc; b <= j + nc && !blocked; b++) {
    for (let a = i - nc; a <= i + nc; a++) {
     if (a === i && b === j) continue;
     const q = (b * W + a) * D;
     if (Dr[q + 2] > pr && Math.hypot(px(a, q) - x, pz(b, q) - z) < d) {
      blocked = true;
      break;
     }
    }
   }
   if (blocked) continue;
   // size: stand maturity, edge gradient (k x 0.6-1 where p is low), veterans x1.2-1.35
   let flags = isK ? FLAG.KRUM : 0,
    hgt = spc.h * (0.16 + 0.84 * (0.6 + 0.4 * ss(-0.3, 0.5, fbm(x / 150, z / 150, 61 + s)))) * Math.exp(0.17 * (Dr[o + 6] * 2 - 1));
   hgt *= 0.6 + 0.4 * ss(0.1, 0.7, pn * R.density);
   if (isK) hgt = 1 + 2 * fr(uX * 91.7);
   const u2 = fr(uX * 997.13),
    u3 = fr(uX * 7717.7);
   if (!isK && (mv || u3 < 0.01)) {
    hgt *= 1.2 + 0.15 * u2;
    flags |= FLAG.VET | (mv ? FLAG.WIDE : 0);
   }
   let shape = sp * SHAPES_PER_SPECIES + Math.floor(u2 * SHAPES_PER_SPECIES);
   // snags: on crests within 150 m of the treeline, and 15 % in burns
   let snag = burn && fr(uX * 313.7) < 0.15;
   if (!snag && !isK && Math.abs(alt - TL) < 150 && fr(uX * 211.3) < 0.2) {
    const cv = (S.M(x + 8, z) + S.M(x - 8, z) + S.M(x, z + 8) + S.M(x, z - 8) - 4 * S.M(x, z)) / 64;
    snag = cv < -0.02;
   }
   if (snag) {
    flags |= FLAG.SNAG;
    shape = 15 + (u2 < 0.5 ? 0 : 1);
   }
   const k = cl(hgt / spc.real, 0.1, 1.6),
    clear = burn || pn * R.density < 0.3;
   const e = [x, z, sp, pr, flags, k, shape, !isK && !snag && clear && fr(uX * 53.9) < 0.35 ? Dr[o + 7] : -1];
   sv.push(e);
   const key = Math.floor(x / 2) + ',' + Math.floor(z / 2);
   if (!grid.has(key)) grid.set(key, []);
   grid.get(key).push(e);
  }
 }
 // output: survivors inside the chunk, then birch groups (2 or 4 birches 1.5-6 m from a survivor, >= 1.5 m from any survivor)
 const out = [],
  pri = [],
  inC = (x, z) => x >= x0 && x < x0 + size && z >= z0 && z < z0 + size;
 const push = (x, z, sp, kk, shape, flags, pr, yaw) => {
  out.push(x, S.M(x, z), z, yaw, kk, shape, sp, flags);
  pri.push(pr);
 };
 for (const e of sv) {
  const [x, z, sp, pr, flags, k, shape, cs] = e;
  if (inC(x, z)) push(x, z, sp, k, shape, flags, pr, mul(Math.floor(pr * 4294967296) ^ seed)() * TAU);
  if (cs < 0) continue;
  const g = mul(Math.floor(cs * 4294967296)),
   n = g() < 0.5 ? 2 : 4;
  for (let t = 0; t < n; t++) {
   const a = g() * TAU,
    rad = 1.5 + 4.5 * g(),
    bx = x + Math.cos(a) * rad,
    bz = z + Math.sin(a) * rad,
    bk = cl(0.3 + 0.5 * g(), 0.1, 1.6),
    by = g() * TAU,
    bs = 9 + Math.floor(g() * 3);
   if (!inC(bx, bz)) continue;
   let near = false;
   for (let a2 = -1; a2 <= 1 && !near; a2++) {
    for (let b2 = -1; b2 <= 1; b2++) {
     const L = grid.get(Math.floor(bx / 2) + a2 + ',' + (Math.floor(bz / 2) + b2));
     if (L && L.some(q => q !== e && Math.hypot(q[0] - bx, q[1] - bz) < 1.5)) {
      near = true;
      break;
     }
    }
   }
   if (!near) push(bx, bz, 3, bk, bs, FLAG.BIRCH_GROUP, pr * 0.5, by);
  }
 }
 const rows = new Float32Array(out);
 rows.pri = Float32Array.from(pri);
 return rows;
}

// 16 bytes per tree: x, y, z float32, then one uint32: yaw 9 bits | scale 10 (k x 600) | shape 5 | species 3 | flags 5
export function pack16(rows) {
 const n = rows.length / ROW,
  buf = new ArrayBuffer(n * 16),
  f = new Float32Array(buf),
  u = new Uint32Array(buf);
 for (let i = 0; i < n; i++) {
  const r = i * ROW;
  f[i * 4] = rows[r];
  f[i * 4 + 1] = rows[r + 1];
  f[i * 4 + 2] = rows[r + 2];
  u[i * 4 + 3] = ((Math.round((rows[r + 3] / TAU) * 512) & 511) | (Math.min(1023, Math.round(rows[r + 4] * 600)) << 9) | (rows[r + 5] << 19) | (rows[r + 6] << 24) | (rows[r + 7] << 27)) >>> 0;
 }
 return buf;
}

// forest.js pts rows [x, z, k, lean, yaw, bend, shape, sx, sy, sz], x/z relative to the window centre, grouped by species.
// Over the cap the lowest-priority trees go first. Returns { cx, cz, groups: { spruce: pts, ... }, total }.
export function windowPts(world, S, tileX0, tileZ0, size, cap = 6000) {
 const rows = chunkTrees(world, S, tileX0, tileZ0, size),
  n = rows.length / ROW,
  cx = tileX0 + size / 2,
  cz = tileZ0 + size / 2,
  idx = Array.from({ length: n }, (_, i) => i);
 if (n > cap) idx.sort((a, b) => rows.pri[b] - rows.pri[a]).length = cap;
 const groups = {};
 for (const i of idx) {
  const r = i * ROW,
   fl = rows[r + 7],
   g = mul(Math.imul(Math.round(rows[r] * 64), 73856093) ^ Math.imul(Math.round(rows[r + 2] * 64), 19349663) ^ world.seed),
   w = fl & FLAG.WIDE ? 1.25 + 0.2 * g() : 1;
  (groups[SPECIES[rows[r + 6]]] ??= []).push([
   +(rows[r] - cx).toFixed(2),
   +(rows[r + 2] - cz).toFixed(2),
   +rows[r + 4].toFixed(3),
   +((g() * 2 - 1) * 0.436).toFixed(3),
   +rows[r + 3].toFixed(3),
   +((g() * 2 - 1) * 0.05).toFixed(4),
   fl & FLAG.SNAG ? 100 + (rows[r + 5] - 15) : rows[r + 5] % SHAPES_PER_SPECIES,
   +((0.9 + g() * 0.2) * w).toFixed(3),
   +(0.85 + g() * 0.3).toFixed(3),
   +((0.9 + g() * 0.2) * w).toFixed(3)
  ]);
 }
 return { cx, cz, groups, total: Math.min(n, cap) };
}

// exported for canopy.js (same density rules, no tree lists)
export { cl, ss, fbm, clump, pickSpecies };
