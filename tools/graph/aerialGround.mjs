/* The macro ground shader on the CPU (tslcpu.mjs): the world of the Mountain Valley preset with the textures chunks.js, riverPaint.js and farShadow.js bake from it, and `shade(points)`, the ground colour and normal
   their own source gives. Used by macro-aerial-look.mjs (pictures) and macro-aerial-check.mjs (numbers).
   Left out: the rock and snow photos (their mean), the forest floor near the camera (floor.js), the baked sky view (1), snow glow, coat and sheen. */
import fs from 'fs';
import os from 'os';
import v8 from 'v8';
import { execFileSync } from 'child_process';
import path from 'path';
import { pathToFileURL } from 'url';
import * as THREE from 'three';
import { tsl, input, compile, texDirty } from './tslcpu.mjs';
import { BUMP, BUMP_LIM } from '../../src/macro/tracerNormal.js';
import { drawCards, drawPine } from './standCards.mjs';
const SUN0 = { azim: 300, elev: 50, intensity: 3 };
/* photo: the rock photos themselves (linear, top row last as three.js uploads them), read with Python's Pillow, and the bump map their heights make: three.js BumpMapNode (MIT, Copyright (c) 2010-2026 three.js authors): the height's step to the
   next pixel, on tangents of length 1 */
const photoOf = (f, srgb) => {
 const o = execFileSync('python3', ['-c', "import sys;from PIL import Image;im=Image.open(sys.argv[1]).convert('RGB').transpose(Image.FLIP_TOP_BOTTOM);sys.stdout.buffer.write(im.width.to_bytes(4,'little')+im.tobytes())", f], { maxBuffer: 1 << 28 }), w = o.readUInt32LE(0), h = (o.length - 4) / 3 / w;
 const lin = Float32Array.from({ length: 256 }, (_, i) => { const v = i / 255; return srgb ? (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4) : v; }), data = new Float32Array(w * h * 4);
 for (let i = 0; i < w * h; i++) { for (let c = 0; c < 3; c++) data[i * 4 + c] = lin[o[4 + i * 3 + c]]; data[i * 4 + 3] = 1; }
 return { width: w, height: h, data };
};
const bump = (n, p) => (h, k = 1) => { const { dFdx, dFdy } = tsl, sx = dFdx(p).normalize(), sy = dFdy(p).normalize(), r1 = sy.cross(n), r2 = n.cross(sx), det = sx.dot(r1); return det.abs().mul(n).sub(det.sign().mul(r1.mul(dFdx(h).mul(k)).add(r2.mul(dFdy(h).mul(k))))).normalize(); };
/* patch = [[text, other text]] to try in chunks.js. scene = a scene file (tools/headless/scene.mjs): its sun and world settings; terms = names of nodes inside groundNodes to put out as well (w.run gives them under their name) */
export async function world(root, { con, scene, terms = [], photo = false, patch = [], view = { tanV: 0.486, h: 799 }, vc = false } = {}) { /* vc: the mesh's vertex colour is an input (run({ vc })), else white */
 const SUN = { ...SUN0, ...(scene?.s?.sun ?? {}) };
 const U = f => import(pathToFileURL(path.join(root, 'src/macro', f)).href), J = f => JSON.parse(fs.readFileSync(path.join(root, 'src/macro/presets', f), 'utf8'));
 const [H, SM, CV, SH, FI, RL, FC, TR, FCo] = await Promise.all(['height.js', 'sample.js', 'canopy.js', 'shadow.js', 'fine.js', 'riverLine.js', 'farShadowCore.js', 'trees.js', 'forestCore.js'].map(U)), UT = await import(pathToFileURL(path.join(root, 'src/lib/util.js')).href);
 /* the far stands: a root from before them has none */
 const FS = !process.env.NOSTANDS && fs.existsSync(path.join(root, 'src/macro/farStandsCore.js')) ? await U('farStandsCore.js') : null, RN = await U('riverNear.js');
 const LOD = J('lod.json'), LOOK = J('look.json');
 const g = H.macroGrid({ seed: 1, size: 10000, mtnH: 1500, mtnScale: 1, erosion: 0.6 }), pw = SM.pickWindow(g), L0 = SM.sampler(g, pw).alt(0, 0), S = SM.sampler(g, { wx: pw.wx, wz: pw.wz, L0 });
 const W = { seed: 1, cover: 0.6, treeline: scene?.s?.world?.treeline ?? 1000, snowline: scene?.s?.world?.snowline ?? 1150, windDir: 0, wx: pw.wx, wz: pw.wz, fill: false, L0 };
 if (con) CV.CROWNS.con = con;
 const macro = { grid: g, S, world: W }, mx = { fine: null, fineN: 0, shadow: SH.sunShadow(g, SUN.azim, SUN.elev) };
 const az = SUN.azim * Math.PI / 180, el = SUN.elev * Math.PI / 180, sun = [Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el)];
 /* the canopy map: 25 s of work, kept in the temp folder by the code that makes it */
 const job = () => { const a = new Uint8Array(CV.CM.N * CV.CM.N * 4), j = CV.canopyJob(a); for (const [st, a0, a1] of j.q) if (st === 1) j.put(st, a0, CV.canopyRows(W, S, st, a0, a1)); return a; };
 const key = [...['canopy.js', 'trees.js', 'presets/species.json', 'presets/regions.json', 'presets/crowns.json', '../gen/treeForms.json', '../gen/forestSpecies.json', 'fine.js', 'height.js', 'detail.js', 'riverLine.js', 'riverBed.js', 'sample.js', 'forestCore.js'].map(f => { try { return fs.readFileSync(path.join(root, 'src/macro', f), 'utf8'); } catch { return ''; } }).join('')].reduce((h, c) => (Math.imul(h, 31) + c.charCodeAt(0)) | 0, 7) >>> 0;
 const cf = path.join(os.tmpdir(), `fs-canopy-${key.toString(16)}.bin`);
 let map; if (fs.existsSync(cf)) map = new Uint8Array(fs.readFileSync(cf)); else fs.writeFileSync(cf, map = job());
 /* the camera's constants (set by view()) */
 const cam = view, camP = tsl.uniform(new THREE.Vector3());
 const T = Object.create(THREE); T.TextureLoader = class { load(u) { const pic = photo && (photo === 'all' ? /rock|snow_field/ : /rock/).test(u) && photoOf(path.join(root, 'assets', u), /cliff_pack/.test(u)); if (pic) return { image: pic, generateMipmaps: true }; return { image: null, stub: /nor_pack/.test(u) ? [0.5, 0.5, 0.6, 1] : /pack/.test(u) ? [0.277, 0.2773, 0.5, 1] : [0.5, 0.5, 1, 1] }; } };
 /* the tree shapes: height at scale 1 and half widths per tenth of it, of the grown trees */
 const SPJ = JSON.parse(fs.readFileSync(path.join(root, 'src/gen/forestSpecies.json'), 'utf8')).species, YH = JSON.parse(fs.readFileSync(path.join(root, 'src/gen/treeForms.json'), 'utf8')).young, CRJ = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, '../../src/macro/presets/crowns.json'), 'utf8')).shapes;
 const crowns = Array.from({ length: 19 }, (_, s) => ({ H: s === YH.shape ? YH.height : Object.values(SPJ)[s > 14 ? 0 : (s / 3) | 0].real, w: s === 15 || s === 16 ? CRJ[2].w.map(v => v * 0.4) : (CRJ[s] ?? CRJ[s - (s % 3)]).w }));
 const uni = tsl.uniform, nW = input('nw', 3), PW = input('p', 3), noop = () => {};
 const base = { ...tsl, THREE: T, positionWorld: PW, normalWorld: nW, cameraPosition: camP, cameraViewMatrix: { mul: v => v }, materialColor: tsl.vec3(1, 1, 1), materialNormal: nW, materialClearcoat: tsl.float(0), attribute: (n, t) => (t === 'float' ? tsl.float(1) : tsl.vec3(0, 0, 0)), vertexColor: () => (vc ? input('vc', 3) : tsl.vec3(1, 1, 1)),
  bumpMap: photo ? bump(nW, PW) : () => nW, transformNormalToView: v => v.normalize(), cameraProjectionMatrix: { element: () => tsl.vec4(0, uni(1 / cam.tanV), 0, 0) }, screenSize: tsl.vec2(cam.h * 1.5, cam.h), 
  macro, mx, onMacro: noop, onShade: noop, onCrowns: noop, CROWNS: CV.CROWNS, CM: CV.CM, SIDE: CV.SIDE, REACH: CV.REACH, NF: FI.NF, FCELL: FI.FCELL, FR: FI.FR, blur: FI.blur, N: H.N, HALF: H.HALF, CELL: H.CELL, plain: H.plain, bakeField: RL.bakeField, FS: FCo.FS ?? FC.FS, LOD, LOOK, sstep: UT.sstep,
  sssN: tsl.vec3(0, 0, 0), sunU: tsl.vec3(...sun), shadowK: uni(1 - (1 - LOOK.shadow) * Math.min(1, SUN.intensity)), AS: { sun: SUN, wind: { dir: 0 } }, sun: { target: { position: new THREE.Vector3() } }, MF: { lyr: null }, ASSETS: '',
  floorNodes: () => ({ rel: tsl.vec3(0, 0, 0), dk: tsl.float(0), lit: tsl.float(0) }), SK: { mean: 0.93, window: 0.5, steepCut: 0.35, ribCut: 0.5 }, skyK: uni(1), skyKnum: () => 1, skyTexAt: () => tsl.float(1), skyTexPoint: () => tsl.float(1), skyOcc: () => tsl.float(1), multiBounce: v => v, skyLitFactor: () => tsl.float(1),
  footMul: () => tsl.vec3(1, 1, 1), localStorage: { getItem: k => (k === 'noFarStands' && !FS ? '1' : null) }, fetch: () => Promise.reject(new Error('no photo')), CW: null, BUMP, BUMP_LIM };
 const load = (f, names, extra, cut, own = []) => {
  let s = fs.readFileSync(path.join(root, 'src/macro', f), 'utf8').replace(/\r\n/g, '\n'); if (cut) s = s.slice(0, s.indexOf(cut));
  if (f === 'chunks.js' && terms.length) s = s.replace('  m.lqSky = occ;\n }\n return m;', `  m.lqSky = occ;\n }\n m.T = { ${terms.join(', ')} };\n return m;`);
  if (f === 'chunks.js') for (const [a, b] of patch) { if (!s.includes(a)) throw new Error('patch: not in chunks.js: ' + a); s = s.replace(a, b); }
  for (const [a, b] of own) { if (!s.includes(a)) throw new Error('patch: not in ' + f + ': ' + a); s = s.replace(a, b); }
  s = s.replace(/^import [^;]*;\n/gm, '').replace(/^export /gm, '').replace(/\.onFrameUpdate/g, '.onRenderUpdate');
  /* the stand-ins are plain arguments (a `with` over a Proxy made every loop of the source ten times slower: 30 s of start) */
  const all = { ...base, ...extra }, names0 = Object.keys(all).filter(k => /^[A-Za-z_$][\w$]*$/.test(k) && !/^(if|return|switch|default|var|let|const|function|class|new|in|do|for|while|break|continue|this|typeof|void|delete|try|catch|throw|case|else|null|true|false|enum|export|import|super|extends|yield|await|static|with)$/.test(k));
  try { return new Function(...names0, `return (() => { ${s}\n return { ${names} }; })();`)(...names0.map(k => all[k])); } catch (e) { throw e instanceof ReferenceError ? new Error(`${f}: ${e.message} (no stand-in?)`) : e; }
 };
 const RP = load('riverPaint.js', 'riverNodes, pixelM, prep: () => { tex ??= makeTex(); bake(); return tex; }', {});
 const rtex = RP.prep();
 const FT = load('farShadow.js', 'farTreeShadow', {});
 const CK = load('chunks.js', 'groundNodes, prep: () => { wxu.value = macro.world.wx; wzu.value = macro.world.wz; shTex ??= shadowTex(); fillShadow(shTex.image.data); grTex ??= gradTex(); fillGrad(); fnTex ??= fineTex(); fillFine(); return { shTex, grTex, fnTex }; }, fineT, rockT, topU, macroBright, TR_ROCK', { riverNodes: RP.riverNodes, pixelM: RP.pixelM, farTreeShadow: FT.farTreeShadow, farCrown: CV.farCrown }, '\nlet ctx = null;');
 const tex = CK.prep();
 for (let i = 0; i < map.length; i++) if (i & 3) tex.shTex.image.data[i] = map[i];
 texDirty(tex.shTex);
 const m = { color: { set: noop }, sheenColor: { r: 0, g: 0, b: 0 }, sheen: 0 };
 CK.groundNodes(m);
 const rv = RP.riverNodes(PW.add(tsl.vec3(pw.wx, 0, pw.wz)));
 const river = compile({ water: rv.water }); /* the streams alone: fast */
 const run = compile({ col: m.colorNode, nrm: m.normalNode, water: rv.water, paint: rv.paint, ...m.T });
 /* the far ring (ring.js): its mesh and look() from its own source; hz: horizon.js horizonGrid; patch as above, in ring.js */
 const ring = async (hz, rp = []) => {
  const HZ = await U('horizon.js'), TG = await U('tracerGround.js'), mac = { ...macro, hz }, V = Object.assign(Object.create(T), { Mesh: class extends THREE.Mesh { constructor(q) { super(q); } } }), mat = class { constructor(o) { Object.assign(this, o); } };
  V.MeshBasicNodeMaterial = V.MeshPhysicalNodeMaterial = mat;
  return load('ring.js', 'ringLook, ringPT, made: () => { sc = { add() {} }; build(); return mesh.geometry; }, RAD', { THREE: V, macro: mac, tMix: tsl.mix, onHorizon: noop, ...HZ, fineT: CK.fineT, rockT: CK.rockT, topU: CK.topU, macroBright: CK.macroBright, TR_ROCK: CK.TR_ROCK, vn: H.vn, canopyCol: CV.canopyCol, farCrown: CV.farCrown, FOGC: uni(1), S: { sun: SUN, world: W }, tangents: TG.tangents, skyShare: uni(1), attribute: (n, t) => input(n, +t?.at(-1) || 1) }, null, rp);
 };
 return { ring, g, S, W, FS, edge: RN.riverEdge(g.rl, pw.wx, pw.wz), cache: cf.replace('canopy', 'chunks').replace('.bin', ''), crowns, LOD, LOOK, CROWNS: CV.CROWNS, sun, map, tex, rtex, ground: CK.groundNodes, run, river, TR, FCO: FCo, camP, nodes: run.size, CM: CV.CM, wx: pw.wx, wz: pw.wz };
}
/* a pinhole camera as Live's (three.js PerspectiveCamera.setFocalLength on its 35 mm wide film, 3:2) */
export function camera(w, o, t, focal, W, H) {
 const unit = v => { const l = Math.hypot(...v); return v.map(c => c / l); }, cr = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
 const fwd = unit(t.map((v, i) => v - o[i])), right = unit(cr(fwd, [0, 1, 0])), up = cr(right, fwd), tanV = 0.5 * 35 / 1.5 / focal, tanH = tanV * W / H;
 w.camP.value.set(...o);
 const ray = (x, y) => { const a = (2 * x / W - 1) * tanH, b = (1 - 2 * y / H) * tanV; return unit(fwd.map((f, i) => f + right[i] * a + up[i] * b)); };
 const proj = p => { const d = p.map((v, i) => v - o[i]), z = d[0] * fwd[0] + d[1] * fwd[1] + d[2] * fwd[2]; return [((d[0] * right[0] + d[1] * right[1] + d[2] * right[2]) / z / tanH + 1) * W / 2, (1 - (d[0] * up[0] + d[1] * up[1] + d[2] * up[2]) / z / tanV) * H / 2, z]; };
 return { o, ray, proj, tanV, tanH, W, H, pix: d => d * 2 * tanV / H };
}
/* the 5 m grid the far ground is drawn from, in scene coordinates: height (bilinear, fast enough to march) */
export function heights(w) {
 const n = 2001, h = w.g.hf, L0 = w.W.L0;
 return (x, z) => { const u = (x + w.wx + 5000) / 5, v = (z + w.wz + 5000) / 5; if (u < 0 || v < 0 || u >= n - 1 || v >= n - 1) return -1e9; const i = u | 0, j = v | 0, a = u - i, b = v - j, c = j * n + i; return (h[c] * (1 - a) + h[c + 1] * a) * (1 - b) + (h[c + n] * (1 - a) + h[c + n + 1] * a) * b - L0; };
}
export function march(M, o, d, far = 11000, from = 60) {
 for (let t = from, st; t < far; t += st) { st = Math.max(3, t * 0.0025); if (o[1] + d[1] * (t + st) < M(o[0] + d[0] * (t + st), o[2] + d[2] * (t + st))) { let a = t, b = t + st; for (let q = 0; q < 10; q++) { const m = (a + b) / 2; if (o[1] + d[1] * m < M(o[0] + d[0] * m, o[2] + d[2] * m)) b = m; else a = m; } return b; } }
 return 0;
}
/* shade pixels: list of [t (hit distance), ray, ray right, ray down]; the two neighbour lanes lie where their rays meet the tangent plane. The mesh's normal is taken over e m. Returns Float32Array(n * 8): colour, normal, water, paint; .cov = the share of painted crown (world() with terms: ['cov']) */
export function shade(w, c, M, px, e = 10) {
 const n = px.length, out = new Float32Array(n * 8), cov = (out.cov = new Float32Array(n)), B = 512;
 const N = (x, z) => { const gx = (M(x + e, z) - M(x - e, z)) / (2 * e), gz = (M(x, z + e) - M(x, z - e)) / (2 * e), l = Math.hypot(gx, 1, gz); return [-gx / l, 1 / l, -gz / l]; };
 for (let s = 0; s < n; s += B) {
  const P = [0, 1, 2].map(() => new Float64Array(3 * B)), Q = [0, 1, 2].map(() => new Float64Array(3 * B));
  for (let i = 0; i < B; i++) {
   const p = px[Math.min(n - 1, s + i)], h = [0, 1, 2].map(k => c.o[k] + p[1][k] * p[0]), nn = N(h[0], h[2]), dn = p[1][0] * nn[0] + p[1][1] * nn[1] + p[1][2] * nn[2];
   for (let l = 0; l < 3; l++) { const d = p[1 + l], q = l ? Math.min(p[0] * 1.2, Math.max(p[0] * 0.8, p[0] * dn / Math.min(-0.02, d[0] * nn[0] + d[1] * nn[1] + d[2] * nn[2]))) : p[0]; for (let k = 0; k < 3; k++) { P[k][i + l * B] = c.o[k] + d[k] * q; Q[k][i + l * B] = nn[k]; } }
  }
  const r = w.run({ p: P, nw: Q }, B);
  for (let i = 0; i < Math.min(B, n - s); i++) { const o = (s + i) * 8; for (let k = 0; k < 3; k++) { out[o + k] = (r.col[k] ?? r.col[0])[i]; out[o + 3 + k] = r.nrm[k][i]; } out[o + 6] = r.water[0][i]; out[o + 7] = r.paint[0][i]; if (r.cov) cov[s + i] = r.cov[0][i]; }
 }
 return out;
}
/* sun + sky light as Live's: its level set so that open snow in the sun sits at the picture's (linear 0.6) */
export const light = (w, n) => 0.42 * Math.max(0, n[0] * w.sun[0] + n[1] * w.sun[1] + n[2] * w.sun[2]) + 0.3 * (0.5 + 0.5 * n[1]);
/* the same as the app shows it: its sky and sun light in scene units, the air (5 % a km toward the sky's tone), a lift of open ground that does not follow its colour (the surface's own reflection: the painted crowns have none, chunks.js specularIntensityNode) and the picture's own display curve (AgX at exposure 1.6, state.js; three.js ToneMappingFunctions.js, MIT), fitted on the
   rock and the snow of a Live still (sun 40 degrees high). Linear light without the curve shows a closed stand (albedo 0.08) nearly black beside snow; in the app it is a mid grey, half as bright as the snow. Returns linear display values. */
const mul3 = (m, c) => m.map(r => r[0] * c[0] + r[1] * c[1] + r[2] * c[2]);
const R2020 = [[0.6274, 0.3293, 0.0433], [0.0691, 0.9195, 0.0113], [0.0164, 0.088, 0.8956]], R709 = [[1.6605, -0.5876, -0.0728], [-0.1246, 1.1329, -0.0083], [-0.0182, -0.1006, 1.1187]];
const AGX_IN = [[0.856627, 0.0951212, 0.0482516], [0.137319, 0.761242, 0.101439], [0.111898, 0.0767994, 0.811302]], AGX_OUT = [[1.1271, -0.110607, -0.0164939], [-0.14133, 1.157824, -0.0164939], [-0.14133, -0.110607, 1.251936]];
export const agx = (c, exposure = 1.6) => mul3(R709, mul3(AGX_OUT, mul3(AGX_IN, mul3(R2020, c.map(v => v * exposure))).map(v => { const x = Math.min(1, Math.max(0, (Math.log2(Math.max(v, 1e-10)) + 12.47393) / 16.5)), q = x * x, f = q * q; return 15.5 * f * q - 40.14 * f * x + 31.96 * f - 6.868 * q * x + 0.4298 * q + 0.1191 * x - 0.00232; })).map(v => Math.max(0, v) ** 2.2)).map(v => Math.min(1, Math.max(0, v)));
export const APP = { sun: 0, sky: 0.238, lift: 0.075, air: 0.05e-3, airCol: [0.235, 0.24, 0.245], tree: 0.22 };
export const appLight = (w, n) => APP.sun * Math.max(0, n[0] * w.sun[0] + n[1] * w.sun[1] + n[2] * w.sun[2]) + APP.sky * (0.5 + 0.5 * n[1]);
export const appShow = (c, t) => { const T = Math.exp(-APP.air * t); return agx(c.map((v, q) => v * T + APP.airCol[q] * (1 - T))); };
/* the impostor stands as Live draws them: forestCore.js buildChunk and plan (thinned by distance and by the budget), the distance fade of forest.js farOut, each tree a cone. b = { x0, y0, cw, ch, img, dep } */
export const TREE = [0.05, 0.062, 0.058]; /* a pine's drawn colour: the dark pixels of the tree stands in the Live picture (n1_m.png, linear 0.02-0.05 lit) */
const BARE = [0.14, 0.13, 0.12]; /* a leafless crown: a thin twig mass */
/* a forest chunk (0.2 s to plant) from the temp folder, where every part of a check finds it; the folder's name holds the sources it comes from */
const stored = (f, make) => {
 if (fs.existsSync(f)) return v8.deserialize(fs.readFileSync(f));
 const r = make(), t = f + '.' + process.pid;
 fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(t, v8.serialize(r)); try { fs.renameSync(t, f); } catch { fs.rmSync(t, { force: true }); }
 return r;
};
/* b.full: every tree of the chunks, no thinning and no fade (the stand as it is, the reference of macro-aerial-check.mjs); lit = the light on them */
const SR = 4, hs = new Float64Array(SR);
export function splat(w, c, M, b, lit = 0.62) {
 const { buildChunk, plan, CHUNK: C } = w.FCO, F = w.LOD.fade, R = b.R ?? F[1] + C, recs = (w.recs ??= new Map()), use = [];
 for (let iz = Math.floor((c.o[2] - R) / C); iz <= (c.o[2] + R) / C; iz++) for (let ix = Math.floor((c.o[0] - R) / C); ix <= (c.o[0] + R) / C; ix++) {
  const mx = (ix + 0.5) * C, mz = (iz + 0.5) * C, q = c.proj([mx, M(mx, mz), mz]);
  if (Math.hypot(mx - c.o[0], mz - c.o[2]) > R || q[2] < 200 || q[0] < -300 || q[0] > c.W + 300 || q[1] < -400 || q[1] > c.H + 400) continue;
  const k = ix + ',' + iz; if (!recs.has(k)) recs.set(k, stored(path.join(w.cache, k), () => buildChunk(w.W, w.S, ix, iz))); use.push(recs.get(k));
 }
 let nt = 0;
 if (w.FS && !b.full && !b.noCards) nt += drawCards(w, w.FS, c, b, lit); /* the far stands, under the single trees */
 if (b.noTrees) return nt;
 for (const { rec, frac } of b.full ? use.map(rec => ({ rec, frac: 1 })) : plan(use, { x: c.o[0], z: c.o[2] }, null).values()) for (let s = 0; s < rec.counts.length; s++) { const con = s < 3 || s > 16, al = con ? 0.9 : 0.45, col = con ? TREE : BARE; for (let i = rec.start[s], e = i + Math.ceil(rec.counts[s] * frac); i < e; i++) {
  const X = rec.data[i * 4], Y = rec.data[i * 4 + 1], Z = rec.data[i * 4 + 2], d = Math.hypot(X - c.o[0], Z - c.o[2]); if (d > F[1] && !b.full) continue;
  const t = Math.min(1, Math.max(0, (d - F[0]) / (F[1] - F[0]))), fade = b.full ? 1 : 1 - t * t * (3 - 2 * t), T = w.crowns[s], h = Math.floor(rec.data[i * 4 + 3] / 512) / 600 * T.H, a = c.proj([X, Y, Z]), p = c.proj([X, Y + h * T.w.length / 10, Z]), px = c.pix(a[2]), sl = 0.88 + 0.24 * (((rec.data[i * 4 + 3] % 512) * 0.6180339 + 0.31) % 1), el = (c.o[1] - Y) / Math.hypot(d, c.o[1] - Y), wp = T.w.map(v => (v * sl * h) / px), mw = Math.max(...wp);
  if (a[0] < b.x0 - 9 || a[0] > b.x0 + b.cw + 9 || a[1] < b.y0 - 9 || p[1] > b.y0 + b.ch + 9) continue; nt++;
  if (w.real && !con) { nt--; continue; } /* a scene with pines alone has no bake for the others: they are not drawn there */
  if (w.real) { drawPine(w, b, s, a, p, h, (rec.data[i * 4 + 3] % 512) / 512, el, d, fade, lit); continue; } /* w.real: the bakes themselves, not cones (standCards.mjs) */
  /* each tenth of the height is a disc seen under the view's elevation: the outline is the widest of the ellipses that cross the pixel row */
  const n = wp.length, dy = (a[1] - p[1]) / n;
  for (let y = Math.max(b.y0, Math.floor(p[1] - mw * el)); y <= Math.min(b.y0 + b.ch - 1, a[1] + mw * el); y++) {
   /* SR lines a row: a far tree is 3 or 4 pixels high, half a pixel more at each end would be a quarter more forest */
   let mx = 0; for (let r = 0; r < SR; r++) { const yy = y + (r + 0.5) / SR; hs[r] = 0; for (let q = 0; q < n; q++) { if (!wp[q]) continue; const e = Math.max(0, Math.abs(yy - (a[1] - (q + 0.5) * dy)) - dy / 2), ry = wp[q] * el; if (e < ry || !e) hs[r] = Math.max(hs[r], e ? wp[q] * Math.sqrt(1 - (e / ry) ** 2) : wp[q]); } mx = Math.max(mx, hs[r]); }
   if (!mx) continue;
   for (let x = Math.max(b.x0, Math.floor(a[0] - mx - 1)); x <= Math.min(b.x0 + b.cw - 1, a[0] + mx + 1); x++) {
    let cv = 0; for (let r = 0; r < SR; r++) cv += Math.min(1, 2 * hs[r], Math.max(0, hs[r] - Math.abs(x + 0.5 - a[0]) + 0.5)); cv *= (fade * al) / SR; const k = (y - b.y0) * b.cw + x - b.x0;
    if (b.dep[k] < a[2] * 0.98) continue; if (b.sky && b.dep[k] > 1e8) { b.sky[k * 2] = 1 - (1 - b.sky[k * 2]) * (1 - cv); b.sky[k * 2 + 1] = a[2]; } for (let q = 0; q < 3; q++) b.img[k * 3 + q] += (col[q] * lit - b.img[k * 3 + q]) * cv;
   }
  }
 } }
 return nt;
}
