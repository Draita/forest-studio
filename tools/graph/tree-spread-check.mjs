/* tree-spread-check: crown radius (bark bbox), height and part vertex counts, legacy treeGeo vs group variant, on the Forest Path settings (scale 1.6, snow .6, twigs 1.3). Prints a table (L = legacy, G = group); exits 1 when a crown radius is > 15 % off. */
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
const host = { needleTex: () => ({}), frostTex: () => ({}), twigTex: () => ({ map: {} }) };
const cnt = g => g?.attributes.position.count ?? 0;
const bb = g => (g.computeBoundingBox(), g.boundingBox);
const rad = g => (g ? Math.max(-bb(g).min.x, bb(g).max.x, -bb(g).min.z, bb(g).max.z) : 0);
const lum = g => { const c = g?.attributes.color; if (!c || !c.count) return 0; let t = 0; for (let i = 0; i < c.count; i++) t += 0.3 * c.getX(i) + 0.59 * c.getY(i) + 0.11 * c.getZ(i); return t / c.count; };
const lmin = g => { const c = g?.attributes.color; if (!c || !c.count) return 0; let m = 9; for (let i = 0; i < c.count; i++) m = Math.min(m, 0.3 * c.getX(i) + 0.59 * c.getY(i) + 0.11 * c.getZ(i)); return m; };
/* snow pieces: connected components (welded on 1 mm positions); count excl. the trunk foot pieces below 0.3 m height is not done, both sides carry one foot; mean piece size = bbox diagonal */
const pieces = g => {
 if (!g || !g.attributes.position.count) return { n: 0, d: 0 };
 const P = g.attributes.position, idx = g.index, n = P.count, id = new Map(), par = [];
 const w = i => { const k = Math.round(P.getX(i) * 1000) + ',' + Math.round(P.getY(i) * 1000) + ',' + Math.round(P.getZ(i) * 1000); let v = id.get(k); if (v === undefined) (v = par.length), par.push(v), id.set(k, v); return v; };
 const W = Array.from({ length: n }, (_, i) => w(i)), fd = a => { while (par[a] !== a) a = par[a] = par[par[a]]; return a; };
 const m = idx ? idx.count : n;
 for (let i = 0; i < m; i += 3) { const a = idx ? idx.getX(i) : i, b = idx ? idx.getX(i + 1) : i + 1, c = idx ? idx.getX(i + 2) : i + 2; par[fd(W[a])] = fd(W[b]); par[fd(W[b])] = fd(W[c]); }
 const B = new Map();
 for (let i = 0; i < n; i++) { const r = fd(W[i]); let o = B.get(r); if (!o) B.set(r, (o = [1e9, 1e9, 1e9, -1e9, -1e9, -1e9])); const q = [P.getX(i), P.getY(i), P.getZ(i)]; for (let j = 0; j < 3; j++) (o[j] = Math.min(o[j], q[j])), (o[j + 3] = Math.max(o[j + 3], q[j])); }
 let t = 0; for (const o of B.values()) t += Math.hypot(o[3] - o[0], o[4] - o[1], o[5] - o[2]);
 return { n: B.size, d: t / B.size };
};
const f = (x, d = 2) => x.toFixed(d);
const k = x => (x / 1000).toFixed(1) + 'k';
let bad = 0;
const SC = +process.env.SC || 1.6;
const TW = +process.env.TW || 1.3;
const SEEDS = [...Array(12)].map((_, i) => 51 + i);
const st = a => `${f(a.reduce((x, y) => x + y, 0) / a.length, 2)} [${f(Math.min(...a), 2)}-${f(Math.max(...a), 2)}]`;
const K = a => st(a.map(x => x / 1000));
console.log('mean [min-max] over seeds 51-62, L = legacy treeGeo, G = group; sizes in k vertices');
for (const preset of ['Pine Small', 'Pine Medium', 'Pine Large', 'Ash Medium', 'Oak Medium', 'Birch Medium']) {
 const hh = Math.abs(SC - 1) > 0.15 ? Math.round(REAL[preset] * SC * 2) / 2 : 0;
 const p = { preset, snow: 0.6, twigs: TW, branches: 1, leaves: true, scale: SC };
 const L = SEEDS.map(s => treeGeo(preset, s, TW, 0.6, null, hh, 0, undefined, 1));
 const G = SEEDS.map(s => groupVariant(p, s, hh, null, host));
 const mean = a => a.reduce((x, y) => x + y, 0) / a.length;
 const r = mean(G.map(v => rad(v.b))) / mean(L.map(v => rad(v.b)));
 if (Math.abs(r - 1) > 0.15) bad++;
 console.log(`${preset} (h ${hh}) crown ratio G/L ${f(r)}`);
 for (const [n, g] of [['crown r', v => rad(v.b)], ['height', v => bb(v.b).max.y], ['bark k', v => cnt(v.b) / 1000], ['cards k', v => cnt(v.l) / 1000], ['snow k', v => cnt(v.s) / 1000], ['snow n', v => pieces(v.s).n], ['snow len', v => pieces(v.s).d], ['card lum', v => lum(v.l)], ['card min', v => lmin(v.l)]]) console.log(`   ${n.padEnd(8)} L ${st(L.map(g))}   G ${st(G.map(g))}`);
}
console.log('extra cases (scale from the Hill Line / Fog Grove / Still Water presets), 10 seeds from the layer seed');
for (const [preset, sc, seed0, snow, tw] of [['Oak Medium', 0.35, 5, 0.5, 1], ['Pine Large', 0.3, 41, 0.5, 1], ['Pine Medium', 0.35, 42, 0.5, 1], ['Pine Small', 0.45, 43, 0.5, 1], ['Aspen Medium', 0.5, 5, 0.5, 1]]) {
 const hw = REAL[preset] * sc;
 const hq = hw < 3 ? 10 : 2;
 const hh = Math.max(0.2, Math.round(hw * hq) / hq);
 const p = { preset, snow, twigs: tw, branches: 1, leaves: true, scale: sc };
 const ss = [...Array(10)].map((_, i) => seed0 + i * 17);
 const L = ss.map(s => treeGeo(preset, s, tw, snow, null, hh, 0, undefined, 1));
 const G = ss.map(s => groupVariant(p, s, hh, null, host));
 console.log(`${preset} scale ${sc} (h ${hh})`);
 for (const [n, g] of [['crown r', v => rad(v.b)], ['height', v => bb(v.b).max.y], ['bark k', v => cnt(v.b) / 1000], ['cards k', v => cnt(v.l) / 1000], ['snow k', v => cnt(v.s) / 1000], ['snow n', v => pieces(v.s).n], ['snow len', v => pieces(v.s).d], ['card lum', v => lum(v.l)], ['card min', v => lmin(v.l)]]) console.log(`   ${n.padEnd(8)} L ${st(L.map(g))}   G ${st(G.map(g))}`);
}
console.log(bad ? `tree-spread-check: ${bad} mean crown radii off by > 15 %` : 'tree-spread-check: ok');
process.exit(bad ? 1 : 0);
