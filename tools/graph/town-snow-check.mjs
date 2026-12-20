/*
 * town-snow-check - headless: the old town's street / plaza snow (lib/townSnow.js vertex colours, the data behind sinks/city.js ribbons) must read as lived-in.
 * Counts vertices by colour class on the scene preset's town (seed 3, radius 160): trodden grey, wheel-rut / slush, bare wet stone, and still clean fresh snow. node tools/graph/town-snow-check.mjs
 */
import { pathToFileURL } from 'node:url';
import { join } from 'node:path';
import { loadNodes, rootDir } from './loadNodes.mjs';

const imp = p => import(pathToFileURL(join(rootDir, p)).href);
await loadNodes();
const { runTown } = await imp('src/graph/sinks/townRun.js');
const { TiledField } = await imp('src/graph/core/tiles.js');
const { setExternal } = await imp('src/graph/lib/externals.js');
const { ribbonData, plazaData } = await imp('src/lib/townSnow.js');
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
const t = runTown({ seed: 3, era: 'old', radius: 160, cells: 110, wall: true, gates: 4, lanes: 0.4, streetW: 6, coreR: 64 }, { H: height, wet: () => false, at: [0, 0] });
const S = t.streets;
const list = S.edges.map(e => [S.verts[e.a], S.verts[e.b], e.w]);
const parts = [ribbonData(list, height, 0.07)];
if (S.market?.plaza?.length > 2) parts.push(plazaData(S.market.plaza, height, 0.075));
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
if (bad) {
 console.error(bad + ' failed');
 process.exit(1);
}
