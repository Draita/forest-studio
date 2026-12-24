/* node tools/graph/macro-edge-look.mjs [outDir] [tag]: a stand edge of 120 x 40 m of the macro forest (seed 1 world of macro-farforest-look) seen from the side as a silhouette raster. The trees are the chunk's own
   (trees.js chunkTrees); each is drawn from the real bounds of its shape: the spruce layer's variants (seeds 8 + 17 v) grown by the species group (the form gp and height of gen/treeForms.json for variants 3 and 4),
   trunk and crown per band of height, scaled by k, the slenderness SLEND and its depth shade. Prints the numbers of the edge: trees by form, crown base per class, share of trees with the crown within 3 m of the ground.
   The same file runs in a copy of an older tree (before / after): the forms are only used where trees.js exports variantOf. Picture: edge_<tag>.png (default folder: the system temp folder). */
import fs from 'fs';
import os from 'os';
import path from 'path';
import zlib from 'zlib';
import { register } from 'node:module';
import { pathToFileURL } from 'node:url';
const ctx = () => new Proxy(function () {}, { get: (t, k) => (k === 'createLinearGradient' || k === 'createRadialGradient' ? () => ({ addColorStop() {} }) : k === 'getImageData' ? (x, y, w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }) : ctx()), set: () => true, apply: () => ctx() });
const el = () => { const L = {}; return { getContext: ctx, style: {}, width: 0, height: 0, addEventListener: (k, f) => (L[k] = f), removeEventListener() {}, set src(v) { setTimeout(() => L.error?.(new Error('no images'))) } }; };
globalThis.document = { createElement: el, createElementNS: el };
globalThis.location = { protocol: 'http:' };
globalThis.window = globalThis;
register('./legacyHook.mjs', import.meta.url);
const { loadNodes, rootDir } = await import('./loadNodes.mjs');
await loadNodes();
const imp = p => import(pathToFileURL(path.join(rootDir, p)).href);
const { macroGrid } = await imp('src/macro/height.js');
const { sampler, pickWindow } = await imp('src/macro/sample.js');
const TR = await imp('src/macro/trees.js');
const { CHUNK } = await imp('src/macro/forestCore.js');
const { groupVariant } = await imp('src/graph/sinks/groupGeo.js');
const out = process.argv[2] || path.join(os.tmpdir(), 'macro-edge'), tag = process.argv[3] || 'now';
fs.mkdirSync(out, { recursive: true });
const formsFile = path.join(rootDir, 'src/gen/treeForms.json'), FORMS = fs.existsSync(formsFile) ? JSON.parse(fs.readFileSync(formsFile, 'utf8')) : null;
const { chunkTrees, ROW } = TR, variantOf = TR.variantOf ?? (s => s % 3), SLEND = TR.SLEND ?? (() => 1);
const seed = 1, TL = 1000, g = macroGrid({ seed, size: 10000, mtnH: 1500, mtnScale: 1, erosion: 0.6 }), pw = pickWindow(g), L0 = sampler(g, pw).alt(0, 0), S = sampler(g, { wx: pw.wx, wz: pw.wz, L0 });
const world = { seed, cover: 0.6, treeline: TL, snowline: 1150, windDir: 0, wx: pw.wx, wz: pw.wz, fill: false };
// ---- the real shapes: spruce layer seed 1 + ((seed x 7) % 9000), variant v seed + v x 17
const host = { needleTex: () => ({}), frostTex: () => ({}), twigTex: () => ({ map: {} }) };
const LS = 1 + ((seed * 7) % 9000), NB = 40, SH = [];
const standV = v => (FORMS?.stand ? { gp: { ...FORMS.stand.gp, silhouette: { ...FORMS.stand.gp.silhouette, ...FORMS.stand.byVariant?.[v]?.silhouette } }, height: 0 } : null), forms = [standV(0), standV(1), standV(2), FORMS?.open, FORMS?.young]; // stand variants 0-2: one crown base each by light (treeForms.json byVariant)
/* before the forms the far trees took the six lightest of the layer's 12 variants (forest.js grown()): the macro shape s drew variant light[(s x 5) % 6] */
const NVAR = FORMS ? 5 : 12, tris = [];
for (let v = 0; v < NVAR; v++) {
 const f = forms[v], gp = f?.gp ?? {}, p = { preset: 'Pine Large', snow: 0, twigs: 1, branches: 1, leaves: true, scale: 1, gp };
 const vt = groupVariant(p, LS + v * 17, f?.height || 0, null, host);
 let H = 0, base = 1e9;
 const ext = (gs, a) => { for (const q of gs) if (q) { const P = q.attributes.position.array; for (let i = 0; i < P.length; i += 3) { H = Math.max(H, P[i + 1]); a?.(P[i], P[i + 1], P[i + 2]); } } };
 ext([vt.b, vt.l, vt.t]);
 const rb = new Float32Array(NB), rl = new Float32Array(NB);
 for (const q of [vt.l, vt.t]) if (q) { const P = q.attributes.position.array; for (let i = 0; i < P.length; i += 3) { base = Math.min(base, P[i + 1]); const b = Math.min(NB - 1, Math.floor((P[i + 1] / H) * NB)); rl[b] = Math.max(rl[b], Math.hypot(P[i], P[i + 2])); } }
 { const P = vt.b.attributes.position.array; for (let i = 0; i < P.length; i += 3) { const b = Math.min(NB - 1, Math.floor((P[i + 1] / H) * NB)); rb[b] = Math.max(rb[b], Math.hypot(P[i], P[i + 2])); } }
 for (let b = 1; b < NB - 1; b++) if (b * H / NB >= base && rl[b] < Math.min(rl[b - 1], rl[b + 1]) * 0.9) rl[b] = Math.min(rl[b - 1], rl[b + 1]) * 0.9; // gaps of the card spray between two bands
 for (let b = NB - 2; b >= 0; b--) if (b * H / NB >= base && rl[b + 1] === 0 && rl[b] > 0) rl[b + 1] = rl[b] * 0.4;
 tris.push(vt.b.index.count / 3 + (vt.l.index?.count ?? 0) / 3 + (vt.t?.index?.count ?? 0) / 3);
 SH.push({ H, base, rb, rl });
}
// ---- trees of the area, the 120 x 40 m window with the strongest edge
const x0 = -1700, z0 = -300, trees = [];
for (let ix = Math.floor(x0 / CHUNK); ix <= Math.floor((x0 + 2000) / CHUNK); ix++) for (let iz = Math.floor(z0 / CHUNK); iz <= Math.floor((z0 + 2000) / CHUNK); iz++) {
 const r = chunkTrees(world, S, ix * CHUNK, iz * CHUNK, CHUNK);
 for (let i = 0; i < r.length / ROW; i++) { const o = i * ROW; if (r[o + 6] === 0 && !(r[o + 7] & 2)) trees.push({ x: r[o], y: r[o + 1], z: r[o + 2], yaw: r[o + 3], k: r[o + 4], shape: r[o + 5] }); }
}
const cell = new Map();
for (const t of trees) { const key = Math.floor(t.x / 40) + ',' + Math.floor(t.z / 40); (cell.get(key) ?? cell.set(key, []).get(key)).push(t); }
const cnt = (i, j) => cell.get(i + ',' + j)?.length ?? 0;
let best = null;
for (const key of cell.keys()) {
 const [i, j] = key.split(',').map(Number);
 for (const dir of [1, -1]) {
  const a = cnt(i, j), b = cnt(i + dir, j), c = cnt(i + 2 * dir, j);
  // dense (>= 45 trees a 40 x 40 m cell: 280 / ha) falling to a thin end: the strip is the 3 cells along x
  const sc = a >= 40 && b >= a * 0.25 && b <= a * 0.7 && c >= 3 && c <= b * 0.45 ? a + 2 * c : -1; // a stand thinning over three cells: dense, half, a few lone trees
  if (sc > 0 && (!best || sc > best.sc)) best = { sc, i, j, dir };
 }
}
if (!best) throw new Error('no stand edge found');
const xs = best.dir > 0 ? best.i * 40 : (best.i - 2) * 40, zs = best.j * 40, W = 120, D = 40;
const T = trees.filter(t => t.x >= xs && t.x < xs + W && t.z >= zs && t.z < zs + D);
if (best.dir < 0) T.forEach(t => (t.fx = xs + W - (t.x - xs))); else T.forEach(t => (t.fx = t.x));
// ---- numbers
const light = FORMS ? null : tris.map((n, v) => [n, v]).sort((a, b) => a[0] - b[0]).slice(0, 6).map(a => a[1]);
if (light) console.log('  before: the far trees draw variants', light.join(', '));
const form = t => (t.shape === 17 ? 'open' : t.shape === 18 ? 'young' : FORMS?.stand?.byVariant ? 'stand' + t.shape : 'stand');
const info = T.map(t => { const v = light ? light[(t.shape * 5) % 6] : variantOf(t.shape), s = SH[v], Hm = t.k * s.H; return { t, v, Hm, base: s.base * t.k, form: form(t) }; });
const byForm = {}; for (const o of info) byForm[o.form] = (byForm[o.form] ?? 0) + 1;
const low = info.filter(o => o.base < 3).length / info.length, mean = a => a.reduce((x, y) => x + y, 0) / Math.max(1, a.length);
const hs = info.map(o => o.Hm).sort((a, b) => a - b);
console.log(`${tag}: edge at x ${xs}..${xs + W}, z ${zs}..${zs + D} (${best.dir > 0 ? 'thinning to +x' : 'thinning to -x'}), ${T.length} trees, forms ${JSON.stringify(byForm)}`);
console.log(`  crown base: mean ${mean(info.map(o => o.base)).toFixed(1)} m, ${(100 * low).toFixed(0)} % of the trees carry green within 3 m of the ground; heights 10 / 50 / 90 %: ${[0.1, 0.5, 0.9].map(f => hs[Math.floor(f * (hs.length - 1))].toFixed(1)).join(' / ')} m`);
{ // by distance to the edge: the thin end is x = 80..120 of the strip
 const cls = [[0, 40, 'inside'], [40, 80, 'edge zone'], [80, 120, 'thin end']];
 for (const [a, b, n] of cls) { const q = info.filter(o => o.t.fx - xs >= a && o.t.fx - xs < b); console.log(`  ${n}: ${q.length} trees, crown base ${mean(q.map(o => o.base)).toFixed(1)} m, height ${mean(q.map(o => o.Hm)).toFixed(1)} m (${q.length ? Math.min(...q.map(o => o.Hm)).toFixed(0) : 0}-${q.length ? Math.max(...q.map(o => o.Hm)).toFixed(0) : 0}), green within 3 m of the ground ${(100 * q.filter(o => o.base < 3).length / Math.max(1, q.length)).toFixed(0)} %`); }
}
// ---- picture: 10 px a metre, orthographic from -z (depth shades), ground at the tree foot
const PX = 10, IW = W * PX, IH = 420, G0 = IH - 30, img = new Uint8Array(IW * IH * 3);
for (let y = 0; y < IH; y++) for (let x = 0; x < IW; x++) { const f = y / IH; img.set([Math.round(178 + 40 * f), Math.round(196 + 30 * f), Math.round(222 + 20 * f)], (y * IW + x) * 3); }
const gy = x => { const m = T.length ? mean(T.map(t => t.y)) : 0; return G0 + 0 * m; };
const fillRect = (xa, xb, ya, yb, c) => { for (let y = Math.max(0, Math.floor(ya)); y <= Math.min(IH - 1, Math.floor(yb)); y++) for (let x = Math.max(0, Math.floor(xa)); x <= Math.min(IW - 1, Math.floor(xb)); x++) img.set(c, (y * IW + x) * 3); };
const ys0 = mean(T.map(t => t.y));
const order = [...info].sort((a, b) => b.t.z - a.t.z); // far (large z, seen from -z) first
for (const o of order) {
 const t = o.t, s = SH[o.v], dp = (t.z - zs) / D, shade = 0.55 + 0.45 * (1 - dp), cx = (t.fx - xs) * PX, gd = G0 - (t.y - ys0) * PX, sl = SLEND(Math.round((t.yaw / (2 * Math.PI)) * 512) & 511);
 const dim = c => c.map(v => Math.round(v * shade + 190 * (1 - shade) * 0.35));
 for (let b = 0; b < NB; b++) {
  const ya = gd - ((b + 1) / NB) * s.H * t.k * PX, yb = gd - (b / NB) * s.H * t.k * PX;
  if (s.rb[b] > 0) fillRect(cx - s.rb[b] * t.k * PX, cx + s.rb[b] * t.k * PX, ya, yb, dim([70, 52, 40]));
  if (s.rl[b] > 0) fillRect(cx - s.rl[b] * t.k * sl * PX, cx + s.rl[b] * t.k * sl * PX, ya, yb, dim([34, 62, 40]));
 }
}
fillRect(0, IW, G0 + 1, IH, [236, 240, 246]);
const png = (f, w, h, d) => { const crcT = []; for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; crcT[n] = c >>> 0; } const crc = b => { let c = 0xffffffff; for (const x of b) c = crcT[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
 const ch = (t, dd) => { const b = Buffer.concat([Buffer.from(t), dd]), l = Buffer.alloc(4), c = Buffer.alloc(4); l.writeUInt32BE(dd.length); c.writeUInt32BE(crc(b)); return Buffer.concat([l, b, c]); };
 const raw = Buffer.alloc((w * 3 + 1) * h); for (let y = 0; y < h; y++) Buffer.from(d.buffer, y * w * 3, w * 3).copy(raw, y * (w * 3 + 1) + 1); const ih = Buffer.alloc(13); ih.writeUInt32BE(w, 0); ih.writeUInt32BE(h, 4); ih[8] = 8; ih[9] = 2;
 fs.writeFileSync(f, Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), ch('IHDR', ih), ch('IDAT', zlib.deflateSync(raw)), ch('IEND', Buffer.alloc(0))])); };
png(path.join(out, `edge_${tag}.png`), IW, IH, img);
console.log('picture', path.join(out, `edge_${tag}.png`));
console.log('  shapes (variant: H m, crown base / H, widest crown radius m, triangles): ' + SH.map((s, v) => `${v}: ${s.H.toFixed(1)}, ${(s.base / s.H).toFixed(2)}, ${Math.max(...s.rl).toFixed(1)}, ${(tris[v] / 1000).toFixed(0)}k tris`).join(' | '));
{ const all = {}; for (const t of trees) { const f = form(t); all[f] = (all[f] ?? 0) + 1; } console.log(`  whole 2 x 2 km area: ${trees.length} spruce, forms ${Object.entries(all).map(([k, v]) => `${k} ${v} (${(100 * v / trees.length).toFixed(1)} %)`).join(', ')}`); }
