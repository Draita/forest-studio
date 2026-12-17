/* tree-silhouette: side views of legacy treeGeo (left) and the group tree (right) per preset, 4 seeds each, written as one PNG per preset to the folder given (default tools/graph/out-silhouette). Bark dark, cards green, same metre scale in a pair.
   node tools/graph/tree-silhouette.mjs [outDir] [preset,preset,...]
   node tools/graph/tree-silhouette.mjs --stats [preset,preset,...]   numbers instead of PNGs: mean over 8 seeds of crown base / height, crown half-width in 10 height bands (/ height), height, trunk radius at 0.3 m, legacy vs group, score = mean abs band difference */
import fs from 'node:fs';
import zlib from 'node:zlib';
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
const STATS = process.argv.includes('--stats');
const ARGS = process.argv.slice(2).filter(a => !a.startsWith('--'));
const out = STATS ? '' : ARGS[0] ?? 'tools/graph/out-silhouette';
const PRE = ARGS[STATS ? 0 : 1]?.split(',') ?? ['Pine Small', 'Pine Medium', 'Pine Large', 'Oak Small', 'Oak Medium', 'Oak Large', 'Ash Medium', 'Aspen Medium', 'Birch Medium', 'Beech Medium', 'Alder Medium', 'Hornbeam Medium'];
const SEEDS = [1, 2, 3, 4], CW = 150, CH = 220;
if (!STATS) fs.mkdirSync(out, { recursive: true });
const png = (w, h, rgb) => {
 const crc = b => { let c = ~0; for (const x of b) { c ^= x; for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1; } return ~c >>> 0; };
 const chunk = (t, d) => { const l = Buffer.alloc(4); l.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(t), d]), c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([l, td, c]); };
 const raw = Buffer.alloc((w * 3 + 1) * h); for (let y = 0; y < h; y++) rgb.copy(raw, y * (w * 3 + 1) + 1, y * w * 3, (y + 1) * w * 3);
 const hd = Buffer.alloc(13); hd.writeUInt32BE(w, 0); hd.writeUInt32BE(h, 4); hd[8] = 8; hd[9] = 2;
 return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', hd), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
};
/* one tree's numbers: bark b, cards l + t */
const measure = v => {
 const m = { H: 0, base: 1e9, band: Array(10).fill(0), trunk: 0 };
 const each = (g, f) => { if (!g) return; const P = g.attributes.position.array; for (let i = 0; i < P.length; i += 3) f(P[i], P[i + 1], P[i + 2]); };
 for (const g of [v.b, v.l, v.t]) each(g, (x, y) => { m.H = Math.max(m.H, y); });
 for (const g of [v.l, v.t]) each(g, (x, y) => { m.base = Math.min(m.base, y); });
 for (const g of [v.b, v.l, v.t]) each(g, (x, y, z) => { const k = Math.min(9, Math.max(0, Math.floor((y / m.H) * 10))); m.band[k] = Math.max(m.band[k], Math.abs(x), Math.abs(z)); });
 /* trunk radius at 0.3 m: rings of bark verts (same y) below 1.5 m, half extent, interpolated */
 const rg = new Map();
 each(v.b, (x, y, z) => { if (y < 1.5) { const k = Math.round(y * 50), r = rg.get(k) || { y: 0, n: 0, x0: 1e9, x1: -1e9, z0: 1e9, z1: -1e9 }; r.y += y; r.n++; r.x0 = Math.min(r.x0, x); r.x1 = Math.max(r.x1, x); r.z0 = Math.min(r.z0, z); r.z1 = Math.max(r.z1, z); rg.set(k, r); } });
 const rs = [...rg.values()].filter(r => r.n >= 20).map(r => ({ y: r.y / r.n, r: Math.max(r.x1 - r.x0, r.z1 - r.z0) / 2 })).sort((p, q) => p.y - q.y);
 const lo = rs.filter(r => r.y <= 0.3).pop() || rs[0], hi = rs.find(r => r.y > 0.3) || rs[rs.length - 1];
 m.trunk = lo && hi ? (hi.y === lo.y ? lo.r : lo.r + ((hi.r - lo.r) * (0.3 - lo.y)) / (hi.y - lo.y)) : 0;
 return { H: m.H, base: m.base / m.H, band: m.band.map(b => b / m.H), trunk: m.trunk };
};
const SEEDS8 = [1, 2, 3, 4, 5, 6, 7, 8];
const mean = (rs, f) => rs.reduce((a, r) => a + f(r), 0) / rs.length;
const f2 = (x, d = 2) => x.toFixed(d);
if (STATS) console.log('preset'.padEnd(15), 'src', 'H m  base  trunk | half-width/H in 10 bands (bottom..top) | score');
for (const preset of STATS ? PRE : []) {
 const p = { preset, snow: 0, twigs: 1, branches: 1, leaves: true, scale: 1 };
 const res = [s => treeGeo(preset, s, 1, 0, null, 0, 0, undefined, 1), s => groupVariant(p, s, 0, null, host)].map(f => SEEDS8.map(s => measure(f(s))));
 const agg = rs => ({ H: mean(rs, r => r.H), base: mean(rs, r => r.base), trunk: mean(rs, r => r.trunk), band: Array.from({ length: 10 }, (_, k) => mean(rs, r => r.band[k])) });
 const [a, b] = res.map(agg);
 const score = mean(a.band.map((x, k) => ({ d: Math.abs(x - b.band[k]) })), r => r.d);
 for (const [n, m] of [['L', a], ['G', b]]) console.log(preset.padEnd(15), n.padEnd(3), f2(m.H, 1).padStart(5), f2(m.base).padStart(5), f2(m.trunk, 3).padStart(6), '|', m.band.map(x => f2(x).slice(1).padStart(3)).join(' '), '|', n === 'G' ? f2(score, 3) : '');
}
for (const preset of STATS ? [] : PRE) {
 const p = { preset, snow: 0, twigs: 1, branches: 1, leaves: true, scale: 1 };
 const rows = [['L', s => treeGeo(preset, s, 1, 0, null, 0, 0, undefined, 1)], ['G', s => groupVariant(p, s, 0, null, host)]].map(([, f]) => SEEDS.map(f));
 let H = 0, R = 0;
 for (const r of rows) for (const v of r) for (const g of [v.b, v.l, v.t]) if (g) { g.computeBoundingBox(); H = Math.max(H, g.boundingBox.max.y); R = Math.max(R, -g.boundingBox.min.x, g.boundingBox.max.x); }
 const sc = Math.min((CH - 10) / H, (CW - 6) / (2 * R)), W = CW * SEEDS.length + 12, IH = CH * 2 + 6, img = Buffer.alloc(W * IH * 3, 235);
 rows.forEach((r, ri) => r.forEach((v, si) => {
  const ox = si * CW + CW / 2 + (si >= 0 ? 0 : 0), oy = ri * (CH + 6) + CH - 4;
  for (const [g, col] of [[v.l, [60, 120, 55]], [v.t, [60, 120, 55]], [v.b, [70, 45, 30]]]) {
   if (!g) continue; const P = g.attributes.position.array, I = g.index?.array, n = I ? I.length : P.length / 3;
   for (let t = 0; t < n; t += 3) {
    const q = [0, 1, 2].map(e => { const i = (I ? I[t + e] : t + e) * 3; return [ox + P[i] * sc, oy - P[i + 1] * sc]; });
    const x0 = Math.max(si * CW, Math.floor(Math.min(...q.map(a => a[0])))), x1 = Math.min(si * CW + CW - 1, Math.ceil(Math.max(...q.map(a => a[0]))));
    const y0 = Math.max(ri * (CH + 6), Math.floor(Math.min(...q.map(a => a[1])))), y1 = Math.min(ri * (CH + 6) + CH - 1, Math.ceil(Math.max(...q.map(a => a[1]))));
    const [[ax, ay], [bx, by], [cx, cy]] = q, d = (bx - ax) * (cy - ay) - (cx - ax) * (by - ay);
    if (Math.abs(d) < 1e-9) { const x = Math.round(ax), y = Math.round(ay); if (x >= x0 && x <= x1 && y >= y0 && y <= y1) img.set(col, (y * W + x) * 3); continue; }
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) { const px = x + .5, py = y + .5, u = ((bx - px) * (cy - py) - (cx - px) * (by - py)) / d, w2 = ((cx - px) * (ay - py) - (ax - px) * (cy - py)) / d; if (u >= -.02 && w2 >= -.02 && u + w2 <= 1.02) img.set(col, (y * W + x) * 3); }
   }
  }
 }));
 const f = `${out}/${preset.replace(/ /g, '_')}.png`; fs.writeFileSync(f, png(W, IH, img));
 console.log(`${preset}: H ${H.toFixed(1)} m, top row legacy, bottom row group -> ${f}`);
}
