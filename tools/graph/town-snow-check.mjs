/*
 * town-snow-check - headless: the old town's street / plaza snow (lib/townSnow.js vertex colours, the data behind sinks/city.js ribbons) must read as lived-in.
 * Counts vertices by colour class on the scene preset's town (seed 3, radius 160): trodden grey, wheel-rut / slush, bare wet stone, and still clean fresh snow. node tools/graph/town-snow-check.mjs
 */
import { pathToFileURL } from 'node:url';
import { join } from 'node:path';
import LIFE from '../../src/lib/townLife.json' with { type: 'json' };
import { loadNodes, rootDir } from './loadNodes.mjs';

const imp = p => import(pathToFileURL(join(rootDir, p)).href);
await loadNodes();
const { runTown } = await imp('src/graph/sinks/townRun.js');
const { TiledField } = await imp('src/graph/core/tiles.js');
const { setExternal } = await imp('src/graph/lib/externals.js');
const { ribbonData, plazaData, plazaFeatures, trodAt } = await imp('src/lib/townSnow.js');
const { doorSpots } = await imp('src/lib/townLamps.js');
const { specFromLot } = await imp('src/graph/lib/buildingPipeline.js');
const T = (await imp('src/lib/paving.json').catch(() => null)) && null;
void T;
const height = (x, z) => 3 * Math.sin(x / 70) * Math.cos(z / 90);
const f = new TiledField({ nx: 400, nz: 400, x0: -800, z0: -800, cell: 4, tile: 32 });
f.fill(height);
f.takeDirty();
setExternal('height', f);
const g0 = new TiledField({ nx: 400, nz: 400, x0: -800, z0: -800, cell: 4, tile: 32 });
g0.fill(() => 0);
g0.takeDirty();
setExternal('river', g0);
const t = runTown({ seed: 3, era: 'old', radius: 160, cells: 110, wall: true, gates: 4, lanes: 0.4, streetW: 6, coreR: 70 }, { H: height, wet: () => false, at: [0, 0] });
const S = t.streets;
const list = S.edges.map(e => [S.verts[e.a], S.verts[e.b], e.w]);
const fin0 = t.specs.map(s => specFromLot(s, { sample: (x, z) => height(x, z) })).filter(Boolean);
const doors0 = doorSpots(fin0);
const churchDoors = fin0.filter(f => /church/i.test(f.style ?? '')).flatMap(f => doorSpots([f]));
const feat = { streets: S, specials: t.specials, churchDoors, doors: doors0 };
const parts = [ribbonData(list, height, 0.07, doors0)];
if (S.market?.plaza?.length > 2) parts.push(plazaData(S.market.plaza, height, 0.075, feat));
let bad = 0;
const ok = (c, m) => {
 if (!c) {
  bad++;
  console.error('FAIL ' + m);
 } else console.log('ok   ' + m);
};
const tally = { n: 0, clean: 0, trod: 0, slush: 0, wet: 0 };
for (const d of parts) {
 for (let i = 0; i < d.col.length / 3; i++) {
  /* back to display values (the vertex colour is linear) */
  const c = [0, 1, 2].map(k => d.col[i * 3 + k] ** (1 / 2.2));
  const lum = (c[0] + c[1] + c[2]) / 3;
  tally.n++;
  if (lum > 0.78) tally.clean++;
  else if (lum < 0.46) tally.slush++;
  else tally.trod++;
  if (d.w1[i * 2] > 0.3) tally.wet++;
 }
}
const pc = k => ((100 * tally[k]) / tally.n).toFixed(1);
console.log(`vertices ${tally.n}: clean ${pc('clean')}%  trodden ${pc('trod')}%  rut/slush ${pc('slush')}%  wet>0.3 ${pc('wet')}%`);
ok(tally.n > 1000, 'street + plaza vertices exist');
ok(tally.clean / tally.n > 0.15 && tally.clean / tally.n < 0.6, 'fresh clean snow stays 15-60% of vertices');
ok(tally.trod / tally.n > 0.15, 'trodden grey-white snow >= 15%');
ok(tally.slush / tally.n > 0.08, 'rut / slush / bare dark colour >= 8%');
ok(tally.wet / tally.n > 0.08, 'wet (puddle / slush gloss) >= 8%');
/* the market plaza (the second part): desire paths between the street mouths, the church door, well and stalls; trodden, fresh and varied */
{
 const d = parts[1];
 const F = plazaFeatures(S.market.plaza, feat);
 const nv = d.pos.length / 3;
 const near = (x, z) => {
  let b = 0;
  let bd = 1e9;
  for (let i = 0; i < nv; i++) {
   const q = Math.hypot(d.pos[i * 3] - x, d.pos[i * 3 + 2] - z);
   if (q < bd) {
    bd = q;
    b = i;
   }
  }
  return [b, bd];
 };
 const L = [];
 for (let i = 0; i < nv; i++) L.push([0, 1, 2].reduce((a, k) => a + d.col[i * 3 + k] ** (1 / 2.2), 0) / 3);
 const mean = L.reduce((a, b) => a + b, 0) / nv;
 const sd = Math.sqrt(L.reduce((a, b) => a + (b - mean) ** 2, 0) / nv);
 const trodShare = d.trod.filter(w => w > 0.5).length / nv;
 let fresh = 0;
 for (let i = 0; i < nv; i++) if (d.trod[i] < 0.05 && L[i] > 0.78) fresh++;
 console.log(`plaza: ${nv} vertices, ${d.idx.length / 3} triangles, trodden ${(100 * trodShare).toFixed(1)}%, fresh ${((100 * fresh) / nv).toFixed(1)}%, luminance mean ${mean.toFixed(3)} std ${sd.toFixed(4)}; ${F.entries.length} street mouths, ${F.paths.length} paths`);
 ok(F.entries.length >= 3 && F.paths.length >= 5, `plaza has street mouths (${F.entries.length}) and desire paths (${F.paths.length})`);
 ok(trodShare >= 0.15 && trodShare <= 0.45, `plaza trodden share 15-45% (${(100 * trodShare).toFixed(1)}%)`);
 const offE = F.entries.filter(e => {
  const [i, bd] = near(e.p[0], e.p[1]);
  return !(bd < 0.05 && d.trod[i] > 0.5);
 });
 ok(offE.length === 0, `every plaza street mouth is a mesh vertex with trod weight > 0.5 (${offE.length} of ${F.entries.length} not)`);
 const cd = churchDoors.filter(c => Math.hypot(c[0] - F.c[0], c[1] - F.c[1]) < 30);
 ok(cd.length > 0 && cd.every(c => trodAt(F, c[0], c[1]) > 0.5 && d.trod[near(c[0], c[1])[0]] > 0.5), `the church door (${cd.length}) and the plaza vertex nearest to it are trodden`);
 ok(fresh / nv > 0.4, `plaza fresh snow (untrodden, luminance > 0.78) > 40% (${((100 * fresh) / nv).toFixed(1)}%)`);
 ok(sd > 0.08, `plaza vertex luminance std-dev > 0.08 (${sd.toFixed(4)})`);
 /* the fresh snow itself varies (lumps + ripple), not one flat value */
 const fl = L.filter((_, i) => d.trod[i] < 0.05 && L[i] > 0.78);
 const fm = fl.reduce((a, b) => a + b, 0) / fl.length;
 const fsd = Math.sqrt(fl.reduce((a, b) => a + (b - fm) ** 2, 0) / fl.length);
 ok(fsd > 0.015, `fresh plaza snow brightness varies (std-dev ${fsd.toFixed(4)} > 0.015)`);
 /* albedo levels: fresh snow near-white (display mean 0.8-0.95), trodden snow clearly darker */
 const tl = L.filter((_, i) => d.trod[i] > 0.5);
 const tm = tl.reduce((a, b) => a + b, 0) / tl.length;
 ok(fm >= 0.8 && fm <= 0.95, `fresh plaza snow albedo mean in [0.8, 0.95] (${fm.toFixed(3)})`);
 ok(tl.length > 10 && tm < fm - 0.1, `trodden albedo (${tm.toFixed(3)}) is lower than fresh (${fm.toFixed(3)})`);
 ok(d.idx.length / 3 < 5000, `plaza mesh stays small (${d.idx.length / 3} triangles vs ${parts[0].idx.length / 3} street ribbon triangles)`);
}
/* every ribbon triangle must face up (the street material draws front faces only: a downward winding hides the ribbon and the terrain snow shows instead); street-centre points sit above the terrain surface (the ground the ribbon is draped on) */
{
 const d = parts[0];
 let up = 0;
 let tris = 0;
 for (let i = 0; i < d.idx.length; i += 3) {
  const [a, b, c] = [0, 1, 2].map(k => d.idx[i + k] * 3);
  const ux = d.pos[b] - d.pos[a];
  const uy = d.pos[b + 1] - d.pos[a + 1];
  const uz = d.pos[b + 2] - d.pos[a + 2];
  const vx = d.pos[c] - d.pos[a];
  const vy = d.pos[c + 1] - d.pos[a + 1];
  const vz = d.pos[c + 2] - d.pos[a + 2];
  tris++;
  if (uz * vx - ux * vz > 0) up++;
 }
 ok(tris > 1000 && up === tris, `all ${tris} street ribbon triangles face up (${up})`);
 let hid = 0;
 let n = 0;
 for (const e of S.edges) {
  const a = S.verts[e.a];
  const b = S.verts[e.b];
  for (const f of [0.25, 0.5, 0.75]) {
   const x = a[0] + (b[0] - a[0]) * f;
   const z = a[1] + (b[1] - a[1]) * f;
   const r = ribbonData([[[x - 0.2, z], [x + 0.2, z], 0.4]], height, 0.07);
   n++;
   if (Math.max(...r.pos.filter((_, k) => k % 3 === 1)) < height(x, z) - 0.2) hid++;
  }
 }
 ok(n > 100 && hid === 0, `street-centre ribbon samples never sink >20 cm under the ground (${hid}/${n})`);
}
/* ground cover (plants) keeps off streets, plaza and footprints: the plant fit (lib/plantRules.js fitPlants) with the town no-grow test as its wet() keeps no tuft on a street ribbon or footprint, in the old, mixed and modern towns */
{
 const { fillTownGrids, townNoGrow, segPt, inside } = await imp('src/graph/lib/townGrid.js');
 const { fitPlants } = await imp('src/graph/lib/plantRules.js');
 for (const [era, coreR] of [['old', 64], ['mixed', 64], ['modern', 0]]) {
  const tw = runTown({ seed: 3, era, radius: 160, cells: 110, wall: era === 'old', gates: 4, lanes: 0.4, streetW: 6, coreR }, { H: height, wet: () => false, at: [0, 0] });
  const st = { era: tw.era ?? era, coreR: era === 'mixed' ? coreR : 0, plaza: tw.streets.market?.plaza?.length > 2 ? tw.streets.market.plaza : null };
  fillTownGrids(st, tw.specs ?? [], [], tw.streets, 1.2);
  const pts = [];
  for (let x = -170; x <= 170; x += 1.25) for (let z = -170; z <= 170; z += 1.25) pts.push([x, z]);
  const p = { n: pts.length, P: new Float32Array(pts.flatMap(([x, z]) => [x, 0, z])), scale: new Float32Array(pts.length).fill(1), attrs: { kind: new Uint8Array(pts.length), u: new Float32Array(pts.length) } };
  const env = wet => ({ rho: () => 0, big: () => 0, hit: () => false, ground: () => 0, depth: () => 0, wet, amount: 1 });
  const free = fitPlants(p, env(() => false)).keep;
  const kept = fitPlants(p, env((x, z) => townNoGrow(st, x, z))).keep;
  /* independent geometry: on a street ribbon, plaza or footprint */
  const onTown = (x, z) => {
   for (const e of tw.streets.edges) {
    const q = segPt(x, z, tw.streets.verts[e.a], tw.streets.verts[e.b]);
    if (Math.hypot(x - q[0], z - q[1]) < e.w / 2) return true;
   }
   return (st.plaza && inside(x, z, st.plaza)) || (tw.specs ?? []).some(sp => inside(x, z, sp.footprint));
  };
  let onFree = 0;
  let onKept = 0;
  let nKept = 0;
  pts.forEach(([x, z], k) => {
   if (free[k] && onTown(x, z)) onFree++;
   if (kept[k]) nKept++;
   if (kept[k] && onTown(x, z)) onKept++;
  });
  ok(onFree > 20, `${era} town: without the exclusion plants land on streets / footprints (${onFree} candidates)`);
  ok(onKept === 0 && nKept > 500, `${era} town: no plant on a street ribbon, plaza or footprint (${onKept}), open ground still planted (${nKept})`);
 }
}
/* old-town street lamps and their night light pools (lib/townLamps.js, gen/poolLight.js): lamps exist, one pool per lamp, the ribbon / plaza vertices round a lantern post are lit, no lamp at a door or in a footprint */
{
 const { chainEdges } = await imp('src/graph/sinks/townRun.js');
 const { townLamps, doorSpots } = await imp('src/lib/townLamps.js');
 const { poolOf, makePoolLight, lampState } = await imp('src/gen/poolLight.js');
 const { specFromLot } = await imp('src/graph/lib/buildingPipeline.js');
 const { inside } = await imp('src/graph/lib/townGrid.js');
 const KIT = JSON.parse((await import('node:fs')).readFileSync(join(rootDir, 'src/lib/streetKit.json'), 'utf8'));
 const fin = t.specs.map(s => specFromLot(s, { sample: (x, z) => height(x, z) })).filter(Boolean);
 const lamps = townLamps(t, fin, chainEdges);
 const pools = lamps.map(o => poolOf(o, o.type === 'wall-lantern' ? KIT.oldLamps.wallOut : 0)).filter(Boolean);
 const types = {};
 for (const o of lamps) types[o.type] = (types[o.type] ?? 0) + 1;
 ok(lamps.length > 0, `Snowy old town has street lamps (${JSON.stringify(types)})`);
 const nDead = lamps.filter(o => lampState(o) === 'dead').length;
ok(pools.length + nDead === lamps.length, `one light pool per old-town lamp except the dead ones (${pools.length} + ${nDead} dead / ${lamps.length})`);
 const posts = pools.filter(q => q.type === 'lantern-post' && q.state === 'mercury');
 ok(posts.length > 0, `lantern posts stand in the old town (${posts.length})`);
 const light = makePoolLight(pools);
 const V = [];
 for (const d of parts) for (let i = 0; i < d.pos.length; i += 3) V.push([d.pos[i], d.pos[i + 2]]);
 let near = 0;
 let dim = 0;
 for (const q of posts) {
  for (const [x, z] of V) {
   if (Math.hypot(x - q.x, z - q.z) > 1) continue;
   near++;
   if (Math.max(...light(x, z)) <= 0.3) dim++;
  }
 }
 ok(near > 0 && dim === 0, `street / plaza vertices within 1 m of a lantern pool centre have pl > 0.3 (${near} vertices, ${dim} dim)`);
 const doors = doorSpots(fin);
 const nearDoor = lamps.filter(o => doors.some(d => Math.hypot(d[0] - o.x, d[1] - o.z) < 0.5)).length;
 const inFp = lamps.filter(o => fin.some(s => inside(o.x, o.z, s.footprint))).length;
 ok(doors.length > 20 && nearDoor === 0 && inFp === 0, `no lamp within 0.5 m of a door (${nearDoor} of ${doors.length} doors) or inside a footprint (${inFp})`);

 /* parked cars (lib/oldTownCars.js): none on the pedestrian plaza (+1.5 m), none within 1 m of a lamp, door, well or stall; Snowy old town and Mixed town */
 const { pip: pipC, segDist: segC } = await imp('src/graph/lib/citygeo.js');
 const carCheck = (name, tt, fins) => {
  const cars = tt.life?.cars ?? [];
  const plaza = tt.streets?.market?.plaza ?? [];
  const L = LIFE.cars;
  const corners = c => {
   const sn = Math.sin(c.rot);
   const cs = Math.cos(c.rot);
   return [[0, 0], [L.halfWidth, L.halfLength], [-L.halfWidth, L.halfLength], [L.halfWidth, -L.halfLength], [-L.halfWidth, -L.halfLength]].map(([u, w]) => [c.x + u * cs + w * sn, c.z - u * sn + w * cs]);
  };
  const onPlaza = c => plaza.length > 2 && corners(c).some(q => pipC(plaza, q[0], q[1]) || plaza.some((a, k) => segC(q, a, plaza[(k + 1) % plaza.length]) < 1.5));
  const lampsN = tt === t ? lamps : [];
  const doorsN = fins.length ? doorSpots(fins) : [];
  const props = (tt.specials ?? []).filter(o => o.type === 'well' || o.type === 'stall').map(o => o.p);
  const near = (c, list, r) => list.some(p => corners(c).some(q => Math.hypot(p[0] - q[0], p[1] - q[1]) < r));
  const nPlaza = cars.filter(onPlaza).length;
  const nLamp = cars.filter(c => near(c, lampsN.map(o => [o.x, o.z]), 1)).length;
  const nDoor = cars.filter(c => near(c, doorsN, 1)).length;
  const nProp = cars.filter(c => near(c, props, 1)).length;
  console.log(`${name}: ${cars.length} parked cars, plaza ${plaza.length > 2 ? 'yes' : 'none'}, on plaza ${nPlaza}, near lamp ${nLamp}, door ${nDoor}, well/stall ${nProp}`);
  ok(nPlaza === 0 && nLamp === 0 && nDoor === 0 && nProp === 0, `${name}: no parked car on the plaza (+1.5 m) or within 1 m of a lamp, door, well or stall`);
  return cars.length;
 };
 const nOld = carCheck('Snowy old town', t, fin);
 ok(nOld >= 1, `Snowy old town keeps a few parked cars (${nOld}; 1 before the plaza rule)`);
 const tm = runTown({ seed: 6, era: 'mixed', radius: 220, cells: 125, wall: false, gates: 4, lanes: 0.4, streetW: 6, coreR: 80 }, { H: height, wet: () => false, at: [0, 0] });
 carCheck('Mixed town', tm, (tm.specs ?? []).map(s => specFromLot(s, { sample: (x, z) => height(x, z) })).filter(Boolean));
}
{
 /* wet streak / pool-on-snow params (paving.json snowLook): keys exist and are sane, streak mask is 0 below wetLo (dry snow) */
 const PV = (await import('../../src/lib/paving.json', { with: { type: 'json' } })).default.snowLook;
 const W = PV.wetStreak;
 ok(typeof W._ === 'string' && typeof PV.poolSnow._ === 'string', 'snowLook.wetStreak / poolSnow carry "_" docs');
 ok(['wetLo', 'wetHi', 'sharp', 'reach', 'graze', 'grazeMin', 'gain', 'max'].every(k => typeof W[k] === 'number'), 'wetStreak keys exist');
 ok(['lump', 'floor', 'ceil'].every(k => typeof PV.poolSnow[k] === 'number') && typeof PV.sparkle.poolGain === 'number', 'poolSnow + sparkle.poolGain keys exist');
 const ss = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
 const Q = (await import('../../src/live/quality.json', { with: { type: 'json' } })).default.lqt;
 ok(typeof Q.ssrFF === 'number' && typeof Q.ssrFB === 'number' && typeof W.roughWet === 'number' && typeof W.roughSpan === 'number', 'SSR firefly clamp + asphalt wetness keys exist');
 ok(ss(W.wetLo, W.wetHi, 0) === 0 && ss(W.wetLo, W.wetHi, W.wetLo) === 0 && ss(W.wetLo, W.wetHi, 1) === 1 && W.reach < 1 && W.wetLo < W.wetHi, 'wet mask: 0 on dry (uv1.x <= wetLo), 1 when wet');
}
if (bad) {
 console.error(bad + ' failed');
 process.exit(1);
}
