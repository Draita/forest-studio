/* The light shadow casters (shadowTree.js) of the near conifers, one per grown template, built in a worker. They stand on their own layer: only the sun's shadow camera has it switched on, so no view, mirror or probe camera draws them, and
   userData.noTrace keeps them out of the path tracer's scene, which goes on with the real trees. A template's caster is freed with the template (its geometry's dispose), or once no shape uses it any more (keep). */
import * as THREE from 'three/webgpu';
import { texture, uv, uniform } from 'three/tsl';
import { cutAt } from './shadowTree.js';
import SW from './shadowWorker.js?worker&inline';

export const CAST_LAYER = 11; // 0 the scene, 10 Live's fog box (live/volfog.js)
const C = new Map(), // the template's bark geometry -> { state: 'wait' | 'none' | 'ok', geo, mat, tex }
 WAIT = new Map(); // job id -> the bark geometry
let W = null, id = 0, ready = 0; // ready: counts every caster that came or went
const free = g => {
 const e = C.get(g);
 if (!e) return;
 C.delete(g);
 for (const [k, v] of WAIT) if (v === g) WAIT.delete(k); // its job, if still out, is stale: a new caster of the same bark must not take the old result
 g.removeEventListener('dispose', e.off);
 e.geo?.dispose(); e.mat?.dispose(); e.tex?.dispose();
 if (e.geo) ready++; // forest.js picks again: the real meshes cast until the next one is there
};
const drop = () => (W?.terminate(), (W = null), WAIT.clear());
function done({ data: { id: k, r } }) {
 const g = WAIT.get(k), e = g && C.get(g);
 WAIT.delete(k);
 if (!WAIT.size) drop();
 if (!e) return; // the template went meanwhile
 if (!r) return void (e.state = 'none');
 const geo = new THREE.BufferGeometry(), tex = new THREE.DataTexture(r.tex, r.w, r.h, THREE.RedFormat, THREE.UnsignedByteType), mat = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide });
 geo.setAttribute('position', new THREE.BufferAttribute(r.pos, 3));
 geo.setAttribute('uv', new THREE.BufferAttribute(r.uv, 2));
 geo.setIndex(new THREE.BufferAttribute(r.idx, 1));
 tex.magFilter = tex.minFilter = THREE.LinearFilter; // no mips: a texel is a texel of the sun's map
 tex.needsUpdate = true;
 const cut = uniform(cutAt(r.cuts, 40));
 mat.maskShadowNode = texture(tex, uv()).r.greaterThanEqual(cut);
 Object.assign(e, { state: 'ok', geo, mat, tex, cut, cuts: r.cuts });
 ready++;
}
/* the mips of a card texture the shadow map reads (3 and coarser), alpha only; null while the texture is not there */
const ALPHA = new WeakMap();
const alphaOf = map => {
 if (!map?.mipmaps?.length || map.mipmaps.length < 5) return null;
 let a = ALPHA.get(map);
 if (!a) ALPHA.set(map, (a = map.mipmaps.slice(3, 9).map(({ data, width: w, height: h }, i) => { const d = new Uint8Array(w * h); for (let k = 0; k < d.length; k++) d[k] = data[k * 4 + 3]; return { d, w, h, l: i + 3 }; })));
 return a;
};
const plain = (geo, k) => { const a = geo.attributes[k]; return a && !a.isInterleavedBufferAttribute ? a.array : null; };
/* the caster of a grown tree (its parts as forest.js pick() gives them, isCard: an alpha-tested one): { geo, mat } once it is there, else null (it is asked for on the first call; the real meshes cast until then, and for good where a tree has
   no trunk levels) */
export function casterOf(parts, isCard) {
 const bark = parts.find(L => L.vox?.d)?.geo;
 if (!bark?.userData.wl || typeof Worker === 'undefined') return null;
 const cards = parts.filter(isCard), map = cards[0]?.mat.map;
 let e = C.get(bark);
 if (e && e.map !== map) (free(bark), (e = null)); // the needle texture changed under the same bark (a season or snow switch): its alpha is the caster's holes, so it is built again; the real meshes cast meanwhile
 if (e) return e.state === 'ok' ? e : null;
 const alpha = alphaOf(map);
 if (cards.length !== 1 || !alpha) return null;
 const send = parts.map(L => ({ P: plain(L.geo, 'position'), I: L.geo.index?.array ?? Uint32Array.from({ length: L.geo.attributes.position.count }, (_, i) => i), U: isCard(L) ? plain(L.geo, 'uv') : null, W: L.geo === bark ? bark.userData.wl : null, cut: L.mat.userData.at ?? L.mat.alphaTest }));
 C.set(bark, (e = { state: 'wait', map, off: () => free(bark) }));
 bark.addEventListener('dispose', e.off);
 if (send.some((p, i) => !p.P || (isCard(parts[i]) && !p.U))) return void (e.state = 'none') ?? null;
 if (!W) {
  W = new SW();
  W.onmessage = done;
  W.onerror = () => { for (const g of WAIT.values()) if (C.has(g)) C.get(g).state = 'none'; drop(); };
 }
 WAIT.set(++id, bark);
 W.postMessage({ id, parts: send, alpha });
 return null;
}
/* frees the casters no template in use (a Set of bark geometries) belongs to; with none in use the worker goes too */
export function keep(used) {
 for (const g of [...C.keys()]) if (!used.has(g)) free(g);
 if (!C.size && W) drop();
}
export const castersReady = () => ready; // changes with every caster that arrives or goes
export const casterStats = () => ({ templates: C.size, ready: [...C.values()].filter(e => e.state === 'ok').length, waiting: WAIT.size, bytes: [...C.values()].reduce((s, e) => s + (e.tex?.image.data.length ?? 0), 0) });
/* the caster's coverage cut for a sun at height d[1] (unit vector to the sun): fitted per sun height, interpolated here; the shadow map is redrawn when the sun moves, so a uniform is enough */
export const castSun = (e, d) => { e.cut.value = cutAt(e.cuts, (Math.asin(Math.max(-1, Math.min(1, d[1]))) * 180) / Math.PI); };
