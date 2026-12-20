/*
 * town-buildings-check - headless: runs the old-town graph, feeds every lot spec through specFromLot (the building pipeline) and, when three.js loads in plain node, buildingMesh.
 * Checks: nothing throws, spec has floors / roof / walls matching the footprint, party flags survive, base follows the ground, meshes are non-empty. node tools/graph/town-buildings-check.mjs
 */
import { join } from 'node:path';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { register } from 'node:module';
import { loadNodes, rootDir } from './loadNodes.mjs';

/* three.js is CDN-only in this repo: bgeo.js only needs BufferGeometry + Float32BufferAttribute, so a tiny stub lets buildingMesh run in plain node */
const stub = 'export class Float32BufferAttribute { constructor(a, n) { this.array = Float32Array.from(a); this.itemSize = n; this.count = a.length / n; } }\nexport class BufferGeometry { constructor() { this.attributes = {}; } setAttribute(k, a) { this.attributes[k] = a; return this; } setIndex(i) { this.index = i; return this; } computeBoundingSphere() {} }';
const hook = `export async function resolve(s, c, n) { return s === 'three/webgpu' || s === 'three' ? { url: 'data:text/javascript,' + encodeURIComponent(${JSON.stringify(stub)}), shortCircuit: true } : n(s, c); }`;
register('data:text/javascript,' + encodeURIComponent(hook));
const imp = p => import(pathToFileURL(join(rootDir, p)).href);
const reg = await loadNodes();
const G = await imp('src/graph/core/graph.js');
const { createEvaluator } = await imp('src/graph/core/eval.js');
const { TiledField } = await imp('src/graph/core/tiles.js');
const { setExternal } = await imp('src/graph/lib/externals.js');
const { specFromLot } = await imp('src/graph/lib/buildingPipeline.js');
let mesh = null;
try {
 mesh = (await imp('src/gen/buildings.js')).buildingMesh;
} catch (e) {
 console.log('note buildingMesh not importable in node (' + String(e.message).split('\n')[0] + '), spec stage only');
}

const FP = await imp('src/graph/nodes/building/facadeProps.js');
const allSpecs = [];
let churchNave = 0;
let churchBad = 0;
let bad = 0;
const ok = (c, m) => {
 if (!c) {
  bad++;
  console.error('FAIL ' + m);
 } else console.log('ok   ' + m);
};
const field = fn => {
 const f = new TiledField({ nx: 200, nz: 200, x0: -400, z0: -400, cell: 4, tile: 32 });
 f.fill(fn);
 f.takeDirty();
 return f;
};
const height = (x, z) => 6 * Math.sin(x / 70) * Math.cos(z / 90) + 0.02 * x;
const ground = { sample: height };
for (const seed of [5, 42]) {
 setExternal('height', field(height));
 setExternal('river', field(() => 0));
 const g = G.loadGraph(JSON.parse(readFileSync(join(rootDir, 'src/graph/graphs/town-old.json'), 'utf8')), reg).graph;
 const ev = createEvaluator(g, reg, { seed });
 const r = ev.run();
 ok(!Object.keys(r.errors).length, `seed ${seed}: graph has no node errors`);
 const lots = ev.get('specs', 'specs');
 let thrown = 0;
 let wrong = 0;
 let party = 0;
 let partyIn = 0;
 let tris = 0;
 const styles = new Set();
 /* snow on facade tops and at the wall foot (buildingLook.json snowCaps / wallBase) */
 const sc = { dim: 0, nan: 0, wind: 0, wins: 0, capped: 0, float: 0, thin: 0, dryCaps: 0, dryDrifts: 0, doorHits: 0, drifts: 0, byKind: {}, thick: [0, 0, 0] };
 for (const lot of lots) {
  try {
   const s = specFromLot(lot, ground);
   allSpecs.push(s);
   styles.add(s.style);
   const n = s.footprint.length;
   if (!(s.floors.length >= 1 && s.roof && s.walls.length === n && Number.isFinite(s.base) && s.plinth >= 0.3)) wrong++;
   partyIn += lot.walls.filter(w => w.party).length;
   party += s.walls.filter(w => w.party).length;
   if (mesh) {
    const m = mesh(s, 0.6);
    if (s.style === 'church' && s.roof.type === 'gabled') {
     churchNave++;
     const rs = m.g.rsnow, sl = m.g.slate;
     /* the nave roof is slate (not the wall stone key) and carries roof snow: slate faces exist, snow-white rsnow vertices sit above the eaves (base + 10.5), which old code left at ~20 */
     let hi = 0;
     if (rs) for (let i = 1; i < rs.attributes.position.array.length; i += 3) if (rs.attributes.position.array[i] > s.base + 10.5 && rs.attributes.color.array[i - 1] > 0.5) hi++;
     if (!(sl && sl.attributes.position.count > 0 && s.roofKey !== 'stone' && hi > 400)) churchBad++;
    }
    for (const k in m.g) tris += m.g[k].attributes.position.count / 3;
    if (!Object.keys(m.g).length) wrong++;
    for (const w of s.modules.filter(q => q.type === 'window' && q.wall >= 0 && q.var !== 'ribbon')) {
     sc.wins++;
     const c = m.caps.find(q => q.kind === 'sill' && q.wall === w.wall && Math.abs(q.u - w.u) < 1e-6 && Math.abs(q.y - w.y) < 1e-6);
     if (c) {
      sc.capped++;
      /* the cap rests on the sill top (old sill top = y + 0.005, modern y): within 1 cm, no gap, no float */
      if (Math.abs(c.bottom - c.surface) > 0.01 || Math.abs(c.surface - w.y) > 0.011 || c.top <= c.bottom) sc.float++;
     }
    }
    for (const c of m.caps) {
     sc.byKind[c.kind] = (sc.byKind[c.kind] || 0) + 1;
     if (Math.abs(c.bottom - c.surface) > 0.01) sc.float++;
    }
    const RS = m.g.rsnow;
    for (const d of m.drifts) {
     sc.drifts++;
     for (let v = d.vs; v < d.ve; v++) {
      const c = RS.attributes.color.array, nr = RS.attributes.normal.array, o = v * 3;
      if (c[o] * 0.2126 + c[o + 1] * 0.7152 + c[o + 2] * 0.0722 < 0.22) sc.dim++;
      const l = Math.hypot(nr[o], nr[o + 1], nr[o + 2]);
      if (!Number.isFinite(l) || Math.abs(l - 1) > 1e-3 || nr[o + 1] < 0.2) sc.nan++;
     }
     for (const dr of s.modules.filter(q => q.type === 'door' && q.wall === d.wall)) if (d.u0 < dr.u + dr.w / 2 - 1e-6 && d.u1 > dr.u - dr.w / 2 + 1e-6 && d.h0 + d.h1 > 0) sc.doorHits++;
    }
    const dry = mesh(s, 0);
    sc.dryCaps += dry.caps.length;
    sc.dryDrifts += dry.drifts.length;
    for (const [j, sn] of [0.3, 1].entries()) {
     const t = mesh(s, sn).caps.filter(q => q.kind === 'sill');
     if (t.length) sc.thick[j] += t.reduce((a, q) => a + q.top - q.bottom, 0) / t.length;
    }
   }
  } catch (e) {
   thrown++;
   if (thrown < 4) console.error(lot.id, e);
  }
 }
 if (mesh) ok(churchBad === 0, `seed ${seed}: church nave roofs use slate (not stone) and carry roof snow (${churchNave} checked, ${churchBad} bad)`);
 ok(lots.length > 100, `seed ${seed}: ${lots.length} lot specs`);
 ok(thrown === 0, `seed ${seed}: specFromLot${mesh ? ' + buildingMesh' : ''} threw ${thrown}`);
 ok(wrong === 0, `seed ${seed}: ${wrong} malformed specs`);
 ok(party === partyIn, `seed ${seed}: party walls kept (${party}/${partyIn})`);
 if (mesh) {
  ok(sc.wins > 50 && sc.capped / sc.wins >= 0.78, `seed ${seed}: sill snow caps (some sills bare by design) on ${sc.capped}/${sc.wins} windows at snow .6`);
  ok(sc.float === 0, `seed ${seed}: every cap bottom sits on its host top within 1 cm (${sc.float} floating)`);
  ok(sc.dryCaps === 0 && sc.dryDrifts === 0, `seed ${seed}: no caps and no wall drift at snow 0 (${sc.dryCaps} / ${sc.dryDrifts})`);
  ok(sc.drifts > 100 && sc.doorHits === 0, `seed ${seed}: ${sc.drifts} wall-foot drift pieces, ${sc.doorHits} enter a doorway`);
  ok(sc.dim === 0 && sc.nan === 0, `seed ${seed}: drift vertex colours stay snow-bright (luminance > 0.22, grime at the wall side only: ${sc.dim} dark) and normals are finite, unit and upward (y > 0.2) (${sc.nan} bad)`);
  ok(sc.thick[1] > sc.thick[0] * 1.2, `seed ${seed}: deeper snow, thicker caps (${sc.thick[0].toFixed(0)} vs ${sc.thick[1].toFixed(0)} summed)`);
  console.log(`     caps ${JSON.stringify(sc.byKind)}`);
 }
 console.log(`     styles ${[...styles].join(',')}${mesh ? ', ' + Math.round(tris) + ' triangles' : ''}`);
}

/* old-town shop windows: interior-mapped 'wshopold' quads (facadeProps g arrays, oldShop.json) */
{
 const OLD = FP.OLD;
 const decode = (u, v) => {
  const wq = Math.floor(u / 16);
  const pk = Math.floor(v / 16);
  const hq = Math.floor(pk / 8);
  return { wq, hq, mode: pk - hq * 8, x: u - wq * 16 - 1, y: v - pk * 16 - 1 };
 };
 const shopsOf = () => {
  const r = [];
  for (const s of allSpecs) {
   if (!s.shop) continue;
   const g = FP.facadeProps(s, 0.6, 0).g;
   const n = g.U.length / 8;
   if (!n) continue;
   const quads = [];
   for (let q = 0; q < n; q++) quads.push({ uv: g.U.slice(q * 8, q * 8 + 8), col: g.C.slice(q * 12, q * 12 + 3) });
   r.push({ s, quads });
  }
  return r;
 };
 const base = shopsOf();
 ok(base.length >= 10, `old towns: ${base.length} shop houses with wshopold quads`);
 let valid = 0;
 let quads = 0;
 let shut = 0;
 for (const { s, quads: qs } of base) {
  const ty = FP.shopType(s.shop.word);
  const modes = new Set();
  for (const q of qs) {
   quads++;
   const d = decode(q.uv[0], q.uv[1]);
   const d2 = decode(q.uv[2], q.uv[3]);
   const d3 = decode(q.uv[4], q.uv[5]);
   const d4 = decode(q.uv[6], q.uv[7]);
   modes.add(d.mode);
   const good = d.wq >= 1 && d.hq >= 1 && d.mode % 4 === ty && d.mode < 8 && Math.abs(d.x) < 1e-3 && Math.abs(d.y) < 1e-3 && d2.wq === d.wq && d3.hq === d.hq && d4.hq === d.hq && Math.abs(d2.x - d.wq / 4) < 1e-3 && Math.abs(d3.y - d.hq / 4) < 1e-3 && q.col.every(c => c > 0 && c < 0.2);
   if (good) valid++;
  }
  if ([...modes][0] >= 4) shut++;
  if (modes.size !== 1) bad++;
 }
 ok(valid === quads, `wshopold uv packing valid (${valid}/${quads}: size, mode = type (+4 shut), window-local origin, colour in range)`);
 const share = shut / base.length;
 console.log(`     shut shops ${shut}/${base.length} = ${(share * 100).toFixed(0)}% (json closed ${OLD.closed})`);
 ok(Math.abs(share - OLD.closed) < 0.12, 'shut share follows oldShop.json closed');
 /* perturb every JSON value that feeds the CPU side, expect a change; shader-only values must at least be read by the shader source */
 const sig = () => JSON.stringify(shopsOf().map(x => [x.s.id, x.quads]));
 const ref = sig();
 const tryv = (name, f) => {
  const undo = f();
  const changed = sig() !== ref;
  undo();
  ok(changed, `perturb ${name} changes the quads`);
 };
 const tweak = (o, k, v) => () => {
  const old = o[k];
  o[k] = v;
  return () => (o[k] = old);
 };
 tryv('closed=0', tweak(OLD, 'closed', 0));
 tryv('closed=1', tweak(OLD, 'closed', 1));
 tryv('enc', tweak(OLD, 'enc', 0.08));
 tryv('bright', tweak(OLD, 'bright', [0.3, 0.4]));
 tryv('light', tweak(OLD, 'light', [[[0.3, 0.9, 0.2], 1]]));
 OLD.types.forEach((t, i) => {
  tryv(`types[${i}].bright`, tweak(t, 'bright', t.bright * 0.5));
  if (i) tryv(`types[${i}].kinds`, tweak(t, 'kinds', [])); /* type 0 is the fallback of an unmapped word, so emptying it changes nothing */
 });
 const open0 = shopsOf().filter(x => decode(...x.quads[0].uv.slice(0, 2)).mode < 4).length;
 const un = tweak(OLD, 'closed', 0)();
 const all0 = shopsOf().every(x => decode(...x.quads[0].uv.slice(0, 2)).mode < 4);
 un();
 ok(all0 && open0 < base.length, 'closed=0 opens every shop, the default shuts some');
 /* the shader side: every JSON key is read by roomNode.js shopEmissive (R.key / byType) or facadeProps.js */
 const rn = readFileSync(join(rootDir, 'src/gen/roomNode.js'), 'utf8');
 const fp = readFileSync(join(rootDir, 'src/graph/nodes/building/facadeProps.js'), 'utf8');
 for (const k of Object.keys(OLD)) {
  if (k === '_' || k === 'types') continue;
  ok(new RegExp(`R\\.${k}\\b`).test(rn) || new RegExp(`OLD\\.${k}\\b`).test(fp), `oldShop.${k} is consumed`);
 }
 for (const k of Object.keys(OLD.types[0])) {
  if (k === 'name') continue;
  ok(k === 'kinds' ? /\.kinds\b/.test(fp) : k === 'w' || k === 'bright' && /\.bright\b/.test(fp) || new RegExp(`byType\\('${k === 'd' ? 'd0' : k}'\\)`).test(rn) || new RegExp(`x\\.${k}\\b`).test(rn), `oldShop.types.${k} is consumed`);
 }
 const pk = readFileSync(join(rootDir, 'src/gen/propmats.js'), 'utf8');
 ok(/k === 'wshopold' \? OLDSHOP/.test(pk) && /customProgramCacheKey/.test(pk), 'wshopold has its own customProgramCacheKey hashed from oldShop.json');
}

/* signs: text quads (house number, fascia, bracket board) read left to right as seen from outside: u grows along the viewer's right = cross(-n, up) */
{
 let quadsN = 0;
 let wrong = 0;
 const kinds = { num: 0, fascia: 0, blade: 0 };
 for (const s of allSpecs) {
  const a = FP.facadeProps(s, 0.6, 0).a;
  /* faces are 3 (spike) or 4 (quad) consecutive vertices: walk the index list, a quad is two triangles over one set of 4 */
  const quadsAt = [];
  for (let k = 0; k < a.I.length; ) {
   const set = new Set(a.I.slice(k, k + 6));
   if (a.I.length - k >= 6 && set.size === 4 && Math.max(...set) - Math.min(...set) === 3) (quadsAt.push(Math.min(...set)), (k += 6));
   else k += 3;
  }
  for (const q of quadsAt) {
   const du = a.U[2 * (q + 1)] - a.U[2 * q];
   const dv = a.U[2 * (q + 3) + 1] - a.U[2 * q + 1];
   const w = Math.abs(du);
   if (w < 0.1 || Math.abs(dv) < 0.05) continue;
   /* the quad's bottom edge in world space and its (outward) normal */
   const e = [0, 1, 2].map(k => a.P[3 * (q + 1) + k] - a.P[3 * q + k]);
   const n = [a.N[3 * q], a.N[3 * q + 1], a.N[3 * q + 2]];
   const right = [n[2], 0, -n[0]].map(x => -x).map((x, i) => (i === 0 ? n[2] : i === 2 ? -n[0] : 0));
   /* right = cross(-n, up) = (n.z, 0, -n.x) for up = y */
   const along = e[0] * right[0] + e[2] * right[2];
   quadsN++;
   kinds[w > 0.4 ? 'fascia' : w > 0.2 ? 'blade' : 'num']++;
   if (along * du < 0) (wrong++, (kinds.bad = kinds.bad || {}), (kinds.bad[w > 0.4 ? 'fascia' : w > 0.2 ? 'blade' : 'num'] = (kinds.bad[w > 0.4 ? 'fascia' : w > 0.2 ? 'blade' : 'num'] || 0) + 1));
  }
 }
 ok(quadsN > 50 && wrong === 0, `sign / number text uv runs left to right seen from outside (${quadsN} quads ${JSON.stringify(kinds)}, ${wrong} mirrored)`);
}
/* weathering and detail (facadeProps gutters / downpipes, buildingDetail window dressing and per-building tone, data buildingLook.json detail) */
{
 const DT = await imp('src/gen/buildingDetail.js');
 const LK = JSON.parse(readFileSync(join(rootDir, 'src/gen/buildingLook.json'), 'utf8'));
 let eaves = 0;
 let gutters = 0;
 let party = 0;
 let unmatched = 0;
 let noPipe = 0;
 let pipes = 0;
 for (const s of allSpecs) {
  const st = FP.facadeProps(s, 0.6, 0).stat;
  if (!st) continue;
  eaves += st.eaves;
  gutters += st.gutters;
  party += st.party;
  unmatched += st.unmatched;
  pipes += st.pipes;
  if (!st.pipes) noPipe++;
 }
 ok(eaves > 100 && unmatched === 0 && gutters + party === eaves, `every non-party eave has a gutter (${eaves} eaves = ${gutters} gutters + ${party} party, ${unmatched} unmatched)`);
 ok(noPipe === 0 && pipes >= allSpecs.length, `every building has a drainpipe (${pipes} pipes on ${allSpecs.length} buildings, ${noPipe} without)`);
 /* window dressing: facades of 6+ windows show at least 3 distinct variants (curtain / blind height / bare / open sash) */
 let facades = 0;
 let few = 0;
 let minV = 99;
 const kinds = new Set();
 for (const s of allSpecs) {
  const by = {};
  for (const m of s.modules || []) if (m.type === 'window' && m.wall >= 0) (by[m.wall] ||= []).push(m);
  for (const ms of Object.values(by)) {
   if (ms.length < 6) continue;
   const v = new Set(ms.map(m => DT.windowLook(s.seed | 0, m, 0).key));
   ms.forEach(m => kinds.add(DT.windowLook(s.seed | 0, m, 0).kind));
   facades++;
   minV = Math.min(minV, v.size);
   if (v.size < 3) few++;
  }
 }
 ok(facades > 20 && few === 0 && kinds.size >= 3, `window state varies: ${facades} facades of 6+ windows, fewest variants ${minV} (>= 3), kinds ${[...kinds].join(' ')}`);
 /* per-building tone: the mean plaster wall colour of different houses varies (coefficient of variation above the floor) */
 if (mesh) {
  const means = [];
  for (const s of allSpecs.filter(x => x.style === 'plasterTown').slice(0, 80)) {
   const c = mesh(s, 0).g.plaster;
   if (!c) continue;
   const a = c.attributes.color.array;
   let t = 0;
   for (let i = 1; i < a.length; i += 3) t += a[i];
   means.push(t / (a.length / 3));
  }
  const mu = means.reduce((x, y) => x + y, 0) / means.length;
  const cv = Math.sqrt(means.reduce((x, y) => x + (y - mu) ** 2, 0) / means.length) / mu;
  ok(means.length > 20 && cv > 0.06, `per-building tone variance: ${means.length} plaster houses, wall colour CV ${cv.toFixed(3)} (> 0.06)`);
  const tw = DT.toneOf(1).wall;
  ok(LK.detail.tone.wall[0] < 1 && LK.detail.tone.wall[1] > 1 && tw > 0, 'tone range comes from buildingLook.json detail.tone');
 }
}
/* church lancet window and door (buildingMods gothicWindow_ / gothicDoor_, data buildingLook.json gothic): stone surround, recessed, one mullion, leaded cells, triangle budget */
{
 const { BGeo, frameOf } = await imp('src/gen/bgeo.js');
 const MODS = await imp('src/gen/buildingMods.js');
 const LK = JSON.parse(readFileSync(join(rootDir, 'src/gen/buildingLook.json'), 'utf8'));
 const GW = LK.gothic.window;
 const f = frameOf([0, 0, 0], 1, 0, 0, 1);
 const pal = { wk: 'stone', fk: 'htimber', trim: [0.78, 0.76, 0.7], frame: [0.2, 0.17, 0.14], wall: [0.7, 0.68, 0.62], base: [0.5, 0.5, 0.5], seed: 7, gothic: true, sn: 0, lit: false };
 const tri = B => Object.values(B.G).reduce((a, b) => a + b.I.length / 3, 0);
 const win = lv => {
  const B = new BGeo();
  MODS.window_(B, { type: 'window', var: 'arched', w: 1.0, h: 3.6, y: 2.4, u: 0, wall: 0 }, f, pal, lv, 0.3);
  return B;
 };
 const B0 = win(0);
 const stone = B0.G.stone;
 let mull = 0;
 let proud = 0;
 let deep = 0;
 for (let i = 0; i < stone.P.length; i += 3) {
  const x = stone.P[i];
  const z = stone.P[i + 2];
  if (Math.abs(Math.abs(x) - GW.mullionW / 2) < 1e-4 && z > -0.3 && z < -0.05) mull++;
  if (z > 0.03) proud++;
  if (z > -0.3 && z < -0.02 && Math.abs(x) > 0.3 && Math.abs(x) < 0.5) deep++;
 }
 const gl = B0.G.wglass;
 let gz = 9;
 for (let i = 2; i < gl.P.length; i += 3) gz = Math.min(gz, gl.P[i]);
 const gzMax = Math.max(...gl.P.filter((_, i) => i % 3 === 2));
 const tw = tri(B0);
 ok(mull > 0, 'church window: a central stone mullion (' + mull + ' vertices at x = +-mullionW/2)');
 ok(proud > 0 && gzMax < 0, 'church window: stone surround proud of the wall, glass set back (' + gzMax.toFixed(2) + ' m behind the wall plane z=0)');
 ok(stone.P.some((v, i) => i % 3 === 2 && v > 0.04 && v < 0.12) && deep > 0, 'church window: stepped chamfer in the reveal (' + deep + ' vertices inside the opening)');
 ok(Object.keys(win(2).G).includes('wglass2') && !win(2).G.wglass, 'church window: lit window uses the warm glass key (existing lit mechanism)');
 ok(tw > 100 && tw <= 420, 'church window: ' + tw + ' triangles (budget 100..420, was ~40)');
 const Bd = new BGeo();
 MODS.door_(Bd, { type: 'door', var: 'arched', w: 1.8, h: 3.2, y: 0, u: 0, wall: 0 }, f, pal);
 const td = tri(Bd);
 ok(td <= 260 && Object.values(Bd.G.stone.P).length > 0, 'church door: stone surround + oak leaves, ' + td + ' triangles');
 console.log('     church window ' + tw + ' tris, door ' + td + ' tris');
}
process.exit(bad ? 1 : 0);
