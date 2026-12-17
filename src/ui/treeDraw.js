// Tree draw tool on the tree nodes: the config card (species, age / size, crown, branch density, snow, leaves), the layer settings, and the build that evaluates the tree graph.
// A drawn tree is a normal trees layer: p.sk = { S: strokes (tree-local metres, as the old sketch tool), g: { sp, size, crown, density }, H, sp (texture species) } and p.snow / p.seed / p.leaves.
// The graph (graph/lib/sketchTree.js: sketchSkeleton -> silhouette -> branch levels -> snowLoad -> pipeRadius -> stiffness -> bark + needles | leaves -> treeOutput) is rebuilt from that on every build(),
// so undo, save, duplicate and every settings edit go through the layer. Saves with p.sk but no p.sk.g are old sketch trees and still grow with gen/sketchtree.js.
import * as THREE from 'three/webgpu';
import { mk } from '../lib/dom.js';
import { needleTex, scanBark } from '../gen/trees.js';
import { SPECIES, SPECIES_LIST, DEF_CFG, CFG_LIM, cleanCfg, evalSketchTree } from '../graph/lib/sketchTree.js';
import { applyTree, disposeTree } from '../graph/sinks/tree.js';

const KEY = 'fsTreeDraw';
let cfg = (() => {
 try {
  return cleanCfg(JSON.parse(localStorage.getItem(KEY) || '{}'));
 } catch {
  return cleanCfg();
 }
})();
const save = () => {
 try {
  localStorage.setItem(KEY, JSON.stringify(cfg));
 } catch {
  /* private mode */
 }
};
const GK = ['sp', 'size', 'crown', 'density'];
const LAB = { size: ['Age / size', 'young', 'old'], crown: ['Crown', 'narrow', 'wide'], density: ['Branch density', 'sparse', 'dense'], snow: ['Snow', 'none', 'heavy'] };

// ---- what main.js reads when it starts a tree: texture species, graph settings, the layer's own fields
export const tdSp = () => SPECIES[cfg.sp].tex;
export const tdG = () => Object.fromEntries(GK.map(k => [k, cfg[k]]));
export const tdP = sk => (sk.g ? { seed: cfg.seed, snow: cfg.snow, leaves: cfg.leaves } : {});

// ---- settings of one tree (target) or of the next one (cfg)
const cur = o => {
 const p = o.userData.p;
 return { ...p.sk.g, snow: p.snow ?? 0.5, seed: p.seed, leaves: !!p.leaves };
};
const put = (o, k, v) => {
 const p = o.userData.p;
 if (GK.includes(k)) p.sk.g[k] = v;
 else p[k] = v;
 if (k === 'sp') {
  p.sk.sp = SPECIES[v].tex;
  p.preset = p.sk.sp + ' Medium';
 }
};
/* one pending rebuild per tree: a shared timer let an edit on one tree cancel another's */
const tmr = new Map();
const later = (o, f) => {
 clearTimeout(tmr.get(o));
 tmr.set(
  o,
  setTimeout(() => {
   tmr.delete(o);
   if (o.parent) f();
  }, 250)
 );
};
/* a tree was removed: drop its pending rebuild and close its card */
export function tdForget(o) {
 clearTimeout(tmr.get(o));
 tmr.delete(o);
 if (cardO === o) tdClose();
}

// ---- the card
const CSS = `#tdCard{position:fixed;z-index:60;top:72px;left:50%;transform:translateX(-50%);width:300px;background:var(--panel);border:1px solid var(--line);border-radius:10px;padding:12px 14px 12px;box-shadow:0 8px 30px #0008;color:var(--text);font:12px "Segoe UI",system-ui,sans-serif}
#tdCard h3{margin:0 0 8px;font-size:13px;font-weight:600}#tdCard .sp{display:flex;flex-wrap:wrap;gap:4px;margin-bottom:10px}#tdCard .sp button{padding:4px 9px;flex:1 0 28%}
#tdCard label{display:grid;grid-template-columns:96px 1fr 34px;align-items:center;gap:6px;margin:5px 0}#tdCard label i{font-style:normal;color:var(--dim);text-align:right}
#tdCard input[type=range]{width:100%;accent-color:var(--acc)}#tdCard .ft{display:flex;gap:8px;margin-top:12px;justify-content:flex-end}#tdCard .ft .on{padding:6px 14px}
#tdCard p{margin:8px 0 0;color:var(--dim);font-size:11px;line-height:1.4}`;
let card = null;
let cardO = null;
export const tdCardOpen = () => !!card;
export function tdClose() {
 if (!card) return;
 card.remove();
 card = null;
 cardO = null;
 document.removeEventListener('keydown', card_key, true);
}
function card_key(e) {
 if (!card) return;
 if (e.key === 'Escape') {
  e.stopPropagation();
  e.preventDefault();
  card.querySelector('[data-x]').click();
 } else if (e.key === 'Enter') {
  e.stopPropagation();
  card.querySelector('[data-go]').click();
 }
}
// o = null: configure the next tree, go() starts drawing; o = a drawn tree: edits apply live through change(o)
export function tdCard({ o = null, go, cancel, change } = {}) {
 tdClose();
 if (!document.getElementById('tdCss')) document.head.append(mk('style', { id: 'tdCss', textContent: CSS }));
 const get = k => (o ? cur(o)[k] : cfg[k]);
 const set = (k, v) => {
  if (o) {
   put(o, k, v);
   later(o, () => change?.(o));
   return;
  }
  cfg[k] = v;
  save();
 };
 const sp = mk('div', { className: 'sp' });
 const draw = () => {
  sp.innerHTML = '';
  SPECIES_LIST.forEach(n => sp.append(mk('button', { textContent: n, className: get('sp') === n ? 'on' : '', onclick: () => (set('sp', n), draw()) })));
 };
 draw();
 const rows = [];
 for (const [k, [name, lo, hi]] of Object.entries(LAB)) {
  const [a, b, st] = CFG_LIM[k];
  const v = mk('i', { textContent: (+get(k)).toFixed(2) });
  const r = mk('input', { type: 'range', min: a, max: b, step: st, value: get(k), title: `${lo} - ${hi}`, oninput: () => (set(k, +r.value), (v.textContent = (+r.value).toFixed(2))) });
  rows.push(mk('label', { title: `${lo} - ${hi}` }, [mk('span', { textContent: name }), r, v]));
 }
 const lv = mk('input', { type: 'checkbox', checked: !!get('leaves'), onchange: () => set('leaves', lv.checked) });
 rows.push(mk('label', {}, [mk('span', { textContent: 'Leaves' }), mk('span', {}, [lv, mk('span', { textContent: ' broadleaf foliage (conifers ignore it)' })]), mk('i')]));
 const foot = o
  ? [mk('button', { textContent: 'Done', className: 'on', dataset: { go: 1 }, onclick: tdClose }), mk('button', { textContent: '', hidden: true, dataset: { x: 1 }, onclick: tdClose })]
  : [
     mk('button', { textContent: 'Cancel', dataset: { x: 1 }, onclick: () => (tdClose(), cancel?.()) }),
     mk('button', { textContent: 'Start drawing', className: 'on', dataset: { go: 1 }, onclick: () => (tdClose(), go?.()) })
    ];
 card = mk('div', { id: 'tdCard' }, [
  mk('h3', { textContent: o ? 'Tree settings' : 'New tree: set it up, then draw it' }),
  sp,
  ...rows,
  mk('p', { textContent: o ? 'Changes regrow the tree on its drawn strokes.' : 'Next: drag from the snow for the trunk, then from the tree for limbs. Only a trunk gives a whole tree; drawn limbs replace the generated main limbs. You can change all of this afterwards.' }),
  mk('div', { className: 'ft' }, foot)
 ]);
 cardO = o;
 document.body.append(card);
 document.addEventListener('keydown', card_key, true);
 return true;
}

// ---- the options bar while the tool is active: species at hand, the card on demand
export function tdOpts(getSel, rebuild) {
 const gt = () => (getSel()?.userData.p?.sk?.g ? getSel() : null);
 const s = mk('select', { title: 'Species', onchange: () => (gt() ? (put(gt(), 'sp', s.value), (cfg.sp = s.value), save(), later(gt(), () => rebuild(gt()))) : ((cfg.sp = s.value), save())) }, SPECIES_LIST.map(n => mk('option', { value: n, textContent: n })));
 s.value = gt() ? gt().userData.p.sk.g.sp : cfg.sp;
 return [
  s,
  mk('button', { textContent: 'Tree settings…', title: 'Age, crown, branch density, snow, leaves', onclick: () => tdCard({ o: gt(), change: rebuild, go: () => {}, cancel: () => {} }) }),
  mk('span', { className: 'dim', textContent: gt() ? 'Drag from the tree for limbs' : 'Drag from the snow to draw a trunk', style: 'color:var(--dim);margin-left:8px' })
 ];
}

// ---- the layer's properties: lil-gui controllers on the same fields
export function tdPanel(gui, o, rebuild, more) {
 const p = o.userData.p;
 const g = p.sk.g;
 const re = () => later(o, () => rebuild(o));
 gui.add(g, 'sp', SPECIES_LIST).name('Species').onChange(v => (put(o, 'sp', v), re()));
 for (const [k, [name]] of Object.entries(LAB)) {
  const [a, b, st] = CFG_LIM[k];
  gui.add(k === 'snow' ? p : g, k, a, b, st).name(name).onChange(re);
 }
 gui.add(p, 'leaves').name('Leaves').onChange(re);
 gui.add(p, 'seed', 1, 999, 1).name('Seed').onChange(re);
 gui.add({ s: more }, 's').name('Draw more strokes');
}

// ---- build: strokes -> graph -> meshes on the layer
const host_ = {};
export function tdBuild(o, p, host) {
 Object.assign(host_, host);
 const sk = p.sk;
 const c = { ...sk.g, snow: p.snow ?? 0.5, seed: p.seed, leaves: !!p.leaves };
 const sp = SPECIES[cleanCfg(c).sp];
 const stroke = { pts: sk.S[0].P, strokes: sk.S.slice(1).map(s => ({ pts: s.P, pa: s.pa })) };
 const prev = o.userData.tdEv;
 const r = evalSketchTree(c, stroke, prev, undefined, p.gp);
 o.userData.tdEv = r;
 if (Object.keys(r.errors).length) console.warn('tree graph', r.errors);
 disposeTree(o);
 const T = sk.S[0].P.length ? [[0, 0, 1, 0, 0, 0, 0, 1, 1, 1]] : [];
 o.userData.T = T;
 o.userData.wp = p;
 if (!r.geometry) return (o.userData.W = []);
 const tex = sp.tex;
 const bt = scanBark(tex) || host.barkTex(tex);
 const bc = host.TEX.bark.map || scanBark(tex) ? null : new THREE.Color(/^(Aspen|Birch|Beech|Hornbeam)/.test(tex) ? (/^(As|Bi)/.test(tex) ? '#d9d5cc' : '#8c8a84') : p.bark);
 const bark = host.layerMat(o, 'bark', THREE.MeshStandardMaterial, {
  userData: { layer: 1 },
  vertexColors: true,
  roughness: 0.95,
  map: bt.c,
  normalMap: bt.n,
  normalScale: new THREE.Vector2(bt.s, bt.s),
  ...(bt.a && { aoMap: bt.a, roughnessMap: bt.a, roughness: 1 }),
  ...host.TEX.bark
 });
 ['map', 'normalMap', 'roughnessMap'].forEach(ch => host.TEX.bark[ch]?.repeat.set(2, 1.5));
 const con = sp.fam === 'conifer';
 const nt = con ? needleTex() : null;
 const tw = con ? null : host.twigTex(tex);
 const card = (name, map, nor) =>
  host.layerMat(o, name, THREE.MeshPhysicalMaterial, {
   userData: { leaf: con, layer: 1 },
   color: p.leaf,
   map,
   ...(nor && { normalMap: nor, normalScale: new THREE.Vector2(0.8, 0.8) }),
   alphaTest: con ? 0.35 : 0.5,
   side: THREE.DoubleSide,
   roughness: 0.85,
   vertexColors: true,
   sheen: con ? 0 : 0.4,
   sheenRoughness: 0.6,
   sheenColor: '#8a9a5c'
  });
 const mats = { bark, needles: con ? card('tdN', nt, nt.userData.nor) : null, leaves: con ? null : card('tdL', tw?.map ?? null, tw?.normalMap) };
 const bb = applyTree(o, r.geometry, { mats, bc, snow: p.snow ?? 0.5, leaves: !!p.leaves });
 o.updateMatrixWorld(true);
 const w = new THREE.Vector3().setFromMatrixPosition(o.matrixWorld);
 o.userData.W = [[w.x, w.z, bb ? Math.max(bb.max.x, -bb.min.x, bb.max.z, -bb.min.z) : 1, bb ? bb.max.y : 1]];
 o.userData.tdMs = r.ms;
}
export { DEF_CFG };
