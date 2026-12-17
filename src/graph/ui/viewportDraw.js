// Viewport overlay for the node widgets: 'fs-graph-stroke' (StrokeDraw) draws strokes on the terrain, 'fs-graph-paint' (PaintMask) hands the existing brush tool to a paint node.
// Every finished stroke is ONE undoable store command (setParam), so Ctrl+Z in the graph panel undoes it.
// stroke value { pts:[[x,y,z]..], strokes:[{ pts, erase? }], o:[x,y,z] }: first stroke = pts, the rest = strokes (tree.sketchSkeleton and field.paintMask read this); a Path param is a plain [[x,z]..].
// tree.* nodes sketch on a vertical plane facing the camera, points are tree-local (relative to o, y up); every other node gets world points on the terrain.
import * as THREE from 'three/webgpu';
import { st, store, run } from './store.svelte.js';
import { nodeOf } from '../core/graph.js';
import { registry } from '../core/registry.js';

let H = null,
 draw = null,
 paint = null,
 hint = null,
 line = null,
 ghost = null;
const V = THREE.Vector3;
const live = () => H?.wake?.();
const clean = v => (Array.isArray(v) ? { pts: v.map(p => [p[0], 0, p[1]]), strokes: [] } : { ...v, pts: v?.pts ?? [], strokes: v?.strokes ?? [] });
const isPath = t => Array.isArray(registry.get(nodeOf(store.g, t.nodeId)?.type)?.params[t.param]?.default);
const isTree = t => registry.get(nodeOf(store.g, t.nodeId)?.type)?.domain === 'tree';
const valueOf = t => nodeOf(store.g, t.nodeId)?.params[t.param];

function say(msg) {
 if (!msg) return hint?.remove(), (hint = null);
 if (!hint) {
  hint = document.createElement('div');
  hint.style.cssText = 'position:fixed;z-index:70;left:50%;top:64px;transform:translateX(-50%);background:#232629ee;color:#dde;border:1px solid #26a69a;border-radius:6px;padding:5px 12px;font:12px "Segoe UI",system-ui,sans-serif;pointer-events:none';
  document.body.append(hint);
 }
 hint.textContent = msg;
}
const mkLine = (c, order) => {
 const l = new THREE.Line(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: c, depthTest: false, transparent: true, fog: false }));
 l.frustumCulled = false;
 l.renderOrder = order;
 l.raycast = () => {};
 H.scene.add(l);
 return l;
};
const setLine = (l, P) => {
 l.geometry.dispose();
 l.geometry = new THREE.BufferGeometry().setFromPoints(P.map(p => new V(...p)));
 live();
};
/* every stroke of the value as world points (tree strokes are local to o, shown from there) */
const worldOf = (v, tree) => [v.pts, ...v.strokes.map(s => s.pts)].filter(p => p.length).map(p => (tree && v.o ? p.map(q => [q[0] + v.o[0], q[1] + v.o[1], q[2] + v.o[2]]) : p.map(q => [q[0], H.Ht(q[0], q[2]) + 0.2, q[2]])));
const showAll = (extra = null) => {
 const t = draw || paint;
 if (!t) return;
 const v = clean(valueOf(t) ?? {}),
  tree = !!draw && isTree(draw),
  all = worldOf(v, tree);
 if (extra) all.push(extra);
 ghost ??= mkLine(0x7fd, 49);

 ghost.geometry.dispose();
 const seg = [];
 for (const s of all) {
  if (s.length === 1) seg.push(s[0], s[0]);
  for (let i = 1; i < s.length; i++) seg.push(s[i - 1], s[i]);
 }
 ghost.geometry = new THREE.BufferGeometry().setFromPoints(seg.map(p => new V(...p)));
 live();
};
function clear() {
 for (const l of [line, ghost]) l && (H.scene.remove(l), l.geometry.dispose(), l.material.dispose());
 line = ghost = null;
 draw = paint = null;
 say('');
 live();
}
// ---- the value written back as one undo step
function commit(t, stroke, o) {
 const cur = valueOf(t);
 let val;
 if (isPath(t)) val = stroke.map(p => [+p[0].toFixed(2), +p[2].toFixed(2)]);
 else {
  const v = clean(cur ?? {});
  const f = x => +x.toFixed(2);
  const pts = stroke.map(p => [f(p[0]), f(p[1]), f(p[2])]);
  if (!v.pts.length && !t.erase) val = { ...v, pts, ...(o && { o: o.map(f) }) };
  else val = { ...v, strokes: [...v.strokes, { pts, ...(t.erase && { erase: true }) }] };
  if (!val.strokes.length) delete val.strokes;
 }
 run({ op: 'setParam', id: t.nodeId, name: t.param, value: val }, false);
}
const undoLast = t => {
 const v = clean(valueOf(t) ?? {});
 if (isPath(t)) return run({ op: 'setParam', id: t.nodeId, name: t.param, value: [] }, false);
 const val = v.strokes.length ? { ...v, strokes: v.strokes.slice(0, -1) } : { ...v, pts: [] };
 run({ op: 'setParam', id: t.nodeId, name: t.param, value: val }, false);
};
// ---- stroke drawing: a capture listener on the window runs before the viewport's own tools and the orbit controls
let cur = null;
const spot = (e, plane) => {
 if (plane) {
  const r = H.rayOf(e);
  return r && r.intersectPlane(plane, new V()) ? r.intersectPlane(plane, new V()) : null;
 }
 return H.ground(e);
};
const planeAt = (e, o) => {
 const r = H.rayOf(e);
 if (!r) return null;
 const n = new V(-r.direction.x, 0, -r.direction.z);
 if (n.lengthSq() < 1e-6) n.set(0, 0, 1);
 return new THREE.Plane(n.normalize(), -n.dot(o));
};
function down(e) {
 if (!draw || e.button || !e.target.closest?.('.surf')) return;
 const g = H.ground(e);
 if (!g) return;
 e.stopPropagation();
 e.preventDefault();
 e.target.closest('.surf').setPointerCapture?.(e.pointerId);
 const tree = isTree(draw),
  v = clean(valueOf(draw) ?? {}),
  o = tree ? (v.o ? new V(...v.o) : g.clone()) : null;
 cur = { tree, o, plane: tree ? planeAt(e, o) : null, pts: [] };
 add(e);
}
function add(e) {
 if (!cur) return;
 const p = spot(e, cur.plane);
 if (!p) return;
 const q = cur.tree ? [p.x - cur.o.x, p.y - cur.o.y, p.z - cur.o.z] : [p.x, p.y, p.z],
  l = cur.pts.at(-1);
 if (l && Math.hypot(q[0] - l[0], q[1] - l[1], q[2] - l[2]) < (cur.tree ? 0.15 : 0.5)) return;
 cur.pts.push(q);
 const w = cur.tree ? cur.pts.map(a => [a[0] + cur.o.x, a[1] + cur.o.y, a[2] + cur.o.z]) : cur.pts.map(a => [a[0], H.Ht(a[0], a[2]) + 0.25, a[2]]);
 line ??= mkLine(0xffd54f, 50);
 setLine(line, w);
}
function move(e) {
 if (draw && cur && e.buttons & 1) {
  e.stopPropagation();
  add(e);
 }
}
function up(e) {
 if (!cur) return;
 e.stopPropagation();
 const c = cur;
 cur = null;
 if (line) (H.scene.remove(line), line.geometry.dispose(), line.material.dispose(), (line = null));
 if (c.pts.length >= (c.tree ? 2 : 1) && draw) {
  commit(draw, c.pts, c.tree ? [c.o.x, c.o.y, c.o.z] : null);
  showAll();
 }
}
// ---- the brush hooks (src/brushes.js): while a paint node is active brushAt / strokeEnd land here instead of building tree layers
let pcur = null;
export const gpActive = () => !!paint;
export function gpDab(v, erase, size) {
 if (!paint) return;
 const p = [v.x, H.Ht(v.x, v.z), v.z],
  r = size ?? 5;
 if (!pcur) pcur = { pts: [], erase };
 const l = pcur.pts.at(-1);
 if (l && Math.hypot(p[0] - l[0], p[2] - l[2]) < Math.max(0.3, r * 0.25)) return;
 pcur.pts.push(p);
 showAll(pcur.pts.map(a => [a[0], a[1] + 0.25, a[2]]));
}
export function gpEnd() {
 const c = pcur;
 pcur = null;
 if (!paint || !c?.pts.length) return;
 commit({ ...paint, erase: c.erase }, c.pts, null);
 showAll();
}
// ---- start / stop
function begin(t, kind) {
 const def = registry.get(nodeOf(store.g, t.nodeId)?.type);
 if (!def) return;
 clear();
 st.sel = [t.nodeId];
 if (kind === 'draw') {
  draw = t;
  say(`Drawing ${t.param} on ${def.title}: drag on the terrain · Backspace undoes the last stroke · Enter / Esc finishes`);
 } else {
  paint = t;
  const r = nodeOf(store.g, t.nodeId)?.params.radius;
  if (r) H.setBrushSize?.(r);
  H.startBrush?.('brush', true);
  say(`Painting ${def.title}: the brush paints into this mask · Alt-drag erases · Enter / Esc finishes`);
 }
 showAll();
}
function key(e) {
 const t = draw || paint;
 if (!t || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) return;
 if (e.key === 'Escape' || e.key === 'Enter') (e.preventDefault(), e.stopPropagation(), clear());
 else if (draw && e.key === 'Backspace') (e.preventDefault(), e.stopPropagation(), undoLast(draw), showAll());
}
// hooks = { root, scene, Ht, ground(e) -> Vector3 | null, rayOf(e) -> Ray | null, startBrush(name, fromGraph), setBrushSize(r), wake() }
export function initGraphDraw(hooks) {
 if (H) return;
 H = hooks;
 addEventListener('fs-graph-stroke', e => begin(e.detail, 'draw'));
 addEventListener('fs-graph-paint', e => begin(e.detail, 'paint'));
 addEventListener('fs-graph-end', clear);
 addEventListener('pointerdown', down, true);
 addEventListener('pointermove', move, true);
 addEventListener('pointerup', up, true);
 addEventListener('keydown', key, true);
}
/* the brush tool was switched by hand (brushes.js startBrush without fromGraph): leave paint mode */
export const gpRelease = () => paint && (pcur = null) === null && clear();
