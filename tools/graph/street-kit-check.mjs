/*
 * street-kit-check - static: the street prop presets (src/gen/propCatalog.json, runes.json, src/lib/streetKit.json, townLife.json, paving.json) match the code that reads them.
 * Checks: every catalogue street type has a builder in gen/streetProps.js MAKE / SPANS (same order, nothing missing), odds tables ascend to 1, rune words use known glyphs, paving kinds have tile sizes.
 *   node tools/graph/street-kit-check.mjs
 */
import { readFileSync, existsSync } from 'node:fs';
import { register } from 'node:module';
import { join, resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { rootDir } from './loadNodes.mjs';

const PRINT = process.argv.includes('--print');
const say = PRINT ? console.error : console.log;
const read = p => readFileSync(join(rootDir, p), 'utf8');
const json = p => JSON.parse(read(p));
let bad = 0;
const ok = (c, m) => {
 if (!c) {
  bad++;
  console.error('FAIL ' + m);
 } else say('ok   ' + m);
};
const CAT = json('src/gen/propCatalog.json');
const RUN = json('src/gen/runes.json');
const KIT = json('src/lib/streetKit.json');
const LIFE = json('src/lib/townLife.json');
const PV = json('src/lib/paving.json');
const sp = read('src/gen/streetProps.js');
const block = start => {
 const a = sp.indexOf(start);
 return sp.slice(a, sp.indexOf('\n};', a));
};
const make = [...block('const MAKE = {').matchAll(/^ '?([\w-]+)'?: /gm)].map(m => m[1]);
const spans = [...(sp.match(/const SPANS = \{[^\n]*\};/)?.[0] ?? '').matchAll(/(?:\{ |, )'?([\w-]+)'?(?=: | \})/g)].map(m => m[1]);
const types = Object.keys(CAT.street);
ok(make.length > 0 && spans.length > 0, `streetProps.js: ${make.length} MAKE + ${spans.length} SPANS builders`);
ok(JSON.stringify(types) === JSON.stringify([...make, ...spans]), 'propCatalog street types = MAKE then SPANS builders, in order');
ok(types.every(t => Number.isInteger(CAT.street[t]) && CAT.street[t] >= 1), 'variant counts are integers >= 1');
ok(new Set(CAT.forest).size === CAT.forest.length && CAT.forest.length >= 18, `forest props: ${CAT.forest.length}, unique`);
const asc = (list, at) => list.every((e, k) => at(e) > (k ? at(list[k - 1]) : 0)) && at(list[list.length - 1]) === 1;
ok(asc(KIT.laneClutter, e => e[1]), 'laneClutter thresholds ascend to 1');
ok(asc(KIT.facadeClutter.pick, e => e.below), 'facadeClutter thresholds ascend to 1');
const kinds = new Set(types);
ok([...KIT.laneClutter.map(e => e[0]), ...KIT.facadeClutter.pick.map(e => e.type), ...KIT.doorSide.odds.map(e => e[0]), ...Object.keys(KIT.caps).filter(k => k !== 'side')].every(t => kinds.has(t)), 'street kit types are catalogue types');
ok(KIT.doorSide.odds.reduce((a, e) => a + e[1] * KIT.doorSide.scale, 0) <= 1, 'door-side odds sum <= 1');
ok(KIT.streetNames.names.length === 16, `${KIT.streetNames.names.length} street names (the plaque atlas has 16 rows)`);
/* 'p' (kaupaukR) has no Younger Futhark stave: propmats.js leaves it blank; listed, not failed */
const miss = [...new Set(RUN.words.join('').split('').filter(ch => !(ch in RUN.glyphs)))];
ok(miss.every(ch => ch === 'p'), `${RUN.words.length} rune words spelled with the ${Object.keys(RUN.glyphs).length} glyphs` + (miss.length ? ` (no glyph, drawn blank: ${miss.join(' ')})` : ''));
ok(LIFE.folk.every(f => f.length === 2) && LIFE.tones.length > 0 && LIFE.cars.halfWidth > 0 && LIFE.cars.halfLength > 0, 'townLife: folk, tones, car body');
const TR = LIFE.trails;
ok(TR.stride > 0.3 && TR.shoe > 0.1 && TR.width > 0.03 && TR.cap > 0 && TR.live.cap > 0 && TR.live.stride > 0.3 && TR.live.maxStep > TR.live.stride && TR.walk.gap.length === 2 && TR.walk.len.length === 2 && TR.look.rim.length === 3 && TR.look.dent.length === 3, 'townLife trails: stride, print size, caps, live ring, look');
ok(TR.old.wheelLo < TR.old.wheelHi && TR.old.inner >= TR.old.wheelHi && TR.old.minWidth / 2 - TR.old.outer >= TR.old.inner, 'townLife trails: old-lane strip clear of the wheel grooves');
ok(['cobble', 'setts', 'herringbone', 'fan', 'asphalt', 'pavers', 'granite', 'slush'].every(k => PV.tile[k] > 0) && PV.stone.every(c => c.length === 3), 'paving: tile per kind, rgb stones');

/* ---- fixed output ---- */
const ri = process.argv.indexOf('--root');
const root = ri > 0 ? resolve(process.argv[ri + 1]) : rootDir;
const imp = p => import(pathToFileURL(join(root, p)).href);
const { planStreets, findJunctions, demoCurves, nearestOn } = await imp('src/lib/streetPlan.js');
const { doorSpots } = await imp('src/lib/townLamps.js');
const { placeFurniture } = await imp('src/lib/streetPlace.js');
const { oldTownCars, townLife } = await imp('src/lib/oldTownCars.js');
const { townClutter, STREET_NAMES } = await imp('src/lib/townClutter.js');
const { townTrails } = await imp('src/lib/townTrails.js');
const { bakePaving, PAVE_TILE } = await imp('src/lib/paving.js');
const { mul } = await imp('src/lib/util.js');
const { pip, segDist } = await imp('src/graph/lib/citygeo.js');
const segDist2 = (x, z, a, b) => segDist([x, z], a, b);
const H = o => createHash('sha256').update(JSON.stringify(o)).digest('hex').slice(0, 16);
const cur = {};
/* footprints read as walking lines: >= 90% of prints have a neighbour 0.5..0.9 m away on the same line, the sides alternate along a line, and the print is darker than fresh snow */
const trailLines = tr => {
 const by = new Map();
 for (const q of tr.p) (by.get(q[7]) ?? by.set(q[7], []).get(q[7])).push(q);
 let nb = 0;
 let alt = 0;
 let pairs = 0;
 for (const run of by.values())
  run.forEach((q, i) => {
   const near = [run[i - 1], run[i + 1]].filter(Boolean).some(o => Math.hypot(o[0] - q[0], o[1] - q[1]) >= 0.5 && Math.hypot(o[0] - q[0], o[1] - q[1]) <= 0.9);
   if (near) nb++;
   if (i) {
    pairs++;
    if (run[i - 1][3] !== q[3]) alt++;
   }
  });
 return { nb: nb / Math.max(1, tr.p.length), alt: alt / Math.max(1, pairs) };
};
const MODERN_CLUTTER = ['parking-meter', 'news-box', 'grit-bin', 'bike-stand', 'bollard-modern'];
const MC = {};
let MCbad = 0;
let SIGN = 0;
let SIGDUP = 0;
for (const layout of ['cross', 'lane', 'avenue'])
 for (const era of ['old', 'modern', 'mixed'])
  for (const seed of [1, 7, 42]) {
   const specs = planStreets(demoCurves(layout, seed), { era, seed, coreR: 40 });
   const js = findJunctions(specs);
   const walls = [[-8, 3, 8, 3], [-8, -3, 8, -3], [10, 4, 30, 4.2]];
   const fur = placeFurniture(specs, js, { walls, anchors: [{ type: 'gate', x: 50, z: 0 }], density: 1 }, mul(seed));
   cur[`furniture ${layout}/${era}/${seed}`] = H(fur) + ':' + fur.length;
   const sig = fur.filter(o => o.type === 'traffic-light');
   SIGN += sig.length;
   for (let a = 0; a < sig.length; a++) for (let b = a + 1; b < sig.length; b++) if (Math.hypot(sig[a].x - sig[b].x, sig[a].z - sig[b].z) < 1.5) SIGDUP++;
   if (era === 'modern') {
    /* modern clutter (streetKit.json clutter.modern): none on a carriageway, none inside a junction */
    for (const o of fur) {
     if (!MODERN_CLUTTER.includes(o.type)) continue;
     MC[o.type] = (MC[o.type] ?? 0) + 1;
     if (o.type !== 'bollard-modern' && specs.some(sp => sp.cls !== 'plaza' && nearestOn(sp.pts, o.x, o.z).d < sp.width / 2)) MCbad++;
    }
   }
  }
for (const seed of [1, 5, 9])
 cur['cars' + seed] = H(oldTownCars([{ pts: [[-60, 0], [0, 2], [60, 0]], width: 7 }, { pts: [[0, 0], [0, 80]], width: 5.5 }], { plaza: [[-10, -10], [10, -10], [10, 10], [-10, 10]], gates: [[30, 1]], rng: mul(seed) }));
for (const k of MODERN_CLUTTER) ok((MC[k] ?? 0) >= (k === 'bollard-modern' ? 1 : 3), `modern streets: ${MC[k] ?? 0} ${k} over the 9 demo layouts (floor ${k === 'bollard-modern' ? 1 : 3})`);
ok(MCbad === 0, `modern clutter: none on a carriageway (${MCbad}; bollard-modern excluded, the plaza ring of the older rules stands on the plaza)`);
cur.tile = H(PAVE_TILE);
for (const k of Object.keys(PAVE_TILE)) {
 const b = bakePaving(k, { seed: 3, N: 64, dust: k === 'cobble' ? 0.4 : 0 });
 cur['pave-' + k] = H([...Object.values(b)].map(v => (ArrayBuffer.isView(v) ? Array.from(v) : v)));
}
cur.streetNames = H(STREET_NAMES);
{
 const reg = await (await imp('tools/graph/loadNodes.mjs')).loadNodes();
 const Gm = await imp('src/graph/core/graph.js');
 const { createEvaluator } = await imp('src/graph/core/eval.js');
 const { TiledField } = await imp('src/graph/core/tiles.js');
 const { setExternal } = await imp('src/graph/lib/externals.js');
 const { specFromLot } = await imp('src/graph/lib/buildingPipeline.js');
 const field = fn => {
  const f = new TiledField({ nx: 200, nz: 200, x0: -400, z0: -400, cell: 4, tile: 32 });
  f.fill(fn);
  f.takeDirty();
  return f;
 };
 const height = (x, z) => 6 * Math.sin(x / 70) * Math.cos(z / 90) + 0.02 * x;
 for (const seed of [5, 42, 77]) {
  setExternal('height', field(height));
  setExternal('river', field(() => 0));
  const g = Gm.loadGraph(JSON.parse(readFileSync(join(root, 'src/graph/graphs/town-old.json'), 'utf8')), reg).graph;
  const ev = createEvaluator(g, reg, { seed });
  ev.run();
  const t = { specs: ev.get('specs', 'specs'), streets: ev.get('streets', 'streets'), wall: ev.get('wall', 'wall'), specials: ev.get('lots', 'specials'), lots: ev.get('lots', 'lots') };
  t.life = townLife(t, seed);
  cur['townLife' + seed] = H(t.life) + ':' + t.life.cars.length;
  const clutter = townClutter(t, t.specs.map(l => specFromLot(l, { sample: height })), 0);
  t.trails = townTrails(t, seed, { snow: 0.6 });
  cur['townTrails' + seed] = H(t.trails) + ':' + t.trails.n;
  say(`townTrails${seed}: ${t.trails.n} prints, ${t.trails.p.filter(q => q[6] === 1).length} on old streets / plaza, cap ${LIFE.trails.cap}`);
  ok(t.trails.n > 50 && t.trails.p.every(q => !t.specs.some(sp => pip(sp.footprint, q[0], q[1]))), `townTrails${seed}: ${t.trails.n} prints, none inside a house`);
  const tl = trailLines(t.trails);
  ok(tl.nb >= 0.9, `townTrails${seed}: ${(tl.nb * 100).toFixed(1)}% of prints have a 0.5-0.9 m neighbour on their line`);
  ok(tl.alt >= 0.95, `townTrails${seed}: ${(tl.alt * 100).toFixed(1)}% of consecutive prints alternate sides`);
  const lk = LIFE.trails.look;
  const dentLum = ((lk.dent[0] + lk.dent[1] + lk.dent[2]) / 3) * (1 - lk.ao);
  ok(dentLum < 0.7 && lk.dent.every((v, i) => v < lk.rim[i]), `townTrails${seed}: print centre ${dentLum.toFixed(2)} x fresh snow (darker than the snow)`);
  cur['townClutter' + seed] = H(clutter) + ':' + clutter.length;
  {
   /* old-town clutter (streetKit.json clutter): counts per type above a floor, ground props clear of every carriageway and 0.6 m off every door, all wall-mounted ones carry a height */
   const CC = KIT.clutter;
   const cnt = {};
   for (const o of clutter) cnt[o.type] = (cnt[o.type] ?? 0) + 1;
   const NEWT = ['planter', 'flower-box', 'a-frame', 'shop-sign', 'cast-bollard'];
   const floor = { planter: 2, 'flower-box': 2, 'cast-bollard': 2 };
   say(`townClutter${seed}: ${clutter.length} props, ` + NEWT.map(k => `${k} ${cnt[k] ?? 0}`).join(', '));
   ok(Object.entries(floor).every(([k, n]) => (cnt[k] ?? 0) >= n) && NEWT.every(k => (cnt[k] ?? 0) <= CC.caps[k]), `townClutter${seed}: planter / flower-box / cast-bollard counts at or above the floor (${JSON.stringify(floor)}), all under the caps`);
   const doors = doorSpots(t.specs.map(l => specFromLot(l, { sample: height })));
   const edges = t.streets.edges.filter(e => e.cls !== 'track');
   let onRoad = 0;
   let nearDoor = 0;
   for (const o of clutter) {
    if (!NEWT.includes(o.type)) continue;
    if (doors.some(d => Math.hypot(d[0] - o.x, d[1] - o.z) < 0.6)) nearDoor++;
    if (o.y === undefined && edges.some(e => segDist2(o.x, o.z, t.streets.verts[e.a], t.streets.verts[e.b]) < (e.w ?? 4) / 2)) onRoad++;
   }
   ok(nearDoor === 0, `townClutter${seed}: no new clutter within 0.6 m of a door`);
   ok(onRoad === 0, `townClutter${seed}: no new ground clutter on a carriageway`);
   ok(clutter.every(o => !['flower-box', 'shop-sign'].includes(o.type) || Number.isFinite(o.y)), `townClutter${seed}: window boxes and shop signs sit on the wall at a height`);
  }
 }
}
{
 /* a modern crossing: sidewalk prints only beside the carriageway, none on it, none within junction clearance */
 const verts = [[-90, 0], [0, 0], [90, 0], [0, 90]];
 const edges = [[0, 1], [1, 2], [1, 3]].map(([a, b]) => ({ a, b, w: 9, cls: 'main' }));
 for (const seed of [3, 8]) {
  const tr = townTrails({ era: 'modern', streets: { verts, edges }, specs: [], specials: [], life: { cars: [] } }, seed, { snow: 0.6 });
  cur['townTrailsModern' + seed] = H(tr) + ':' + tr.n;
  ok(tr.n > 0 && tr.p.every(q => q[6] === 2), `modern trails ${seed}: ${tr.n} prints, all on sidewalks`);
  ok(tr.p.filter(q => Math.abs(q[0]) > 8 && Math.abs(q[1]) < 4.7).length === 0, `modern trails ${seed}: none on the carriageway`);
 }
}
{
 /* wet roads: the ploughed carriageway of the Modern city and Mixed town presets is glossy but broken up (gen/streets.js snow cover, streetKit.json road.wetField): a sane share of strongly glossy vertices,
    no hard steps in the wet along a row, no junction that is wet mirror all over. Needs three (FOREST_THREE / node_modules/three); skipped without it. */
 const cands = [process.env.FOREST_THREE, join(rootDir, 'node_modules/three')].filter(Boolean);
 const three = cands.find(p => existsSync(join(p, 'build/three.module.js')));
 if (!three) say('skip wet-road check (no three: set FOREST_THREE)');
 else {
  process.env.FOREST_THREE = three;
  register('./streetsLoader.mjs', import.meta.url);
  globalThis.location ??= { protocol: 'http:', href: 'http://localhost/' };
  const { buildStreets } = await imp('src/gen/streets.js');
  const { runTown } = await imp('src/graph/sinks/townRun.js');
  const { TiledField } = await imp('src/graph/core/tiles.js');
  const { setExternal } = await imp('src/graph/lib/externals.js');
  const { loadNodes } = await import('./loadNodes.mjs');
  await loadNodes();
  const height = (x, z) => 3 * Math.sin(x / 70) * Math.cos(z / 90);
  const f = new TiledField({ nx: 200, nz: 200, x0: -400, z0: -400, cell: 4, tile: 32 });
  f.fill(height);
  f.takeDirty();
  setExternal('height', f);
  const WF = KIT.road.wetField;
  {
   /* the asphalt mesh's wet node (gen/roadNode.js, road.wet): effective roughness over lane and junction samples, noise by simplex as a stand-in for the TSL one */
   const WR = KIT.road.wet;
   const { createNoise3D } = await import('simplex-noise');
   const nz = createNoise3D(() => 0.37);
   const n01 = (x, z, sc, off) => 0.5 + 0.5 * nz(x * sc + off, 0.37 * 0.0, z * sc);
   const ss = (a, b, x) => Math.min(1, Math.max(0, (x - a) / (b - a))) ** 2 * (3 - 2 * Math.min(1, Math.max(0, (x - a) / (b - a))));
   const g2 = (d, w) => Math.exp(-((d / w) ** 2));
   let n = 0;
   let gl = 0;
   let lo = 1;
   let sum = 0;
   for (let i = 0; i < 40000; i++) {
    const x = (i % 200) * 1.7;
    const z = Math.floor(i / 200) * 0.047 * 12;
    const hw = 3.16;
    const lay = i % 5 === 0 ? 0 : 1;
    const o = ((i * 0.618) % 1) * 2 * hw - hw;
    const a = Math.abs(o);
    const trk = Math.max(g2(a - (hw / 2 - WR.track.off), WR.track.w), g2(a - (hw / 2 + WR.track.off), WR.track.w)) * lay * (1 - WR.track.broken + WR.track.broken * ss(WR.track.lo, WR.track.hi, n01(x, o, WR.track.along, 3.7)));
    const kerb = (1 - ss(0, WR.kerb.band, Math.max(hw - a, 0))) * lay;
    const nP = n01(x, z, WR.puddle.scale, 11.3);
    const pud = ss(WR.puddle.thresh - WR.puddle.soft, WR.puddle.thresh + WR.puddle.soft, nP + trk * WR.puddle.trackBias + kerb * WR.puddle.kerbBias);
    let r = WR.base + (WR.track.rough - WR.base) * trk * WR.track.mix;
    r = Math.max(r + (n01(x, z, WR.grain.scale, 71.9) - 0.5) * WR.grain.amp, 0);
    r = Math.max(WR.puddle.rough * pud + r * (1 - pud), WR.min);
    n++;
    sum += r;
    lo = Math.min(lo, r);
    if (r < WR.glossBelow) gl++;
   }
   say(`asphalt wet node estimate: ${(gl / n * 100).toFixed(1)}% roughness < ${WR.glossBelow}, mean roughness ${(sum / n).toFixed(2)}, min ${lo.toFixed(2)}`);
   ok(gl / n >= 0.1 && gl / n <= 0.4, `asphalt: glossy share ${(gl / n * 100).toFixed(1)}% in 10..40%`);
   ok(lo >= WR.min - 1e-9 && WR.min >= 0.08 && WR.puddle.rough >= 0.08, `asphalt: roughness floor ${lo.toFixed(2)} (min ${WR.min}, puddle ${WR.puddle.rough}) >= 0.08`);
   ok(WR.base >= 0.55 && sum / n >= 0.4, `asphalt: damp road stays rough (base ${WR.base}, mean ${(sum / n).toFixed(2)})`);
  }
  {
   /* old-town lantern post: a lantern head of 0.3-0.45 m width and 0.3 m+ of glass, a cap above it (0.55 m+ of frame in all), bulb present, a decorative foot wider than the shaft */
   const { streetProp } = await imp('src/gen/streetProps.js');
   for (let v = 0; v < 3; v++) {
    const G = streetProp('lantern-post', (v + 0.5) / 3).g;
    const bb = k => {
     G[k].computeBoundingBox();
     return G[k].boundingBox;
    };
    const gl = bb('lglass');
    const bu = bb('bulb');
    const pa = bb('lpaint');
    const gw = gl.max.x - gl.min.x;
    const gh = gl.max.y - gl.min.y;
    const head = pa.max.y - gl.min.y;
    ok(gw >= 0.3 && gw <= 0.45 && gh >= 0.3 && head >= 0.55 && head <= 0.8 && bu.max.y > gl.min.y && bu.min.y >= gl.min.y && pa.max.x - pa.min.x >= 0.55, `lantern post ${v}: glass head ${gw.toFixed(2)} x ${gh.toFixed(2)} m, ${head.toFixed(2)} m with cap, lit core, foot ${(pa.max.x - pa.min.x).toFixed(2)} m wide`);
   }
  }
  {
   /* lantern glass (streetKit.json lantern): dark see-through glass, never white-opaque by day; small bulb inside; glow gain from JSON; wall lantern and the hanging lamp (same lantern()) use it too */
   const LK = KIT.lantern;
   const { streetProp } = await imp('src/gen/streetProps.js');
   const [cr, cg, cb] = [1, 3, 5].map(i => parseInt(LK.glassCol.slice(i, i + 2), 16) / 255);
   const lum = 0.2126 * cr + 0.7152 * cg + 0.0722 * cb;
   ok(lum <= 0.2 && LK.rough <= 0.2 && LK.opacity > 0 && LK.opacity < 1, `lantern glass: dark (sRGB lum ${lum.toFixed(3)} <= 0.2), glossy (rough ${LK.rough}), transparent (opacity ${LK.opacity})`);
   ok(LK.glowDay <= 0.1 && LK.glowGain > LK.glowDay * 10 && LK.bulbR > 0 && LK.headBulbR > 0 && LK.headBulbR <= 0.08, `lantern glow: day ${LK.glowDay} (<= 0.1), night gain ${LK.glowGain}, bulb ${LK.bulbR} / head ${LK.headBulbR} m`);
   for (const id of ['lantern-post', 'wall-lantern']) {
    const G = streetProp(id, 0.3).g;
    ok(G.lglass && !G.glass && G.bulb, `${id}: lglass pane + bulb present, no plain 'glass' key`);
    G.bulb.computeBoundingBox();
    G.lglass.computeBoundingBox();
    const bw = G.bulb.boundingBox.max.x - G.bulb.boundingBox.min.x;
    const gw = G.lglass.boundingBox.max.x - G.lglass.boundingBox.min.x;
    ok(bw < gw * 0.5, `${id}: bulb ${bw.toFixed(2)} m is under half of the ${gw.toFixed(2)} m pane (not a lit box)`);
   }
  }
  {
   /* old mercury-vapour street lamps (streetKit.json streetLight): cool green-cyan white, aged lamps dimmer, smaller / dimmer pools than the LED-like ones, nothing at 2 x radius; string bulbs warm */
   const M = KIT.streetLight;
   const rgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
   const hue = ([r, g, b]) => {
    const mx = Math.max(r, g, b);
    const mn = Math.min(r, g, b);
    const d = mx - mn || 1;
    return (mx === r ? ((g - b) / d + 6) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4) * 60;
   };
   const mc = rgb(M.lightCol);
   const h = hue(mc);
   ok(h >= 150 && h <= 200 && mc[1] >= mc[0] && mc[2] >= mc[0], `mercury lamp colour ${M.lightCol}: hue ${h.toFixed(0)} deg in the green-cyan band 150..200, G,B >= R`);
   const ac = rgb(M.agedCol);
   ok(M.agedGain < M.lightGain && hue(ac) >= 70 && hue(ac) <= 150, `aged lamps dimmer (${M.agedGain} < ${M.lightGain}), hue ${hue(ac).toFixed(0)} deg yellow-green`);
   ok(M.poolCol[1] >= M.poolCol[0] && M.poolCol[2] >= M.poolCol[0], `pool light colour ${M.poolCol.join(',')}: cool (G, B >= R)`);
   const SLJ = json('src/lib/stringLights.json');
   const wc = [rgb(SLJ.fairyCol), KIT.stall.bulbCol.map(x => x * 255)];
   ok(wc.every(c => c[0] > c[1] && c[1] > c[2]), `string / stall bulbs warm incandescent (R > G > B): ${SLJ.fairyCol}, stall ${KIT.stall.bulbCol.join(',')}`);
   for (const t in M.ledPool) {
    const e = KIT.road.pool[t];
    ok(e.r < M.ledPool[t][0] && e.lum < M.ledPool[t][1], `pool ${t}: radius ${e.r} < ${M.ledPool[t][0]} and peak ${e.lum} < ${M.ledPool[t][1]} (LED-like before)`);
    const q = (d, ex) => (d >= e.r ? 0 : Math.pow(1 - (d / e.r) ** 2, ex));
    ok(q(2 * e.r, KIT.road.poolLight.exp) === 0 && q(0.9 * e.r, KIT.road.poolLight.exp) < 0.05, `pool ${t}: light at 2 x radius = 0, at 0.9 r = ${q(0.9 * e.r, KIT.road.poolLight.exp).toFixed(3)} (< 0.05)`);
   }
   ok(KIT.road.poolLight.exp > 1.5 && KIT.road.poolLight.core < 5, `pool falloff exp ${KIT.road.poolLight.exp} > 1.5, core ${KIT.road.poolLight.core} m < 5 (quicker falloff than before)`);
   {
    /* per-lamp states (streetKit.json streetLight.states): shares over 6000 lamp positions of a grid ~ the JSON odds; dead lamps have no pool, sodium its own pool colour; grime on every lantern */
    const { lampState, poolOf } = await imp('src/gen/poolLight.js');
    const S = M.states;
    const cnt = {};
    let n = 0;
    let deadPool = 0;
    let sodPool = 0;
    for (let i = 0; i < 6000; i++) {
     const o = { x: (i % 80) * 30 + 3.7 * (i % 7), z: Math.floor(i / 80) * 30 + 1.3 * (i % 5), rot: 0, type: 'lantern-post' };
     const st = lampState(o);
     cnt[st] = (cnt[st] ?? 0) + 1;
     n++;
     const pl = poolOf(o);
     if (st === 'dead' && pl) deadPool++;
     if (st === 'sodium' && pl && pl.col[0] > pl.col[2]) sodPool++;
    }
    for (const k of ['dead', 'sodium', 'warmup', 'aged']) ok(Math.abs((cnt[k] ?? 0) / n - S[k]) <= Math.max(0.02, S[k] * 0.5), `lamp state ${k}: ${(((cnt[k] ?? 0) / n) * 100).toFixed(1)}% vs odds ${(S[k] * 100).toFixed(0)}%`);
    ok(deadPool === 0 && sodPool === (cnt.sodium ?? 0), `dead lamps have no pool (${deadPool}), sodium pools orange (${sodPool}/${cnt.sodium})`);
    ok(S.dead > 0 && S.dead <= 0.08 && S.sodium <= 0.08 && S.warmup <= 0.06, 'lamp state odds are small shares');
    const [sr, sg, sb] = rgb(S.sodiumCol);
    ok(sr > sg && sg > sb, `sodium replacement lamp ${S.sodiumCol} pink-orange (R > G > B)`);
    const { streetProp } = await imp('src/gen/streetProps.js');
    for (const id of ['lantern-post', 'wall-lantern']) {
     const Gp = streetProp(id, 0.3).g;
     ok(Gp.lgrime && Gp.lgrime.attributes.position.count > 0 && M.grime.band >= 0.2 && M.grime.band <= 0.3 && M.grime.specks > 0, `${id}: grime band ${M.grime.band} + ${M.grime.specks} specks`);
    }
   }
  }
  {
   /* stall roof snow (streetProps.js roofSlab, streetKit.json roofSlab): every snow vertex lies within the roof outline + 0.12 m in plan and 0.02-0.15 m above the roof plane */
   const { streetProp } = await imp('src/gen/streetProps.js');
   const [sw, sd2, sH, sha] = [2.6, 1.6, 2.35, 0.3];
   const Hr = sH + 0.3;
   const ov = sd2 / 2 + 0.28;
   for (let v = 0; v < 8; v++) {
    const P = streetProp('stall', v / 8).g.rsnow.attributes.position;
    let worstXY = 0;
    let lo = 9;
    let hi = -9;
    for (let i = 0; i < P.count; i++) {
     const [x, y, z] = [P.getX(i), P.getY(i), P.getZ(i)];
     worstXY = Math.max(worstXY, Math.abs(x) - (sw / 2 + 0.1));
     const dz = Math.abs(z) - ov;
     worstXY = Math.max(worstXY, dz);
     const d = (y - (Hr - Math.tan(sha) * Math.abs(z))) * Math.cos(sha);
     lo = Math.min(lo, d);
     hi = Math.max(hi, d);
    }
    ok(P.count > 0 && worstXY <= 0.12 && lo >= 0.02 - 1e-6 && hi <= 0.15, `stall ${v} roof snow: ${P.count} verts, ${worstXY.toFixed(3)} m past the roof in plan (<= 0.12), ${lo.toFixed(3)}..${hi.toFixed(3)} m above the roof plane (0.02..0.15)`);
   }
  }
  {
   /* wind drifts (gen/snow.js driftEdge, streetKit.json snowDrift): the windward slope is longer than the lee face, the outer edge feathers to ~0 above the ground, ends fade out, the surface is not a ball */
   const { driftEdge, DRIFT } = await imp('src/gen/snow.js');
   const { createNoise3D } = await import('simplex-noise');
   const { mul } = await imp('src/lib/util.js');
   for (let v = 0; v < 4; v++) {
    const n3 = createNoise3D(mul(v + 3));
    const { streetProp } = await imp('src/gen/streetProps.js');
    const sg = streetProp('stall', v / 4).g.snow;
    say(`     stall ${v} bank snow ${(sg.index ? sg.index.count : sg.attributes.position.count) / 3} triangles`);
    const D = driftEdge([-1.3, 1.2], [1.3, 1.2], [0, 1], { n3, o: v });
    const P = D.g.attributes.position;
    let top = -9;
    let maxOut = 0;
    for (let i = 0; i < P.count; i++) {
     top = Math.max(top, P.getY(i));
     maxOut = Math.max(maxOut, P.getZ(i) - 1.2);
    }
    ok(D.windward > 2 * D.lee, `drift ${v}: windward ${D.windward.toFixed(2)} m > 2 x lee ${D.lee.toFixed(2)} m`);
    ok(D.rim <= 0.001, `drift ${v}: outer edge ${D.rim.toFixed(4)} m above the ground (<= 0.001)`);
    ok(top > 0.05 && top <= DRIFT.h * (1 + DRIFT.crestVar) * (1 + 2 * DRIFT.lumpAmp) + 0.02, `drift ${v}: crest ${top.toFixed(2)} m`);
    ok(maxOut <= DRIFT.len * (1 + DRIFT.lenVar) + 0.01, `drift ${v}: reaches ${maxOut.toFixed(2)} m out (<= ${(DRIFT.len * (1 + DRIFT.lenVar)).toFixed(2)})`);
   }
  }
  {
   /* market stall (streetKit.json stall): counter, goods and string-light bulbs exist, triangles within budget, wall colour not near-black, variants differ */
   const { streetProp } = await imp('src/gen/streetProps.js');
   const SK = KIT.stall;
   const lum = c => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
   let closed = 0;
   const sigs = new Set();
   for (let v = 0; v < 10; v++) {
    const S = streetProp('stall', v / 10);
    const tris = Object.values(S.g).reduce((a, g) => a + g.attributes.position.count / 3, 0);
    const C = S.g.plank.attributes.color;
    let m = 0;
    for (let i = 0; i < C.count; i++) m += lum([C.getX(i), C.getY(i), C.getZ(i)]);
    m /= C.count;
    if (S.stat.closed) closed++;
    sigs.add(`${S.stat.closed}|${S.stat.goods}|${tris}`);
    ok(S.stat.counter >= 1 && S.g.stallbulb && S.stat.bulbs >= 8 && (S.stat.closed || S.stat.goods >= 4), `stall ${v}: counter ${S.stat.counter}, ${S.stat.goods} goods, ${S.stat.bulbs} bulbs${S.stat.closed ? ' (closed)' : ''}`);
    ok(tris <= SK.triMax, `stall ${v}: ${tris} triangles <= ${SK.triMax} (budget ${SK.triBudget} extra over the old hut)`);
    ok(m >= SK.lumFloor, `stall ${v}: mean plank luminance ${m.toFixed(3)} >= ${SK.lumFloor}`);
   }
   ok(closed >= 1 && closed <= 4 && sigs.size >= 6, `stalls: ${closed}/10 closed, ${sigs.size} distinct variants`);
  }
  for (const [name, p] of [['Modern city', { seed: 4, era: 'modern', radius: 200 }], ['Mixed town', { seed: 6, era: 'mixed', radius: 220 }]]) {
   const t = runTown({ ...p, cells: 125, wall: false, gates: 4, lanes: 0.4, streetW: 6, coreR: 80 }, { H: height, wet: () => false, at: [0, 0] });
   const R = buildStreets({ era: t.era, coreX: 0, coreZ: 0, coreR: Math.round(p.radius * 0.4), seed: p.seed, snow: 0.6, list: t.list }, { Ht: height, tCol: () => [0.9, 0.92, 0.95] });
   const W = R.stats.wet;
   const share = W.strong / W.n;
   const jb = W.junc.filter(([n]) => n > 20);
   const worst = jb.reduce((m, [n, s]) => Math.max(m, s / n), 0);
   say(`wet roads ${name}: ${W.n} carriageway vertices, ${(share * 100).toFixed(1)}% strongly glossy, mean wet ${(W.sum / W.n).toFixed(2)}, ${(100 * W.jumps / W.pairs).toFixed(2)}% hard steps, ${jb.length} junctions, worst junction ${(worst * 100).toFixed(0)}% glossy`);
   ok(share >= 0.1 && share <= 0.4, `${name}: strongly glossy road share ${(share * 100).toFixed(1)}% in 10..40%`);
   ok(W.sum / W.n < WF.meanMax, `${name}: mean wetness ${(W.sum / W.n).toFixed(2)} < ${WF.meanMax} (damp road, not a sheet)`);
   ok(W.jumps / W.pairs < 0.01, `${name}: wetness smooth along the road (${(100 * W.jumps / W.pairs).toFixed(2)}% of neighbour steps > ${WF.jump})`);
   ok(worst < 0.7, `${name}: no junction wet all over (worst ${(worst * 100).toFixed(0)}% glossy)`);
   {
    /* winter-road pattern (streetKit.json road.track / windrowPat): the colour varies across a lane, the windrow is lumpy and dirtier on the road side */
    const LN = R.stats.lane;
    const tr = LN.t / LN.nt;
    const bt = LN.b / LN.nb;
    say(`road pattern ${name}: track luminance ${tr.toFixed(3)} (${LN.nt}), between ${bt.toFixed(3)} (${LN.nb})`);
    ok(LN.nt > 50 && LN.nb > 50 && bt - tr >= 0.05, `${name}: wheel track darker than between the tracks by ${(bt - tr).toFixed(3)} (>= 0.05)`);
    const BK = R.stats.bank;
    const m = BK.top.reduce((a, v) => a + v, 0) / BK.top.length;
    const sd = Math.sqrt(BK.top.reduce((a, v) => a + (v - m) ** 2, 0) / BK.top.length);
    const lt = BK.lumTop / BK.nTop;
    const lr = BK.lumRoad / BK.nRoad;
    say(`windrow ${name}: ${BK.top.length} crest vertices, height mean ${m.toFixed(3)} std ${sd.toFixed(3)}, luminance road side ${lr.toFixed(3)} top ${lt.toFixed(3)}`);
    ok(BK.top.length > 50 && sd >= 0.04, `${name}: windrow height varies (std ${sd.toFixed(3)} m >= 0.04)`);
    ok(BK.nRoad > 50 && lr < lt - 0.03, `${name}: windrow road side darker than its top (${lr.toFixed(3)} < ${lt.toFixed(3)})`);
   }
   if (name === 'Modern city') {
    /* lamp light pools (road.poolLight): one pool per lamp of a pool type, light at the centre, none beyond every radius, none at all on the old-era keys' absence */
    const PLK = KIT.road.poolLight;
    const pools = R.pools;
    ok(pools.length > 0 && pools.length + R.stats.deadLamps === R.stats.poolLamps && R.stats.deadLamps <= Math.ceil(R.stats.poolLamps * 0.12), `${name}: ${pools.length} pools + ${R.stats.deadLamps} dead lamps = ${R.stats.poolLamps} pool-type lamps`);
    const keys = ['asphalt', 'rwet', 'rsnow', 'pavers'].filter(k => R.g[k]);
    ok(keys.every(k => R.g[k].attributes.pl?.count === R.g[k].attributes.position.count), `${name}: pl attribute on ${keys.join(' ')}`);
    let near = 0;
    let nearOk = 0;
    let far = 0;
    let farBad = 0;
    let maxL = 0;
    for (const k of keys) {
     const P = R.g[k].attributes.position;
     const L = R.g[k].attributes.pl;
     for (let i = 0; i < P.count; i++) {
      const lum = L.getX(i) + L.getY(i) + L.getZ(i);
      maxL = Math.max(maxL, lum);
      const d = pools.reduce((m, q) => Math.min(m, Math.hypot(P.getX(i) - q.x, P.getZ(i) - q.z) / q.r), 9);
      const dm = pools.reduce((m, q) => Math.min(m, Math.hypot(P.getX(i) - q.x, P.getZ(i) - q.z)), 99);
      if (dm < 1.5) {
       near++;
       if (lum > 0.3) nearOk++;
      }
      if (d >= 1) {
       far++;
       if (lum !== 0) farBad++;
      }
     }
    }
    say(`pool light ${name}: ${near} vertices within 1.5 m of a centre (${nearOk} lit > 0.3), ${far} beyond every radius (${farBad} lit), peak ${maxL.toFixed(2)}, gain ${PLK.gain}`);
    ok(near > 0 && nearOk / near > 0.95, `${name}: vertices within 1.5 m of a pool centre carry light (${nearOk}/${near})`);
    ok(far > 0 && farBad === 0, `${name}: no pool light beyond r (${far} vertices)`);
    /* lamp air glow (gen/lampGlow.json): one halo quad and one cone per lit lamp, no light at day, rising with fog */
    {
     const GD = await imp('src/gen/lampGlowData.js');
     const heads = R.lamps.filter(l => GD.isLit(l.t)).map(l => ({ x: l.x, y: l.y, z: l.z, gy: l.gy, type: l.t }));
     const { halo, cone } = GD.glowGeometry(heads);
     const seg = json('src/gen/lampGlow.json').cone.segments;
     ok(heads.length > 0 && heads.length === R.stats.poolLamps, `${name}: ${heads.length} lit lamp heads = ${R.stats.poolLamps} pool-type lamps`);
     ok(halo.attributes.position.count === heads.length * 4 && halo.index.count === heads.length * 6, `${name}: one halo quad per lit lamp (${halo.attributes.position.count / 4})`);
     ok(cone.attributes.position.count === heads.length * seg * 2 && cone.index.count === heads.length * seg * 6, `${name}: one cone per lit lamp (${cone.attributes.position.count / (seg * 2)})`);
     ok(heads.every(h => h.y > h.gy), `${name}: every lamp head is above its ground`);
     /* halo billboard on the CPU: every corner within rad * grow * sqrt2 of its head, whatever the camera axes */
     {
      const ax = [[[1, 0, 0], [0, 1, 0]], [[0.6, 0, 0.8], [0, 1, 0]], [[0, 0, 1], [1, 0, 0]]];
      let worst = 0;
      for (const [r, u] of ax) {
       GD.orientHalo(halo, r, u, 2);
       const P = halo.attributes.position;
       const cs = halo.userData.centers;
       for (let v = 0; v < P.count; v++) worst = Math.max(worst, Math.hypot(P.getX(v) - cs[v * 3], P.getY(v) - cs[v * 3 + 1], P.getZ(v) - cs[v * 3 + 2]) / (halo.userData.rad[v] * 2));
      }
      ok(worst > 0.5 && worst <= Math.SQRT2 + 1e-4, `${name}: halo corners stay within rad * grow * sqrt2 of the head (worst ${worst.toFixed(3)})`);
      ok(Number.isFinite(halo.boundingBox?.max?.x ?? 0), `${name}: halo finite`);
     }
     const d0 = GD.glowGain(0, 0.1, 9000, true);
     ok(d0.halo === 0 && d0.cone === 0, `${name}: glow gain is 0 at day even in fog and snow`);
     const gs = [0, 0.01, 0.02, 0.04, 0.1].map(f => GD.glowGain(1, f));
     ok(gs.every((g, i) => !i || (g.halo > gs[i - 1].halo && g.cone > gs[i - 1].cone) || g.cone >= gs[i - 1].cone) && gs[3].halo > gs[0].halo && gs[3].cone > gs[0].cone && gs[3].grow > gs[0].grow, `${name}: glow gain rises with fog (${gs.map(g => g.halo.toFixed(2)).join(' < ')})`);
     ok(GD.glowGain(1, 0, 8000, true).cone > GD.glowGain(1, 0).cone, `${name}: falling snow adds cone gain`);
     const c = GD.lampColour('led-pole');
     ok(Math.max(...c) === 1 && c.every(v => v > 0), `${name}: glow colour from road.pool.<type>.col (${c.map(v => v.toFixed(2))})`);
    }
   }
  }
  /* window spill (road.windowSpill, gen/poolLight.js makeSpillLight): lit ground-floor windows and shopfronts light the pavement in front of them (a patch within reach), the light is warm (R > G > B), and a town without lit windows has no spill */
  {
   const { makeSpillLight } = await imp('src/gen/poolLight.js');
   const WS = KIT.road.windowSpill;
   ok(WS.col[0] > WS.col[1] && WS.col[1] > WS.col[2], `window spill colour is warm (R > G > B): ${WS.col}`);
   const t = runTown({ seed: 4, era: 'modern', radius: 200, cells: 125, wall: false, gates: 4, lanes: 0.4, streetW: 6, coreR: 80 }, { H: height, wet: () => false, at: [0, 0] });
   const mk = light => buildStreets({ era: t.era, coreX: 0, coreZ: 0, coreR: 80, seed: 4, snow: 0.6, list: t.list, houses: true, light }, { Ht: height, tCol: () => [0.9, 0.92, 0.95] });
   const lit = mk(true);
   const dark = mk(false);
   ok(lit.spills.length > 0, `window spill: ${lit.spills.length} spill patches from lit windows / shops / doors`);
   ok(dark.spills.length === 0, 'window spill: no spill from dark windows (lights off: 0 patches)');
   const ground = lit.spills.filter(q => q[1] <= WS.maxH);
   const L = makeSpillLight(lit.spills);
   let reach = 0;
   let warm = 0;
   for (const q of ground) {
    const d = WS.depth[0] * 0.5;
    const v = L(q[0] + q[3] * d, q[2] + q[4] * d);
    if (v[0] > 0) reach++;
    if (v[0] > v[1] && v[1] > v[2] && v[2] >= 0) warm++;
   }
   ok(ground.length > 0 && reach === ground.length, `window spill: every lit ground / first-floor window has a patch within reach (${reach}/${ground.length})`);
   ok(warm === reach, `window spill: every patch is warm, R > G > B (${warm}/${reach})`);
   const q0 = ground[0];
   const at = d => L(q0[0] + q0[3] * d, q0[2] + q0[4] * d)[0];
   ok(at(WS.depth[1] + 3) === 0 && at(0.3) > at(WS.depth[0] * 0.9), 'window spill: fades with distance from the facade');
   ok(makeSpillLight([]) === null, 'window spill: no windows, no light');
  }
 }
}
if (PRINT) {
 process.stdout.write(JSON.stringify(cur, null, 1) + '\n');
 process.exit(0);
}
/* ---- traffic light: the mast head hangs from the arm, the arm reaches the head, the pole reaches the arm ---- */
{
 /* document stub: ez-tree (pulled in by streetProps) loads textures at import */
 const el = () => { const L = {}; return { getContext: () => null, style: {}, width: 0, height: 0, addEventListener: (k, f) => (L[k] = f), removeEventListener() {}, set src(v) { setTimeout(() => L.error?.(new Error('no images')), 0); } }; };
 globalThis.document ??= { createElement: el, createElementNS: el };
 globalThis.window ??= globalThis;
 globalThis.location ??= { protocol: 'http:' };
 const { streetProp } = await imp('src/gen/streetProps.js');
 const P = streetProp('traffic-light');
 const pts = k => { const a = P.g[k].attributes.position; return Array.from({ length: a.count }, (_, i) => [a.getX(i), a.getY(i), a.getZ(i)]); };
 const plain = pts('plain').filter(q => q[0] < -1 && q[2] < 0.1);
 const steel = pts('steel');
 const top = Math.max(...plain.map(q => q[1]));
 const reach = steel.filter(q => q[0] > -1.6 && q[0] < -1.2).reduce((m, q) => Math.min(m, Math.abs(q[1] - top)), 9);
 const poleTop = Math.max(...steel.filter(q => Math.hypot(q[0], q[2]) < 0.2).map(q => q[1]));
 ok(reach <= 0.02, `traffic light: mast head top touches arm / hanger steel (gap ${reach.toFixed(3)} m)`);
 ok(poleTop >= KIT.signals.armY - 0.6, `traffic light: pole reaches the arm (top ${poleTop.toFixed(2)} m, arm ${KIT.signals.armY} m)`);
}
ok(SIGN > 0 && SIGDUP === 0, `traffic light: ${SIGN} signal poles in the demo towns, ${SIGDUP} pairs closer than 1.5 m`);
{
 const { streetProp: sp2 } = await imp('src/gen/streetProps.js');
 const Q = sp2('traffic-light');
 const bb = k => { const a = Q.g[k].attributes.position; let mx = -9, mn = 9; for (let i = 0; i < a.count; i++) if (a.getX(i) > -1.6 && a.getX(i) < -1.1 && Math.abs(a.getZ(i)) < 0.3) { mx = Math.max(mx, a.getY(i)); mn = Math.min(mn, a.getY(i)); } return mx - mn; };
 ok(Math.abs(bb('plain') - KIT.signals.head.h) < 0.12, `traffic light: one slim head, ${bb('plain').toFixed(2)} m tall`);
 ok(KIT.signals.head.w <= 0.35 && KIT.signals.head.h <= 1, 'traffic light: head <= 0.35 x 1 m');
}
const GOLD = json('tools/graph/street-kit.golden.json');
for (const k of new Set([...Object.keys(GOLD), ...Object.keys(cur)])) ok(GOLD[k] === cur[k], `output ${k}${GOLD[k] === cur[k] ? '' : `: golden ${GOLD[k]} now ${cur[k]}`}`);
console.log(bad ? `street-kit-check: ${bad} failed` : 'street-kit-check: ok');
process.exit(bad ? 1 : 0);
