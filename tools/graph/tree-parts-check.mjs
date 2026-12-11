/*
 * tree-parts-check - the tree variants of the live path (sinks/groupGeo.js groupVariant: species group + snow cover + cones) against the legacy treeGeo (gen/trees.js) a layer of main.js used before the groups:
 * same parts (bark, cards, cones, snow), card vertex colour and the share of snow-dusted conifer cards, woodLOD / cardLOD hints, snow triangles. A layer is a preset + the snow it carries.
 *   node tools/graph/tree-parts-check.mjs        Exit 1 on any difference. Needs `npm i --no-save three@0.187.0 simplex-noise@4.0.3 @dgreenheck/ez-tree@1.1.0` (the legacy generator); a document stub covers the canvases.
 */
const ctx = () => new Proxy(function () {}, { get: (t, k) => (k === 'createLinearGradient' || k === 'createRadialGradient' ? () => ({ addColorStop() {} }) : k === 'getImageData' ? (x, y, w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }) : k === 'measureText' ? () => ({ width: 0 }) : () => {}), set: () => true });
const el = () => { const L = {}; return { getContext: ctx, style: {}, width: 0, height: 0, addEventListener: (k, f) => (L[k] = f), removeEventListener() {}, set src(v) { setTimeout(() => L.error?.(new Error('no images')), 0); } }; };
globalThis.document = { createElement: el, createElementNS: el };
globalThis.location = { protocol: 'http:' };
globalThis.window = globalThis;
import { register } from 'node:module';
register('./legacyHook.mjs', import.meta.url);
const { loadNodes } = await import('./loadNodes.mjs');
await loadNodes();
const { treeGeo, REAL } = await import('../../src/gen/trees.js');
const { groupVariant } = await import('../../src/graph/sinks/groupGeo.js');
let bad = 0;
const fail = m => (bad++, console.log('FAIL ' + m));
const host = { needleTex: () => ({}), frostTex: () => ({}), twigTex: () => ({ map: {} }) };
const tri = g => (g?.index ? g.index.count / 3 : 0);
const cnt = g => g?.attributes.position.count ?? 0;
/* share of the conifer cards on the dusted half of the atlas (uv x >= .5 on the first vertex of a card) */
const dusted = (g, Q) => {
 const U = g.attributes.uv;
 let d = 0;
 const n = U.count / Q;
 for (let q = 0; q < n; q++) d += U.getX(q * Q) >= 0.5 ? 1 : 0;
 return d / n;
};
const lum = g => {
 const C = g.attributes.color;
 let s = 0;
 for (let i = 0; i < C.count; i++) s += (C.getX(i) + C.getY(i) + C.getZ(i)) / 3;
 return s / C.count;
};
const mean = a => a.reduce((x, y) => x + y, 0) / a.length;
const SEEDS = [1, 2, 3, 4, 5, 6];
const rows = [];
for (const [preset, snow] of [['Pine Small', 0.05], ['Pine Medium', 0.05], ['Pine Medium', 0.5], ['Pine Large', 0.9], ['Oak Medium', 0.5], ['Birch Medium', 0.9]]) {
 const con = /^Pine/.test(preset);
 const p = { preset, snow, twigs: 1.3, branches: 1, leaves: true, scale: 1 };
 const L = SEEDS.map(s => treeGeo(preset, s * 17 + 3, 1.3, snow, null, REAL[preset], 0, undefined, 1));
 const N = SEEDS.map(s => groupVariant(p, s * 17 + 3, REAL[preset], null, host));
 if (N.some(v => !v)) {
  fail(`${preset} ${snow}: no group variant`);
  continue;
 }
 const has = (V, k) => V.filter(v => v[k] && cnt(v[k])).length;
 for (const k of ['b', 'l', 'co', 's'])
  if (has(L, k) > 0 !== has(N, k) > 0 && !(k === 'l' && !con)) fail(`${preset} snow ${snow}: part ${k} legacy ${has(L, k)}/${L.length} vs live ${has(N, k)}/${N.length}`);
 const row = { preset, snow, snowTris: [mean(L.map(v => tri(v.s))), mean(N.map(v => tri(v.s)))], cones: [mean(L.map(v => tri(v.co))), mean(N.map(v => tri(v.co)))], cards: [mean(L.map(v => cnt(v.l))), mean(N.map(v => cnt(v.l)))] };
 if (con) {
  row.dust = [mean(L.map(v => dusted(v.l, 6))), mean(N.map(v => dusted(v.l, 6)))];
  row.lum = [mean(L.map(v => lum(v.l))), mean(N.map(v => lum(v.l)))];
  if (!N.every(v => v.l.userData.cardV === 6)) fail(`${preset}: cardV missing`);
  if (Math.abs(row.dust[1] - row.dust[0]) > 0.04) fail(`${preset} snow ${snow}: dusted cards ${row.dust.map(x => (100 * x).toFixed(1))} % (> 4 points apart)`);
  if (Math.abs(row.lum[1] / row.lum[0] - 1) > 0.3) fail(`${preset} snow ${snow}: card brightness ${row.lum.map(x => x.toFixed(2))}`);
 }
 if (!N.every(v => v.b.userData.wl?.length === cnt(v.b))) fail(`${preset}: bark wl missing`);
 if (snow > 0.05 && row.snowTris[0] > 0) {
  const r = row.snowTris[1] / row.snowTris[0];
  if (r < 0.4 || r > 2.5) fail(`${preset} snow ${snow}: snow triangles ${row.snowTris.map(x => Math.round(x))} (live / legacy = ${r.toFixed(2)}, want .4 - 2.5)`);
 }
 if (snow <= 0.05 && N.some(v => v.s)) fail(`${preset} snow ${snow}: snow cover below the legacy threshold`);
 if (con && row.cones[0] > 0) {
  const r = row.cones[1] / row.cones[0];
  if (r < 0.3 || r > 3) fail(`${preset}: cone triangles ${row.cones.map(x => Math.round(x))}`);
 }
 rows.push(row);
}
for (const r of rows) console.log(`${r.preset.padEnd(13)} snow ${r.snow}: snow tris ${r.snowTris.map(Math.round)}  cone tris ${r.cones.map(Math.round)}  cards ${r.cards.map(Math.round)}` + (r.dust ? `  dusted ${r.dust.map(x => (100 * x).toFixed(1))} %  card lum ${r.lum.map(x => x.toFixed(2))}` : ''));
console.log(bad ? `tree-parts-check: ${bad} failed` : 'tree-parts-check: ok');
process.exit(bad ? 1 : 0);
