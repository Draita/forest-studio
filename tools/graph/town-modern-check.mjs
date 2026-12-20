/*
 * town-modern-check - headless: runTown for the modern and mixed eras, every lot spec through specFromLot + buildingMesh.
 * Checks: nothing throws, no NaN in the meshes, the same seed gives the same town, the styles follow the era, a ~300 building modern town builds in under 3 s.
 *   node tools/graph/town-modern-check.mjs
 */
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { register } from 'node:module';
import { loadNodes, rootDir } from './loadNodes.mjs';

/* three.js is CDN-only in this repo: bgeo.js only needs BufferGeometry + Float32BufferAttribute, so a tiny stub lets buildingMesh run in plain node */
const stub = 'export class Float32BufferAttribute { constructor(a, n) { this.array = Float32Array.from(a); this.itemSize = n; this.count = a.length / n; } }\nexport class BufferGeometry { constructor() { this.attributes = {}; } setAttribute(k, a) { this.attributes[k] = a; return this; } setIndex(i) { this.index = i; return this; } computeBoundingSphere() {} }';
const hook = `export async function resolve(s, c, n) { return s === 'three/webgpu' || s === 'three' ? { url: 'data:text/javascript,' + encodeURIComponent(${JSON.stringify(stub)}), shortCircuit: true } : n(s, c); }`;
register('data:text/javascript,' + encodeURIComponent(hook));
const imp = p => import(pathToFileURL(join(rootDir, p)).href);
const reg = await loadNodes();
const { runTown } = await imp('src/graph/sinks/townRun.js');
const { TiledField } = await imp('src/graph/core/tiles.js');
const { setExternal } = await imp('src/graph/lib/externals.js');
const { specFromLot } = await imp('src/graph/lib/buildingPipeline.js');
let mesh = null;
try {
 mesh = (await imp('src/gen/buildings.js')).buildingMesh;
} catch (e) {
 console.log('note buildingMesh not importable in node (' + String(e.message).split('\n')[0] + '), spec stage only');
}
const height = (x, z) => 3 * Math.sin(x / 70) * Math.cos(z / 90);
const field = fn => {
 const f = new TiledField({ nx: 200, nz: 200, x0: -400, z0: -400, cell: 4, tile: 32 });
 f.fill(fn);
 f.takeDirty();
 return f;
};
const ground = { sample: height };
const P = (era, seed, radius) => ({ seed, era, radius, cells: 125, wall: false, gates: 4, lanes: 0.4, streetW: 6, coreR: 80 });
let bad = 0;
const ok = (c, m) => {
 if (!c) {
  bad++;
  console.error('FAIL ' + m);
 } else console.log('ok   ' + m);
};
const build = (era, seed, radius) => {
 const t0 = performance.now();
 const t = runTown(P(era, seed, radius), { H: height, wet: () => false, at: [0, 0] });
 let tris = 0;
 let nan = 0;
 let thrown = 0;
 const styles = {};
 const hs = [];
 for (const lot of t.specs) {
  try {
   const s = specFromLot(lot, ground);
   styles[s.style] = (styles[s.style] || 0) + 1;
   if (mesh) {
    const m = mesh(s, 0.6);
    for (const k in m.g) {
     const a = m.g[k].attributes.position.array;
     tris += a.length / 9;
     for (let i = 0; i < a.length; i++) if (!Number.isFinite(a[i])) (nan++, (i = a.length));
    }
   }
   hs.push(s.footprint.map(p => p.map(v => v.toFixed(3))).join() + s.style + s.floors.length + (s.modules?.length ?? 0));
  } catch (e) {
   thrown++;
   if (thrown < 3) console.error(lot.id, e);
  }
 }
 return { t, ms: performance.now() - t0, tris: Math.round(tris), nan, thrown, styles, key: hs.join('|') };
};
setExternal('height', field(height));
setExternal('river', field(() => 0));
const a = build('modern', 4, 260);
console.log(`     modern r260: ${a.t.specs.length} buildings, ${a.ms.toFixed(0)} ms, ${a.tris} triangles, styles ${JSON.stringify(a.styles)}`);
ok(a.t.specs.length >= 250 && a.t.specs.length <= 400, 'modern town has about 300 buildings');
ok(a.thrown === 0 && a.nan === 0, `no throw (${a.thrown}) and no NaN (${a.nan})`);
ok(a.ms < 3000, 'a ~300 building modern town builds in under 3 s');
ok(!a.styles.plasterTown && !a.styles.halfTimber, 'modern: only modern styles');
function* build_specs(t) {
 for (const lot of t.specs) yield { s: specFromLot(lot, ground) };
}
const b = build('modern', 4, 260);
ok(a.key === b.key, 'modern: same seed, same town');
const c = build('mixed', 6, 260);
console.log(`     mixed r260: ${c.t.specs.length} buildings, ${c.ms.toFixed(0)} ms, ${c.tris} triangles, styles ${JSON.stringify(c.styles)}`);
ok(c.thrown === 0 && c.nan === 0, 'mixed: no throw, no NaN');
ok((c.styles.plasterTown || 0) + (c.styles.halfTimber || 0) > 10 && (c.styles.brickApartment || 0) + (c.styles.concreteBlock || 0) + (c.styles.curtainWall || 0) > 10, 'mixed: old core and modern ring');
const d = build('modern', 5, 260);
ok(d.key !== a.key, 'modern: another seed, another town');

/* curtain-wall towers: protruding mullions, crown, lobby storey, lit variety */
const LOOKJ = (await import(pathToFileURL(join(rootDir, 'src/graph/nodes/building/styles/modernLook.json')).href, { with: { type: 'json' } })).default;
const BM = await imp('src/gen/buildingMods.js');
const BG = await imp('src/gen/bgeo.js');
const CWL = LOOKJ.styles.curtainWall;
const Mx = { look: CWL, sd: 7, tone: 1, glass: [0.3, 0.45, 0.5], frame: [0.6, 0.62, 0.64], spandrel: [0.2, 0.3, 0.34], wall: [0.2, 0.3, 0.34] };
const Bx = new BG.BGeo();
const fr = BG.frameOf([0, 0, 0], 1, 0, 0, 1);
BM.modern_(Bx, { type: 'curtain', var: 'grid', wall: 0, u: 6, y: 0, w: 12, h: 3.9, cols: 8, floor: 1 }, fr, { mod: Mx }, 1);
const zmax = k => Math.max(...Bx.G[k].P.filter((v, i) => i % 3 === 2));
const zglass = Math.max(...[...(Bx.G.wglass?.P || []), ...(Bx.G.wdark?.P || [])].filter((v, i) => i % 3 === 2));
ok(Bx.G.metal && zmax('metal') >= zglass + CWL.fx.mullionD - 1e-6 && CWL.fx.mullionD >= 0.05, `curtain wall: mullion outer face ${zmax('metal').toFixed(2)} is ${CWL.fx.mullionD} m in front of the glass (${zglass.toFixed(2)})`);
let nl = 0;
let nc = 0;
let nb = 0;
let tot = 0;
const sdLit = [];
for (let sdv = 1; sdv <= 30; sdv++) {
 const Ms = { ...Mx, sd: sdv * 1.37 };
 let lit = 0;
 let all = 0;
 for (let fl = 0; fl < 24; fl++) for (let cell = 0; cell < 24; cell++) {
  const l = BM.litOf(Ms, 0, fl, cell);
  all++;
  if (l) {
   lit++;
   if (l.blind > 0) nb++;
   if (l.c[2] > l.c[0] * 0.8) nc++;
  }
 }
 sdLit.push(lit / all);
 nl += lit;
 tot += all;
}
const lf = nl / tot;
ok(lf > 0.1 && lf < 0.7 && sdLit.every(x => x > 0 && x < 1), `curtain wall: lit share at night ${(lf * 100).toFixed(0)} % (towers ${Math.min(...sdLit).toFixed(2)}..${Math.max(...sdLit).toFixed(2)}), none 0 or 100 %`);
ok(nb / nl > 0.05 && nb / nl < 0.6 && nc / nl > 0.1 && nc / nl < 0.9, `curtain wall: lit windows vary (blinds ${(nb / nl * 100).toFixed(0)} %, cool ${(nc / nl * 100).toFixed(0)} %)`);
{
 const CBL = LOOKJ.styles.concreteBlock;
 let n = 0;
 let l = 0;
 let dead = 0;
 for (let sdv = 1; sdv <= 60; sdv++) {
  const Mc = { look: CBL, sd: sdv * 7919 + 13, tone: 1 };
  let nn = 0;
  let ll = 0;
  for (let fl = 1; fl < 5; fl++) for (const cell of BM.zoneCells(Mc, 0, fl, 4)) {
   nn++;
   if (BM.litOf(Mc, 0, fl, cell)) ll++;
  }
  n += nn;
  l += ll;
  if (ll === 0) dead++;
 }
 const sh = l / n;
 ok(sh > CBL.lit.on[0] * 0.6 && sh < 1 && dead <= 6, `concrete block: lit share at night ${(sh * 100).toFixed(0)} % (data ${CBL.lit.on[0]}..${CBL.lit.on[1]}), ${dead}/60 street walls fully dark`);
}
/* street ground floors: every street-facing ground-floor wall of a modern building of at least 6.7 m carries a shop front or a glazed lobby (never a blank wall), and a plinth look exists for the punched styles */
{
 let streetWalls = 0;
 let blankStreet = 0;
 for (const lot of a.t.specs) {
  const s = specFromLot(lot, ground);
  s.walls.forEach((w, i) => {
   if (!w.street || w.party) return;
   const p = s.footprint[i];
   const q = s.footprint[(i + 1) % s.footprint.length];
   if (Math.hypot(q[0] - p[0], q[1] - p[1]) < 6.7) return;
   streetWalls++;
   if (!s.modules.some(m => m.wall === i && (m.type === 'shopfront' || m.type === 'curtain') && (m.floor ?? 0) === 0)) blankStreet++;
  });
 }
 ok(streetWalls > 100 && blankStreet === 0, `street ground floors: ${streetWalls} street walls of 6.7 m and more, ${blankStreet} without a shop front or lobby glass`);
 ok(LOOKJ.styles.concreteBlock.base?.h > 0.3 && LOOKJ.styles.brickApartment.base?.h > 0.3, 'modern look: dark plinth course on the punched styles');
}
let towers = 0;
let crowned = 0;
let lobbyOk = 0;
if (mesh) {
 for (const lot of build_specs(c.t)) {
  if (lot.s.style !== 'curtainWall') continue;
  towers++;
  const fls = lot.s.floors;
  if (fls[0].h > 1.5 * fls[1].h) lobbyOk++;
  const m = mesh(lot.s, 0);
  const top = Math.max(...m.g.concrete.attributes.position.array.filter((v, i) => i % 3 === 1));
  const beacon = m.g.wlit ? Math.max(...m.g.wlit.attributes.position.array.filter((v, i) => i % 3 === 1)) : 0;
  if (top > 0 && beacon > 0 && lot.s.roof) crowned++;
  if (towers >= 12) break;
 }
 ok(towers > 0 && lobbyOk === towers, `curtain wall: lobby storey > 1.5x a typical storey on ${lobbyOk}/${towers} towers`);
 ok(towers > 0 && crowned === towers, `curtain wall: every tower has a crown (louvre screen, beacons) ${crowned}/${towers}`);
}
/* facade depth: reveals, ribbon mullions + transoms, curtain transoms, parapet coping cap, rooftop kit (modernLook.json "facade") */
{
 const FX = LOOKJ.facade;
 ok(FX.reveal[0] >= 0.12 && FX.reveal[1] <= 0.25 && FX.reveal[0] < FX.reveal[1], `reveal range ${FX.reveal} m inside 0.12..0.25`);
 const rc = 0.18;
 const fr2 = BG.frameOf([0, 0, 0], 1, 0, 0, 1);
 let withTr = 0;
 let glassZ = -9;
 let mullZ = -9;
 let sillOk = false;
 for (let u = 0; u < 40; u++) {
  const Br = new BG.BGeo();
  const Mr = { look: LOOKJ.styles.concreteBlock, sd: 11, tone: 1, glass: [0.3, 0.4, 0.45], frame: [0.2, 0.22, 0.25], spandrel: [0.2, 0.3, 0.34], wall: [0.6, 0.6, 0.58] };
  BM.modern_(Br, { type: 'window', var: 'ribbon', wall: 0, u: 3 + u * 1.7, y: 3.4, w: 7.5, h: 1.5, rc }, fr2, { mod: Mr, seed: 11, sn: 0, wall: Mr.wall, wk: 'concrete' }, 1);
  const zs = k => (Br.G[k]?.P || [-9]).filter((v, i) => i % 3 === 2);
  const ys = k => (Br.G[k]?.P || [-9]).filter((v, i) => i % 3 === 1);
  glassZ = Math.max(...zs('wglass'), ...zs('wdark'), ...zs('wroom'));
  mullZ = Math.max(...zs('metal'));
  sillOk = Br.G.concrete && Math.max(...zs('concrete')) > 0;
  /* a transom = metal vertices strictly inside the glass band (not the head and sill bars) */
  if (ys('metal').some(y => y > 3.4 + 0.5 && y < 3.4 + 1.4)) withTr++;
 }
 ok(glassZ <= -rc + 0.05, `ribbon window: glass ${glassZ.toFixed(2)} m sits ${rc} m back in its reveal`);
 ok(mullZ >= glassZ + FX.ribbon.mullionD - 1e-6 && sillOk, `ribbon window: mullions ${mullZ.toFixed(2)} stand ${FX.ribbon.mullionD} m in front of the glass, sill ledge present`);
 ok(withTr > 5 && withTr < 40, `ribbon window: transoms on ${withTr}/40 ribbons (chance ${FX.ribbon.transom})`);
 const Bc = new BG.BGeo();
 BM.modern_(Bc, { type: 'curtain', var: 'grid', wall: 0, u: 6, y: 0, w: 12, h: 3.9, cols: 8, floor: 1 }, fr, { mod: Mx }, 1);
 const mys = Bc.G.metal.P.filter((v, i) => i % 3 === 1);
 ok(mys.some(y => y > 0.85 && y < 0.95) && FX.curtain.major >= 2, 'curtain wall: transom at the spandrel head, every ' + FX.curtain.major + 'th mullion heavier');
 /* parapet coping cap + rooftop kit on a synthetic 22 x 15 flat roof */
 const RF = await imp('src/graph/nodes/building/roofs/parapetFlat.js');
 const BR = await imp('src/gen/buildingRoof.js');
 const ring = [[0, 0], [22, 0], [22, 15], [0, 15]];
 let caps = 0;
 let kits = 0;
 let units = 0;
 let badPos = 0;
 for (let sdv = 1; sdv <= 40; sdv++) {
  const roof = RF.buildParapetFlat(ring, { parapet: 0.55, thickness: 0.25 });
  const Bq = new BG.BGeo();
  const pal = { seed: sdv * 977, sn: 0.6, SNOW: [0.8, 0.8, 0.85], wall: [0.6, 0.6, 0.58], wk: 'concrete', mod: Mx };
  BR.copingCap_(Bq, roof, 10, pal);
  const my = Bq.G.metal ? Bq.G.metal.P.filter((v, i) => i % 3 === 1) : [];
  const mx = Bq.G.metal ? Bq.G.metal.P.filter((v, i) => i % 3 === 0) : [];
  if (my.length && Math.abs(Math.max(...my) - (10 + 0.55 + FX.coping.cap)) < 1e-6 && Math.min(...mx) < -FX.coping.out + 1e-6) caps++;
  const Bk = new BG.BGeo();
  const n = BR.roofKit_(Bk, { floors: [{}, {}, {}], modules: [] }, roof, 10, pal, null);
  units += n;
  if (n > 0) kits++;
  for (const k of ['metal', 'concrete']) if (Bk.G[k]) for (let i = 0; i < Bk.G[k].P.length; i += 3) {
   const x = Bk.G[k].P[i];
   const z = Bk.G[k].P[i + 2];
   if (x < 0.3 || x > 21.7 || z < 0.3 || z > 14.7) badPos++;
  }
 }
 ok(caps >= 38, `parapet coping: metal cap ${FX.coping.cap} m over the parapet top, overhanging ${FX.coping.out} m, on ${caps}/40 roofs`);
 ok(kits >= 36 && units / kits >= 2.5 && badPos === 0, `rooftop kit: ${kits}/40 roofs got units (${(units / kits).toFixed(1)} each: overrun, HVAC, vents), ${badPos} vertices outside the parapet`);
}
process.exit(bad ? 1 : 0);
