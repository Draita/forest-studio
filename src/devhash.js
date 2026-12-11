/* devhash.js - dev only (#dev, window.fs.sceneHash): content hash of every mesh and instance list under a root, per top-level child, to compare two build paths. */
const SEED = 2166136261;
const mix = (h, v) => Math.imul(h ^ v, 16777619) >>> 0;
const arr = (h, a) => {
 if (!a) return mix(h, 7);
 const u = a instanceof Float32Array ? new Uint32Array(a.buffer, a.byteOffset, a.length) : a instanceof Float64Array ? new Uint32Array(a.buffer, a.byteOffset, a.length * 2) : a;
 for (let i = 0; i < u.length; i++) h = mix(h, u[i] | 0);
 return mix(h, u.length);
};
const gh = new WeakMap();
const geo = g => {
 let h = gh.get(g);
 if (h !== undefined && !g.userData.hashDirty) return h;
 h = SEED;
 for (const k of Object.keys(g.attributes).filter(k => k !== 'tangent').sort()) h = arr(mix(h, k.length), g.attributes[k].array);
 h = arr(h, g.index?.array);
 for (const q of g.groups) h = mix(mix(mix(h, q.start), q.count), q.materialIndex);
 gh.set(g, h);
 return h;
};
/* matrices rounded to 1e-4 so float noise from the order of adds cannot flip a hash */
const mat = (h, m) => {
 for (let i = 0; i < 16; i++) h = mix(h, Math.round(m.elements[i] * 1e4));
 return h;
};
function walk(o, st) {
 let h = mix(SEED, o.visible ? 1 : 0);
 h = mix(h, o.type.length);
 if (o.geometry) {
  h = mix(h, geo(o.geometry));
  st.tris += (o.geometry.index?.count ?? o.geometry.attributes.position?.count ?? 0) / 3;
 }
 if (o.isInstancedMesh) {
  h = mix(h, o.count);
  h = arr(h, o.instanceMatrix.array.subarray(0, o.count * 16).map(v => Math.round(v * 1e4)));
  st.inst += o.count;
 }
 o.updateMatrixWorld();
 h = mat(h, o.matrix);
 const kids = o.children.filter(c => !c.isLight && !c.isCamera);
 for (const c of kids) h = mix(h, walk(c, st));
 st.n++;
 return h;
}
export function sceneHash(root, extra = {}) {
 const parts = {};
 const all = SEED;
 let acc = all;
 root.children.forEach((c, i) => {
  if (c.isLight || c.isCamera) return;
  const st = { tris: 0, inst: 0, n: 0 };
  const h = walk(c, st);
  const k = (c.name || c.type) + '#' + i;
  parts[k] = { h: h.toString(16), tris: Math.round(st.tris), inst: st.inst, n: st.n };
  acc = mix(acc, h);
 });
 return { all: acc.toString(16), parts, ...extra };
}
