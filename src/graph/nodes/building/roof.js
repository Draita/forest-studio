/*
 * building.roof - fourth stage: roof shape over the top floor outline (roofs/*.js), plus dormers and chimneys as modules.
 * roof.y0 = eave level (metres above spec.base); face poly3d y is relative to y0. Types: gabled hipped halfHipped gambrel mansard pyramidal flat sawtooth.
 * Rectangles use analytic roofs, other outlines the straight skeleton. `auto` picks from the style (modern styles get flat / sawtooth).
 * Data (modern auto remap, dormer and chimney kit by era): roofs/roofKit.json.
 * Dormers sit on the long low edges of steep slope faces; chimneys on the ridge (wall -1, pos [x, z], rot, y), both kept out of party walls' way by staying on the roof.
 */
import { defineNode, num, enumOf } from '../../core/define.js';
import { T } from '../../core/types.js';
import { normSpec, topRing, floorYs, mul, styleOf, rr, pickOf, clamp } from './common.js';
import { STYLE_IDS } from './styles/index.js';
import { buildRoof, ROOF_TYPES } from './roofs/index.js';
import KIT from './roofs/roofKit.json' with { type: 'json' };

const OWN = new Set(['dormer', 'chimney']);
const DK = KIT.dormer;
const CK = KIT.chimney;

/* y of a slope face at plan point (x, z), from its plane */
const planeY = (f, x, z) => {
 const p = f.poly3d[0];
 const n = f.normal;
 return Math.abs(n[1]) < 1e-6 ? p[1] : p[1] - (n[0] * (x - p[0]) + n[2] * (z - p[2])) / n[1];
};

export function roofStage(spec, o) {
 const s = normSpec(spec);
 if (!s) return spec;
 const S = styleOf(o.style && o.style !== 'keep' ? o.style : s.style) /* 'keep' = the spec's style; another style = a swapped part (lib/houseGroups.js) */;
 const rng = mul((s.seed ^ 0x700f) | 0);
 const ring = topRing(s);
 const R = S.roof || {};
 let type = o.type === 'auto' ? pickOf(rng, R.types || ['gabled']) : o.type;
 if (o.type === 'auto' && S.era === 'modern') type = KIT.modernAuto[type] || type;
 const pitch = o.pitch > 0 ? o.pitch : rr(rng, R.pitch || 40);
 const overhang = o.overhang >= 0 ? o.overhang : R.overhang ?? 0.4;
 const roof = buildRoof(type, ring, { ridgeDir: o.ridgeDir, pitch, overhang, parapet: R.parapet, thickness: R.parapetT, ...(R.sawtooth || {}) });
 roof.y0 = floorYs(s).pop();
 s.roof = roof;
 const mods = s.modules.filter(m => !OWN.has(m.type));
 const feat = S.feat || {};
 /* dormers: steep slope faces, on the low edge, max 3 per face, from the style probability */
 const dp = o.dormers >= 0 ? o.dormers : feat.dormers || 0;
 if (dp > 0 && roof.type !== 'flat' && roof.type !== 'sawtooth' && roof.pitch >= DK.minPitch) {
  for (const f of roof.faces) {
   if (f.kind !== 'slope' || f.normal[1] < DK.faceNormalY[0] || f.normal[1] > DK.faceNormalY[1] || rng() > dp) continue;
   const p = f.poly3d;
   let lo = 0;
   for (let j = 1; j < p.length; j++) if (p[j][1] < p[lo][1]) lo = j;
   const a = p[lo];
   const b = [p[(lo + 1) % p.length], p[(lo + p.length - 1) % p.length]].sort((q, r) => q[1] - r[1])[0];
   const len = Math.hypot(b[0] - a[0], b[2] - a[2]);
   if (Math.abs(a[1] - b[1]) > 0.05 || len < DK.minLen) continue;
   const nh = Math.hypot(f.normal[0], f.normal[2]);
   const inx = -f.normal[0] / nh;
   const inz = -f.normal[2] / nh;
   const cnt = Math.min(DK.maxPerFace, Math.floor((len - 1.4) / 3.2));
   const rise = Math.max(...p.map(q => q[1])) - a[1];
   /* this face's own pitch (mansard 70 deg / gambrel 68 deg lower slopes differ from the node pitch) */
   const t = nh / f.normal[1];
   const run = Math.max(0.5, rise / Math.max(0.2, t));
   for (let c = 0; c < cnt; c++) {
    const e = (c + 0.5) / cnt;
    const x = a[0] + (b[0] - a[0]) * e + inx * run * 0.38;
    const z = a[2] + (b[2] - a[2]) * e + inz * run * 0.38;
    mods.push({ type: 'dormer', wall: -1, u: 0, pos: [x, z], rot: Math.atan2(f.normal[0], f.normal[2]), y: roof.y0 + planeY(f, x, z), w: DK.w, h: DK.h, d: DK.d, var: DK.varByEra[S.era] || DK.var });
   }
  }
 }
 /* chimneys: on the ridge, a quarter in from the ends */
 const cn = o.chimneys >= 0 ? Math.round(o.chimneys) : Math.round(feat.chimney || 0);
 if (cn > 0 && roof.ridges.length) {
  const [ra, rb] = roof.ridges[0];
  for (let c = 0; c < cn; c++) {
   const e = cn === 1 ? 0.22 + 0.5 * rng() : 0.15 + 0.7 * c / (cn - 1);
   const x = ra[0] + (rb[0] - ra[0]) * e;
   const z = ra[2] + (rb[2] - ra[2]) * e;
   const y = roof.y0 + ra[1] + (rb[1] - ra[1]) * e;
   mods.push({ type: 'chimney', wall: -1, u: 0, pos: [x, z], rot: roof.ridgeDir, y: y - CK.sink, w: CK.w, h: CK.h + CK.hRand * rng(), d: CK.d, var: CK.var });
  }
 }
 s.modules = mods;
 return s;
}

export default defineNode({
 id: 'building.roof',
 title: 'Building Roof',
 domain: 'building',
 version: 1,
 cost: 'slow',
 inputs: {
  spec: T.BuildingSpec,
  style: enumOf(['keep', ...STYLE_IDS], 'keep'),
  type: enumOf(['auto', ...ROOF_TYPES], 'auto'),
  pitch: num(0, { min: 0, max: 75, unit: 'deg' }),
  overhang: num(-1, { min: -1, max: 1.5, unit: 'm' }),
  dormers: num(-1, { min: -1, max: 1 }),
  chimneys: num(-1, { min: -1, max: 3, step: 1 })
 },
 outputs: { spec: T.BuildingSpec },
 run(i) {
  return { spec: roofStage(i.spec, i) };
 },
 examples: [
  {
   params: { type: 'gabled', pitch: 45, overhang: 0.4 },
   inputs: { spec: { id: 'x', seed: 2, style: 'plasterTown', footprint: [[-6, -4], [6, -4], [6, 4], [-6, 4]], base: 0, plinth: 0.4, floors: [{ h: 3.4, inset: 0, jetty: 0 }], roof: null, walls: [], modules: [] } },
   expect(o) {
    const r = o.spec.roof;
    if (r.type !== 'gabled') return 'type ' + r.type;
    if (r.faces.filter(f => f.kind === 'slope').length !== 2) return 'two slopes';
    if (r.faces.filter(f => f.kind === 'gable').length !== 2) return 'two gable walls';
    return Math.abs(r.ridges[0][0][1] - 4 * Math.tan(Math.PI / 4)) < 1e-6 || 'ridge height ' + r.ridges[0][0][1];
   }
  },
  {
   params: { type: 'hipped', pitch: 35 },
   inputs: { spec: { id: 'x', seed: 2, style: 'plasterTown', footprint: [[0, 0], [10, 0], [10, 6], [4, 6], [4, 10], [0, 10]], base: 0, plinth: 0.4, floors: [{ h: 3, inset: 0, jetty: 0 }], roof: null, walls: [], modules: [] } },
   expect: o => o.spec.roof.faces.length >= 4 || 'skeleton roof over the L'
  }
 ]
});
