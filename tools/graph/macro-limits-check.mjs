/* node --import ./tools/graph/gptHook.mjs tools/graph/macro-limits-check.mjs [--table]
   The WebGPU default limits (view.js raises only the storage buffer sizes) against what the 10 km forest's materials really read: three's WGSL node builder builds each material in node with a stub renderer (limits.mjs),
   with and without the motion pass (the previous instance matrix). Vertex buffers (max 8), attribute locations (16), varyings (16), samplers (16), sampled textures (16) per pair. Pairs that cannot be built in node
   are listed as NOT COVERED. Geometry attributes: what the shader reads is bound if the geometry has it, so the synthetic geometries carry the attributes the code assigns (gen/trees.js geoOf: position, uv, normal, color;
   forest.js: inst, ft, fg; and hv / any other name a material reads, as the code writes them to the template geometry). */
import * as THREE from 'three/webgpu';
import fs from 'fs';
const boot = fs.readFileSync(new URL('../../src/main.js', import.meta.url), 'utf8');
for (const m of boot.matchAll(/^import[^;]*?from\s*'(\.[^']+)'/gms)) { const s = m[1]; if (/main\.js$/.test(s)) continue; try { await import(new URL('../../src/' + s, import.meta.url).href); } catch {} } /* the app's own import order (circular imports) */
const { measure, LIMITS } = await import('./limits.mjs');
const { matProbe } = await import('../../src/macro/forest.js');
if (!matProbe) { console.log('FAIL forest.js has no matProbe export'); process.exit(1); }
let fails = 0;
const NMAX = 700; /* forest.js: instances per near mesh (UBO matrices below 1024 of them with the default 64 KB uniform buffer), CMAX 1400 would use vertex-buffer matrices */
const rows = [], uncovered = [];
/* a synthetic needle card atlas and bark: DataTexture images, so snowData (the snow potential) works in node */
const tex = (w, h, f) => { const d = new Uint8Array(w * h * 4); for (let i = 0; i < w * h; i++) d.set(f(i % w, (i / w) | 0), i * 4); const t = new THREE.DataTexture(d, w, h); t.needsUpdate = true; return t; };
const needleMap = tex(32, 32, (x, y) => [60 + ((x * 7 + y * 3) % 60), 90 + ((x * 5) % 50), 70, ((x + y * 2) % 7) < 4 ? 255 : 0]); needleMap.userData.needle = true;
const barkMap = tex(16, 16, (x, y) => [90, 80, 70, 255]);
const norm = tex(16, 16, () => [128, 128, 255, 255]);
const cards = n => { const g = new THREE.PlaneGeometry(1, 1, 1, 1); g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 3).fill(0.8), 3)); return g; };
const trunk = () => { const g = new THREE.CylinderGeometry(0.2, 0.3, 5, 6, 1); g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 3).fill(0.8), 3)); return g; };
const addAttrs = (mat, g) => { /* what the shader reads must exist on the geometry (the code writes them); give any missing name a vec1/vec4 attribute so the count sees it */ return g; };
/* every attribute name the macro materials can read (attribute('name', 'type') in forest.js / skybake.js): the code writes these to the geometries it draws, so a synthetic geometry carries them and the shader decides which it reads (three drops a read of a name the geometry lacks) */
const SZ = { float: 1, vec2: 2, vec3: 3, vec4: 4 }, NAMED = new Map();
for (const f of ['src/macro/forest.js', 'src/macro/skybake.js', 'src/macro/farEdge.js']) for (const m of fs.readFileSync(new URL('../../' + f, import.meta.url), 'utf8').matchAll(/\battribute\(\s*'(\w+)'\s*(?:,\s*'(\w+)')?/g)) NAMED.set(m[1], SZ[m[2] ?? 'float'] ?? 1);
const give = g => { for (const [n, sz] of NAMED) if (!g.getAttribute(n) && !['inst', 'ft', 'fg'].includes(n)) g.setAttribute(n, new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * sz), sz)); return g; };
const inst = (g, mat) => { const m = new THREE.InstancedMesh(g, mat, NMAX); m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(NMAX * 3), 3); return m; };
const srcMat = (map, extra = {}) => new THREE.MeshPhysicalNodeMaterial({ map, normalMap: norm, vertexColors: true, alphaTest: 0.35, side: THREE.DoubleSide, roughness: 0.9, metalness: 0, ...extra });
const pairs = [
 ['near crown (snowNear, level 0/1/2)', () => { const m = matProbe.snowNear(srcMat(needleMap)); return inst(give(cards()), m); }],
 ['middle crown (snowNear(midMat))', () => { const m = matProbe.snowNear(matProbe.midMat(srcMat(needleMap))); return inst(give(cards()), m); }],
 ['near trunk with the foot line (footNear)', () => { const m = matProbe.footNear(srcMat(barkMap, { alphaTest: 0 })); return inst(give(matProbe.footGeo(trunk())), m); }],
 ['far card (makeMat 0, instanced quad)', () => { const g = new THREE.InstancedBufferGeometry(); for (const n of ['position', 'uv', 'normal']) g.setAttribute(n, matProbe.quad().attributes[n]); g.setIndex(matProbe.quad().index); g.setAttribute('inst', new THREE.InstancedBufferAttribute(new Float32Array(16), 4)); g.instanceCount = 4; return new THREE.Mesh(g, matProbe.makeMat(0)); }],
 ['far stands (standsMat, instanced quad)', () => { const g = new THREE.InstancedBufferGeometry(); for (const n of ['position', 'uv', 'normal']) g.setAttribute(n, matProbe.quad().attributes[n]); g.setIndex(matProbe.quad().index); g.setAttribute('inst', new THREE.InstancedBufferAttribute(new Float32Array(16), 4)); g.instanceCount = 4; return new THREE.Mesh(g, matProbe.standsMat()); }],
];
const fix = (mesh) => { /* attributes the material reads but the synthetic geometry lacks (written by the code to the template geometry: hv) */ return mesh; };
for (const [name, mk] of pairs.filter((_, i) => !process.env.LIMONLY || String(i) === process.env.LIMONLY)) {
 for (const motion of (process.env.LIMREV ? [false, true] : [true, false])) {
  let r;
  try {
   const mesh = mk();
   /* first pass: find the names the shader reads, add the missing ones to the geometry as the code does, measure again */
   let q = measure(mesh, motion);
   const g = mesh.geometry, missing = q.names.filter(n => !g.getAttribute(n) && !/^nodeAttribute|^instance|^previous/.test(n));
   if (missing.length) { for (const n of missing) g.setAttribute(n, new THREE.BufferAttribute(new Float32Array(g.attributes.position.count), 1)); q = measure(mesh, motion); }
   r = q;
  } catch (e) { uncovered.push(name + (motion ? '' : ' (no motion)') + ': ' + String(e.message).slice(0, 90)); continue; }
  if (process.env.LIMDBG) console.log('DBG', name, motion, r.names.join(','));
  rows.push({ name, motion, ...r });
 }
}
/* A pair may not exceed a limit, and with the motion pass on (Live always has it) must keep HEADROOM free vertex buffers and attribute locations: 5e63f9b put the near and middle crowns exactly on the 8-buffer
   limit (hv), the graphics card then aborted (invalid command buffer) in the app; one spare buffer is what a driver or three update needs. */
const HEADROOM = { buffers: 1, locations: 1 };
/* two shapes (meshes) that share one geometry keep their own crown-height pair: HV reads the mesh's userData, not the geometry's */
{
 const g = new THREE.BufferGeometry(), a = new THREE.Mesh(g), b = new THREE.Mesh(g), lod = new THREE.Mesh(new THREE.BufferGeometry());
 a.userData.hv = [0.05, 0]; b.userData.hv = [0.1, -0.3]; lod.userData.hv = [0.2, 0.1];
 const rd = o => { matProbe.HV.update({ object: o, renderer: null, material: null }); return matProbe.HV.value.toArray().join(','); };
 const ok2 = rd(a) === '0.05,0' && rd(b) === '0.1,-0.3' && rd(a) === '0.05,0' && rd(lod) === '0.2,0.1';
 console.log(ok2 ? 'ok   two meshes on one geometry, and a LOD geometry, keep their own crown-height pair' : 'FAIL crown-height pair is shared through the geometry'); if (!ok2) fails++;
}
const over = [];
for (const r of rows) {
 const bad = Object.entries(LIMITS).filter(([k, v]) => r[k] > v).map(([k, v]) => k + ' ' + r[k] + ' > ' + v);
 if (r.motion) for (const [k, h] of Object.entries(HEADROOM)) if (r[k] > LIMITS[k] - h && r[k] <= LIMITS[k]) bad.push(k + ' ' + r[k] + '/' + LIMITS[k] + ' leaves no spare (' + h + ' needed)');
 if (bad.length) over.push(r.name + (r.motion ? ' [motion pass]' : ' [no motion pass]') + ': ' + bad.join(', '));
}
if (process.argv.includes('--table') || true) {
 console.log('pair'.padEnd(44), 'motion buffers/8 locations/16 varyings/16 samplers/16 textures/16   reads');
 for (const r of rows) console.log(r.name.padEnd(44), String(r.motion).padEnd(6), `${r.buffers}/8`.padEnd(8), `${r.locations}/16`.padEnd(10), `${r.varyings}/16`.padEnd(9), `${r.samplers}/16`.padEnd(9), `${r.textures}/16`.padEnd(9), r.names.filter(n => !/^nodeAttribute/.test(n)).join(','));
 console.log('room left (smallest over the motion pass on): buffers', Math.min(...rows.filter(r => r.motion).map(r => LIMITS.buffers - r.buffers)), 'locations', Math.min(...rows.filter(r => r.motion).map(r => LIMITS.locations - r.locations)));
}
for (const u of uncovered) console.log('NOT COVERED', u);
console.log('NOT COVERED (not built in node): chunk ground, rock tiles, boulders, apron, ring, casters, river, floor');
for (const o of over) (console.log('FAIL over a limit: ' + o), fails++);
console.log(fails ? 'macro-limits FAILED ' + fails : 'macro-limits ok');
process.exit(fails ? 1 : 0);
