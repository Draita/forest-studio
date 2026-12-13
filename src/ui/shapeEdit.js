/*
 * shapeEdit.js - Shape mode for a focused tree: draw the crown, the average branch and range rules instead of moving sliders.
 *
 * shapeMode.enter(api) / .exit() / .on / .key(e) -> handled   (main.js wires it: Ctrl+Tab on a focused tree, the Shape button)
 * api: { THREE, parent (Object3D for the overlay), dom (element the panel floats in), name, N (trees sharing the settings),
 *        base [x,y,z] world foot of the tree, h world height, r world crown radius, sY world m per tree metre, turn (rad, tree + layer yaw),
 *        sun () -> world compass deg | null, sil / br: group node ids (tree.silhouette, the level-1 tree.branchLevel),
 *        get(node, key) -> value, set(node, key, value, final)   final = drag released: full regrow + one undo step,
 *        redraw() wakes the on-demand render, unique() -> api | null   (Make unique: this tree gets its own settings), view('side'|'top'|'free'), exit() }
 * Tools: 1 Crown (side profile + seen from above), 2 Branch curve (one average limb from the side), 3 Select branches (height band / compass wedge -> rule).
 * Stored on the group nodes: silhouette.profile / .crownBase / .crownTop / .top, branchLevel.bend / .bendK / .rules (lib/curves.js reads them).
 * Heights in rules are tree metres (world / sY), directions the tree's own compass (world + turn); the panel shows world metres and degrees.
 * Colours: green crown, brown branch curve, orange selection and rules, blue compass.
 */
const NS = 'http://www.w3.org/2000/svg';
const C = { crown: '#66bb6a', bend: '#bc8f6f', sel: '#ff9800', dir: '#64b5f6', txt: '#ddd' };
const D2R = Math.PI / 180;
const cl = (v, a, b) => Math.min(b, Math.max(a, v));
const f1 = v => (+v).toFixed(1);
const wrap = d => ((d % 360) + 360) % 360;
const lerpPts = (pts, x) => {
 if (!pts?.length) return 0.5;
 if (x <= pts[0][0]) return pts[0][1];
 for (let k = 1; k < pts.length; k++) if (x <= pts[k][0]) { const [x0, y0] = pts[k - 1], [x1, y1] = pts[k]; return y0 + (y1 - y0) * (x1 === x0 ? 0 : (x - x0) / (x1 - x0)); }
 return pts[pts.length - 1][1];
};
const CROWN = {
 Cone: [[0, 1], [0.25, 0.76], [0.5, 0.52], [0.75, 0.27], [1, 0.03]],
 Column: [[0, 0.55], [0.25, 0.6], [0.5, 0.58], [0.75, 0.5], [1, 0.12]],
 Round: [[0, 0.45], [0.25, 0.85], [0.5, 1], [0.75, 0.8], [1, 0.2]],
 Umbrella: [[0, 0.2], [0.25, 0.35], [0.5, 0.6], [0.75, 1], [1, 0.75]],
 Weeping: [[0, 1], [0.25, 0.9], [0.5, 0.7], [0.75, 0.45], [1, 0.1]]
};
const BEND = {
 Droop: [[0, 0.5], [0.25, 0.5], [0.5, 0.45], [0.75, 0.36], [1, 0.25]],
 Level: [[0, 0.5], [0.25, 0.5], [0.5, 0.5], [0.75, 0.5], [1, 0.5]],
 Rise: [[0, 0.5], [0.25, 0.56], [0.5, 0.62], [0.75, 0.68], [1, 0.74]],
 'Swoop up': [[0, 0.5], [0.25, 0.44], [0.5, 0.42], [0.75, 0.48], [1, 0.66]],
 Weeping: [[0, 0.5], [0.25, 0.54], [0.5, 0.46], [0.75, 0.3], [1, 0.08]]
};
const el = (tag, at = {}, kids = []) => {
 const e = tag.startsWith('svg:') ? document.createElementNS(NS, tag.slice(4)) : document.createElement(tag);
 for (const [k, v] of Object.entries(at)) k.startsWith('on') ? e.addEventListener(k.slice(2), v) : k === 'text' ? (e.textContent = v) : e.setAttribute(k, v);
 kids.forEach(c => c && e.append(c));
 return e;
};
const svgPt = (svg, e) => { const r = svg.getBoundingClientRect(), vb = svg.viewBox.baseVal; return [((e.clientX - r.left) / r.width) * vb.width, ((e.clientY - r.top) / r.height) * vb.height]; };
/* a draggable handle: drag(x, y, final) in svg units; double-click resets */
const handle = (svg, x, y, col, tip, drag, reset) => {
 const c = el('svg:circle', { cx: x, cy: y, r: 5, fill: col, stroke: '#111', 'stroke-width': 1.2, tabindex: 0, class: 'sh-h' }, [el('svg:title', { text: tip })]);
 c.addEventListener('pointerdown', e => {
  e.preventDefault(); e.stopPropagation(); c.setPointerCapture(e.pointerId);
  const mv = ev => drag(...svgPt(svg, ev), false), up = ev => { c.removeEventListener('pointermove', mv); c.removeEventListener('pointerup', up); drag(...svgPt(svg, ev), true); };
  c.addEventListener('pointermove', mv); c.addEventListener('pointerup', up);
 });
 c.addEventListener('dblclick', e => (e.stopPropagation(), reset?.()));
 c.addEventListener('keydown', e => {
  const s = e.shiftKey ? 8 : 2, d = { ArrowUp: [0, -s], ArrowDown: [0, s], ArrowLeft: [-s, 0], ArrowRight: [s, 0] }[e.key];
  if (d) (e.preventDefault(), e.stopPropagation(), drag(x + d[0], y + d[1], true));
  if (e.key === 'Backspace' || e.key === 'Delete') (e.preventDefault(), e.stopPropagation(), reset?.());
 });
 return c;
};
const ruleName = (R, sY, turn) => {
 const fx = [R.lift ? `${R.lift > 0 ? '↑' : '↓'} ${Math.abs(R.lift)}°` : '', R.length != null && R.length !== 1 ? `× ${f1(R.length)} long` : '', R.density != null && R.density < 1 ? `${Math.round(R.density * 100)} % kept` : ''].filter(Boolean).join(' ') || 'no change';
 return R.by === 'dir' ? `${fx} · ${Math.round(wrap(R.from - turn / D2R))}–${Math.round(wrap(R.to - turn / D2R))}°` : `${fx} · ${f1(R.from * sY)}–${f1(R.to * sY)} m`;
};

export const shapeMode = { on: false, enter, exit, key };
let A = null, S = null; /* api, state */

function enter(api) {
 if (A) exit(true);
 A = api;
 shapeMode.on = true;
 S = { tool: S?.tool || 1, by: 'height', sel: null, edit: -1, fx: { lift: 20, length: 1, density: 1, soft: 0.5, strength: 1 } };
 const T = A.THREE;
 S.g = new T.Group();
 S.g.renderOrder = 999;
 A.parent.add(S.g);
 S.panel = el('div', { class: 'sh-panel' });
 S.panel.addEventListener('pointerdown', e => e.stopPropagation());
 S.panel.addEventListener('wheel', e => e.stopPropagation());
 A.dom.append(S.panel);
 /* every edit also regrows the sibling ghosts (once per frame) */
 const set0 = A.set;
 A.set = (...a) => (set0(...a), S.sib && sibs());
 if (!document.getElementById('sh-css')) document.head.append(el('style', { id: 'sh-css', text: CSS }));
 draw();
}
function exit(quiet) {
 if (!A) return;
 S.g.parent?.remove(S.g);
 S.g.traverse(o => (o.geometry?.dispose(), o.material?.dispose?.()));
 S.panel.remove();
 A.redraw?.();
 const a = A;
 A = null;
 shapeMode.on = false;
 quiet || a.exit?.();
}
function key(e) {
 if (!A || e.target.closest?.('input,textarea,select')) return false;
 if (S.typing) return true; /* a range drag takes the keys (marquee) */
 const k = e.key.toLowerCase();
 if (k === 'escape' || (k === 'tab' && e.ctrlKey)) return exit(), true;
 if (['1', '2', '3'].includes(k) && !e.ctrlKey && !e.altKey) return (S.tool = +k), autoView(), draw(), true;
 return false;
}
const autoView = () => A.view(S.tool === 3 && S.by === 'dir' ? 'top' : 'side');

/* ---------- values ---------- */
const prof = () => A.get(A.sil, 'profile')?.pts?.length ? A.get(A.sil, 'profile').pts : CROWN.Cone;
const topPts = () => A.get(A.sil, 'top')?.pts || [[0, 0.5], [1, 0.5]];
const bendPts = () => A.get(A.br, 'bend')?.pts || [];
const rules = () => A.get(A.br, 'rules')?.list || [];
const setRules = (list, final = true) => A.set(A.br, 'rules', { list }, final);
const cb = () => A.get(A.sil, 'crownBase') ?? 0.3, ct = () => A.get(A.sil, 'crownTop') ?? 0.97;

/* ---------- panel ---------- */
function draw() {
 const P = S.panel;
 P.replaceChildren();
 const btn = (t, tip, fn, on) => el('button', { type: 'button', title: tip, class: on ? 'on' : '', onclick: fn, text: t });
 P.append(
  el('div', { class: 'sh-hd' }, [
   el('b', { text: `Shape · ${A.name}` }),
   A.N > 1
    ? el('span', { class: 'sh-seg' }, [btn(`All ${A.N} trees`, 'Changes apply to every tree that shares these settings', () => {}, true), btn('This tree only', 'Make unique first: this tree gets its own settings', () => { const n = A.unique(); n && (Object.assign(A, n), draw()); })])
    : el('span', { class: 'sh-note', text: 'This tree only' }),
   A.siblings && btn('Show siblings', 'Ghost 3 other trees of this kind beside it, so a change holds across the variety', () => ((S.sib = !S.sib), sibs(), draw()), S.sib),
   el('span', { class: 'sh-seg' }, [btn('Side', 'Front view (1)', () => A.view('side')), btn('Top', 'Top view (7)', () => A.view('top')), btn('Free', 'Free 3D view', () => A.view('free'))]),
   btn('Done', 'Leave Shape mode (Esc)', () => exit())
  ]),
  el('div', { class: 'sh-tools' }, [btn('1 Crown', 'Crown outline from the side and from above', () => ((S.tool = 1), autoView(), draw()), S.tool === 1), btn('2 Branch curve', 'The average limb: drag it up and the branches go up', () => ((S.tool = 2), autoView(), draw()), S.tool === 2), btn('3 Select branches', 'Pick branches by height or compass direction, then adjust them', () => ((S.tool = 3), autoView(), draw()), S.tool === 3)])
 );
 P.append([crownTool, bendTool, selectTool][S.tool - 1]());
 P.append(stack());
 scene3d();
 A.redraw?.();
}

function crownTool() {
 const W = 220, H = 150, cx = 70, y0 = 140, y1 = 10, R = 58;
 const svg = el('svg:svg', { viewBox: `0 0 ${W} ${H}`, width: W, height: H, class: 'sh-svg' });
 const pts = prof().map(p => [...p]), yOf = u => y0 + (y1 - y0) * (cb() + (ct() - cb()) * u);
 const outline = () => { const L = [], Rr = []; for (let k = 0; k <= 24; k++) { const u = k / 24, r = cl(lerpPts(pts, u), 0, 1.6) * R; L.push(`${f1(cx - r)},${f1(yOf(u))}`); Rr.unshift(`${f1(cx + r)},${f1(yOf(u))}`); } return L.concat(Rr).join(' '); };
 const poly = el('svg:polygon', { points: outline(), fill: C.crown, 'fill-opacity': 0.18, stroke: C.crown, 'stroke-width': 1.4 });
 const read = el('svg:text', { x: 4, y: 12, fill: C.txt, 'font-size': 9 });
 svg.append(el('svg:line', { x1: cx, y1: y0, x2: cx, y2: y1, stroke: '#8d6e63', 'stroke-width': 2 }), poly, read);
 const lineAt = (v, tip, setv) => {
  const y = y0 + (y1 - y0) * v, ln = el('svg:line', { x1: 0, y1: y, x2: 140, y2: y, stroke: '#aaa', 'stroke-dasharray': '3 3', 'stroke-width': 0.8 });
  svg.append(ln, handle(svg, 132, y, '#ccc', tip, (x, yy, fin) => { const v2 = cl((y0 - yy) / (y0 - y1), 0, 1); setv(v2, fin); read.textContent = `${tip}: ${f1(v2 * A.h)} m`; fin && draw(); }));
 };
 lineAt(cb(), 'Crown base', (v, fin) => A.set(A.sil, 'crownBase', cl(Math.min(v, ct() - 0.05), 0, 0.9), fin));
 lineAt(ct(), 'Crown top', (v, fin) => A.set(A.sil, 'crownTop', cl(Math.max(v, cb() + 0.05), 0.2, 1), fin));
 pts.forEach((p, k) => svg.append(handle(svg, cx + p[1] * R, yOf(p[0]), C.crown, 'Drag out = longer limbs at this height', (x, y, fin) => {
  p[1] = +cl((x - cx) / R, 0, 1.6).toFixed(3);
  poly.setAttribute('points', outline());
  read.textContent = `${f1((cb() + (ct() - cb()) * p[0]) * A.h)} m high · reaches ${f1(p[1] * A.r)} m`;
  A.set(A.sil, 'profile', { pts: pts.map(q => [...q]) }, fin);
  fin ? draw() : ghost();
 }, () => (A.set(A.sil, 'profile', { pts: CROWN.Cone }, true), draw()))));
 /* seen from above: 8 handles push the crown in or out in one direction (Alt = all around) */
 const tv = el('svg:svg', { viewBox: '0 0 150 150', width: 150, height: 150, class: 'sh-svg' }), c0 = 75, RT = 34;
 const tp = Array.from({ length: 8 }, (_, k) => lerpPts(topPts(), k / 8) * 2);
 const ring = el('svg:polygon', { fill: C.crown, 'fill-opacity': 0.18, stroke: C.crown, 'stroke-width': 1.4 });
 const toLocal = wdeg => wrap(wdeg + A.turn / D2R) / 360;
 const ringPts = () => Array.from({ length: 48 }, (_, k) => { const w = k * 7.5, v = interpTop(tp, toLocal(w)), r = RT * v; return `${f1(c0 + Math.sin(w * D2R) * r)},${f1(c0 - Math.cos(w * D2R) * r)}`; }).join(' ');
 ring.setAttribute('points', ringPts());
 tv.append(el('svg:circle', { cx: c0, cy: c0, r: RT * 2, fill: 'none', stroke: '#333' }), el('svg:circle', { cx: c0, cy: c0, r: RT, fill: 'none', stroke: '#444', 'stroke-dasharray': '2 3' }), ...compass(c0, 68), ring);
 const sun = A.sun?.();
 if (sun != null) tv.append(el('svg:text', { x: c0 + Math.sin(sun * D2R) * 62 - 5, y: c0 - Math.cos(sun * D2R) * 62 + 4, fill: '#ffd54f', 'font-size': 11, text: '☀' }));
 tp.forEach((v, k) => {
  const w = wrap(k * 45 - A.turn / D2R);
  tv.append(handle(tv, c0 + Math.sin(w * D2R) * RT * v, c0 - Math.cos(w * D2R) * RT * v, C.dir, `${Math.round(w)}°: drag out = reach further this way (Alt-drag: all around)`, (x, y, fin) => {
   const r = cl(Math.hypot(x - c0, y - c0) / RT, 0.2, 2);
   if (window.event?.altKey) tp.fill(r); else tp[k] = r;
   ring.setAttribute('points', ringPts());
   A.set(A.sil, 'top', { pts: [...tp.map((v2, j) => [j / 8, +(v2 / 2).toFixed(3)]), [1, +(tp[0] / 2).toFixed(3)]] }, fin);
   fin ? draw() : ghost();
  }, () => (A.set(A.sil, 'top', { pts: [[0, 0.5], [1, 0.5]] }, true), draw())));
 });
 const chips = el('div', { class: 'sh-chips' }, [...Object.keys(CROWN).map(n => el('button', { type: 'button', text: n, onclick: () => (A.set(A.sil, 'profile', { pts: CROWN[n] }, true), draw()) })), el('button', { type: 'button', text: 'Even all round', title: 'Reset the view from above', onclick: () => (A.set(A.sil, 'top', { pts: [[0, 0.5], [1, 0.5]] }, true), draw()) })]);
 return el('div', { class: 'sh-body' }, [el('div', { class: 'sh-row' }, [el('div', {}, [el('small', { text: 'From the side' }), svg]), el('div', {}, [el('small', { text: 'From above' }), tv])]), chips, el('p', { class: 'sh-hint', text: 'Drag the green dots. Double-click a dot to reset it; Tab + arrow keys nudge.' })]);
}
const interpTop = (tp, f) => { const g = wrap(f * 360) / 45, k = Math.floor(g) % 8; return tp[k] + (tp[(k + 1) % 8] - tp[k]) * (g - Math.floor(g)); };
const compass = (c, r) => ['N', 'E', 'S', 'W'].flatMap((t, k) => [el('svg:line', { x1: c + Math.sin(k * 90 * D2R) * (r - 6), y1: c - Math.cos(k * 90 * D2R) * (r - 6), x2: c + Math.sin(k * 90 * D2R) * r, y2: c - Math.cos(k * 90 * D2R) * r, stroke: C.dir }), el('svg:text', { x: c + Math.sin(k * 90 * D2R) * (r - 13) - 3, y: c - Math.cos(k * 90 * D2R) * (r - 13) + 3, fill: C.dir, 'font-size': 8, text: t })]);

function bendTool() {
 const W = 240, H = 140, x0 = 18, x1 = 228, ym = 70, sy = 120; /* y 0.5 = level; rise in limb lengths = (y - .5) * 2 */
 const svg = el('svg:svg', { viewBox: `0 0 ${W} ${H}`, width: W, height: H, class: 'sh-svg' });
 const cur = bendPts().length > 1 ? bendPts().map(p => [...p]) : BEND.Level.map(p => [...p]);
 const X = u => x0 + (x1 - x0) * u, Y = v => ym - (v - 0.5) * sy;
 const path = () => cur.map((p, k) => `${k ? 'L' : 'M'}${f1(X(p[0]))},${f1(Y(p[1]))}`).join(' ');
 const ln = el('svg:path', { d: path(), fill: 'none', stroke: C.bend, 'stroke-width': 2.5 });
 const read = el('svg:text', { x: 30, y: 12, fill: C.txt, 'font-size': 9 });
 svg.append(el('svg:rect', { x: 0, y: 0, width: W, height: H, fill: 'transparent' }), el('svg:line', { x1: x0, y1: ym, x2: x1, y2: ym, stroke: '#444', 'stroke-dasharray': '3 3' }), el('svg:line', { x1: x0, y1: 4, x2: x0, y2: H - 4, stroke: '#8d6e63', 'stroke-width': 3 }), el('svg:path', { d: path(), fill: 'none', stroke: C.bend, 'stroke-opacity': 0.3, 'stroke-width': 1.2 }), ln, read, el('svg:text', { x: x1 - 16, y: H - 4, fill: '#888', 'font-size': 8, text: 'tip' }));
 const put = fin => { ln.setAttribute('d', path()); A.set(A.br, 'bend', { pts: cur.map(p => [+p[0].toFixed(3), +p[1].toFixed(3)]) }, fin); fin && draw(); };
 cur.forEach((p, k) => svg.append(handle(svg, X(p[0]), Y(p[1]), C.bend, 'Drag up = the branches go up here', (x, y, fin) => {
  p[1] = cl(0.5 + (ym - y) / sy, 0, 1);
  if (k === 0) p[1] = 0.5;
  read.textContent = `${Math.round(p[0] * 100)} % along · ${p[1] >= 0.5 ? 'rises' : 'drops'} ${f1(Math.abs(p[1] - 0.5) * 2 * 100)} % of the limb length`;
  put(fin);
 }, () => ((p[1] = 0.5), put(true)))));
 /* freehand: drag over the panel, the stroke becomes the 5 points */
 svg.addEventListener('pointerdown', e => {
  if (e.target.classList.contains('sh-h')) return;
  const tr = [], pl = el('svg:polyline', { fill: 'none', stroke: C.bend, 'stroke-width': 1, 'stroke-dasharray': '2 2' });
  svg.append(pl); svg.setPointerCapture(e.pointerId);
  const mv = ev => { tr.push(svgPt(svg, ev)); pl.setAttribute('points', tr.map(q => q.join(',')).join(' ')); };
  const up = () => {
   svg.removeEventListener('pointermove', mv); svg.removeEventListener('pointerup', up);
   if (tr.length > 3) {
    const s = tr.map(([x, y]) => [cl((x - x0) / (x1 - x0), 0, 1), cl(0.5 + (ym - y) / sy, 0, 1)]).sort((a, b) => a[0] - b[0]);
    cur.forEach(p => (p[1] = p[0] === 0 ? 0.5 : lerpPts(s, p[0])));
    put(true);
   } else pl.remove();
  };
  svg.addEventListener('pointermove', mv); svg.addEventListener('pointerup', up);
 });
 const k = A.get(A.br, 'bendK') ?? 0.6;
 const sl = el('input', { type: 'range', min: 0, max: 1, step: 0.05, value: k, title: 'How hard the limbs follow the curve', onchange: e => A.set(A.br, 'bendK', +e.target.value, true) });
 return el('div', { class: 'sh-body' }, [
  el('small', { text: 'One average branch from the side: trunk on the left, tip on the right' }), svg,
  el('div', { class: 'sh-chips' }, [...Object.keys(BEND).map(n => el('button', { type: 'button', text: n, onclick: () => (A.set(A.br, 'bend', { pts: BEND[n] }, true), draw()) })), el('button', { type: 'button', text: 'Natural', title: 'Back to gravity and tip upturn', onclick: () => (A.set(A.br, 'bend', { pts: [] }, true), draw()) })]),
  el('label', { class: 'sh-sl' }, ['Follow ', sl]),
  el('p', { class: 'sh-hint', text: bendPts().length > 1 ? 'Drag the brown dots or draw a new line over the panel.' : 'Natural sag now. Drag a dot or pick a preset to draw your own.' })
 ]);
}

function selectTool() {
 const by = S.by, sel = S.sel, fx = S.fx;
 const seg = el('span', { class: 'sh-seg' }, [['height', 'By height'], ['dir', 'By direction']].map(([v, t]) => el('button', { type: 'button', text: t, class: by === v ? 'on' : '', onclick: () => ((S.by = v), (S.sel = null), (S.edit = -1), autoView(), draw()) })));
 let pick;
 if (by === 'height') {
  const W = 70, H = 170, y0 = 160, y1 = 10, sv = el('svg:svg', { viewBox: `0 0 ${W} ${H}`, width: W, height: H, class: 'sh-svg sh-x' });
  const Y = m => y0 + (y1 - y0) * (m / A.h), M = y => cl(((y0 - y) / (y0 - y1)) * A.h, 0, A.h);
  sv.append(el('svg:line', { x1: 40, y1: y0, x2: 40, y2: y1, stroke: '#8d6e63', 'stroke-width': 3 }));
  for (let m = 0; m <= A.h; m++) sv.append(el('svg:line', { x1: m % 5 ? 34 : 28, y1: Y(m), x2: 40, y2: Y(m), stroke: '#777' }), ...(m % 5 ? [] : [el('svg:text', { x: 2, y: Y(m) + 3, fill: '#999', 'font-size': 8, text: `${m}` })]));
  const band = el('svg:rect', { x: 30, width: 36, fill: C.sel, 'fill-opacity': 0.35, stroke: C.sel });
  const show = (q = S.sel) => q ? (band.setAttribute('y', Y(Math.max(q[0], q[1]))), band.setAttribute('height', Math.abs(Y(q[0]) - Y(q[1])))) : band.setAttribute('height', 0);
  show(); sv.append(band);
  marquee(sv, (a, b, fin) => { const s = [+f1(M(a[1])), +f1(M(b[1]))].sort((p, q) => p - q); S.sel = s; fin ? draw() : (show(), selBand()); }, (v, fin) => typedSel(v, fin, show, q => q.map(x => cl(x, 0, A.h)).sort((p, q) => p - q)));
  pick = el('div', { class: 'sh-row' }, [sv, rangeInputs('m', 0.1)]);
 } else {
  const sv = el('svg:svg', { viewBox: '0 0 170 170', width: 170, height: 170, class: 'sh-svg sh-x' }), c = 85, R = 70;
  sv.append(el('svg:circle', { cx: c, cy: c, r: R, fill: 'none', stroke: C.dir, 'stroke-opacity': 0.5 }), ...compass(c, R));
  const sun = A.sun?.();
  if (sun != null) sv.append(el('svg:text', { x: c + Math.sin(sun * D2R) * (R + 8) - 5, y: c - Math.cos(sun * D2R) * (R + 8) + 4, fill: '#ffd54f', 'font-size': 11, text: '☀' }));
  const wedge = el('svg:path', { fill: C.sel, 'fill-opacity': 0.35, stroke: C.sel });
  const show = (q = S.sel) => { if (!q) return wedge.setAttribute('d', ''); const span = wrap(q[1] - q[0]), a0 = q[0] * D2R, a1 = (q[0] + span) * D2R; wedge.setAttribute('d', `M${c},${c} L${f1(c + Math.sin(a0) * R)},${f1(c - Math.cos(a0) * R)} A${R},${R} 0 ${span > 180 ? 1 : 0} 1 ${f1(c + Math.sin(a1) * R)},${f1(c - Math.cos(a1) * R)} Z`); };
  show(); sv.append(wedge);
  const ang = p => Math.round(wrap(Math.atan2(p[0] - c, -(p[1] - c)) / D2R));
  marquee(sv, (a, b, fin) => { S.sel = [ang(a), ang(b)]; fin ? draw() : (show(), selBand()); }, (v, fin) => typedSel(v, fin, show, q => q.map(wrap)));
  pick = el('div', { class: 'sh-row' }, [sv, rangeInputs('°', 1)]);
 }
 const num = (k, t, min, max, st, unit) => el('label', { class: 'sh-sl' }, [`${t} `, el('input', { type: 'range', min, max, step: st, value: fx[k], oninput: e => { fx[k] = +e.target.value; e.target.nextSibling.textContent = `${fx[k]}${unit}`; liveEdit(false); }, onchange: () => liveEdit(true) }), el('span', { text: `${fx[k]}${unit}` })]);
 const bar = sel
  ? el('div', { class: 'sh-ctx' }, [
     num('lift', 'Lift', -60, 60, 1, '°'), num('length', 'Length', 0.2, 2.5, 0.05, '×'), num('density', 'Density', 0, 1, 0.05, ''), num('soft', 'Soft edge', 0, by === 'dir' ? 60 : 3, by === 'dir' ? 1 : 0.1, by === 'dir' ? '°' : ' m'),
     S.edit < 0 ? el('button', { type: 'button', class: 'sh-add', text: 'Add adjustment', onclick: addRule }) : el('button', { type: 'button', text: 'Done editing', onclick: () => ((S.edit = -1), (S.sel = null), draw()) })
    ])
  : el('p', { class: 'sh-hint', text: by === 'height' ? 'Drag along the trunk to select a height band (type 1.1, Tab, 2.2 while dragging), or type the range.' : 'Drag around the compass to select a direction, or type the range.' });
 return el('div', { class: 'sh-body' }, [seg, pick, bar]);
}
function rangeInputs(unit, st) {
 const v = S.sel || ['', ''];
 const inp = i => el('input', { type: 'number', step: st, value: v[i], onchange: e => { S.sel = [...(S.sel || [0, 0])]; S.sel[i] = +e.target.value; S.by === 'dir' && (S.sel[i] = wrap(S.sel[i])); liveEdit(true); draw(); } });
 return el('div', { class: 'sh-rng' }, [el('label', {}, ['From ', inp(0), ` ${unit}`]), el('label', {}, ['To ', inp(1), ` ${unit}`])]);
}
/* drag a range; while dragging, type the exact values (Blender): 1.1, Tab, 2.2, Enter (Esc drops the typing) */
function marquee(sv, cb2, typed) {
 sv.addEventListener('pointerdown', e => {
  if (e.target.classList.contains('sh-h')) return;
  const a = svgPt(sv, e), T = { i: 0, b: ['', ''] }, tx = el('svg:text', { x: 4, y: 12, fill: '#fff', 'font-size': 10 });
  sv.setPointerCapture(e.pointerId);
  S.typing = true;
  const vals = () => T.b.map((v, i) => (v === '' || v === '-' ? null : +v)), on = () => T.b.some(v => v !== '');
  const kd = ev => {
   if (!A) return removeEventListener('keydown', kd, true); /* Shape mode closed mid-drag */
   const k = ev.key;
   if (/^[0-9.\-]$/.test(k)) T.b[T.i] += k;
   else if (k === 'Backspace') T.b[T.i] = T.b[T.i].slice(0, -1);
   else if (k === 'Tab') T.i = 1 - T.i;
   else if (k === 'Escape') T.b = ['', ''];
   else if (k === 'Enter') return ev.preventDefault(), ev.stopImmediatePropagation(), end(null, true);
   else return;
   ev.preventDefault(); ev.stopImmediatePropagation(); /* main.js keys share window (Tab = focus a tree) */
   tx.textContent = on() ? T.b.map((v, i) => (i === T.i ? `[${v || '…'}]` : v || '…')).join(' – ') : '';
   on() ? typed(vals(), false) : null;
  };
  const mv = ev => !on() && cb2(a, svgPt(sv, ev), false),
   end = (ev, fin) => { S.typing = false; sv.removeEventListener('pointermove', mv); sv.removeEventListener('pointerup', up); removeEventListener('keydown', kd, true); tx.remove(); on() ? typed(vals(), fin) : ev && cb2(a, svgPt(sv, ev), fin); },
   up = ev => end(ev, true);
  sv.append(tx);
  addEventListener('keydown', kd, true);
  sv.addEventListener('pointermove', mv); sv.addEventListener('pointerup', up);
 });
}
/* typed values: a missing one keeps the current end */
const typedSel = (v, fin, show, f) => { const c = S.sel || [0, 0]; S.sel = f([v[0] ?? c[0], v[1] ?? c[1]]); fin ? draw() : (show(), selBand()); };
/* the selection as a rule in the tree's own units */
const toRule = () => {
 const [a, b] = S.sel, fx = S.fx;
 return S.by === 'dir'
  ? { on: true, by: 'dir', from: Math.round(wrap(a + A.turn / D2R)), to: Math.round(wrap(b + A.turn / D2R)), soft: fx.soft, lift: fx.lift, length: fx.length, density: fx.density, strength: fx.strength }
  : { on: true, by: 'height', from: +(Math.min(a, b) / A.sY).toFixed(2), to: +(Math.max(a, b) / A.sY).toFixed(2), soft: +(fx.soft / A.sY).toFixed(2), lift: fx.lift, length: fx.length, density: fx.density, strength: fx.strength };
};
function addRule() {
 if (!S.sel) return;
 const L = rules().slice();
 L.push(toRule());
 S.edit = L.length - 1;
 setRules(L);
 draw();
}
/* a rule being edited follows the bar live */
function liveEdit(fin) {
 if (S.edit < 0 || !S.sel) return;
 const L = rules().slice(), R = L[S.edit];
 if (!R) return;
 L[S.edit] = { ...toRule(), on: R.on, name: R.name, strength: R.strength ?? 1 };
 setRules(L, fin);
 fin && draw();
}
function stack() {
 const L = rules(), box = el('div', { class: 'sh-stack' }, [el('small', { text: 'Adjustments' })]);
 if (!L.length) return box.append(el('p', { class: 'sh-hint', text: 'Select branches by height or direction (3), then Add adjustment.' })), box;
 L.forEach((R, k) => {
  const set = (o, fin = true) => { const M = L.slice(); M[k] = { ...R, ...o }; setRules(M, fin); };
  box.append(el('div', { class: 'sh-rule' + (k === S.edit ? ' on' : '') }, [
   el('button', { type: 'button', title: R.on === false ? 'Show' : 'Hide', text: R.on === false ? '◌' : '👁', onclick: () => (set({ on: R.on === false }), draw()) }),
   el('span', { class: 'sh-rn', title: 'Click to edit', text: R.name || ruleName(R, A.sY, A.turn), onclick: () => {
    S.tool = 3; S.by = R.by; S.edit = k;
    S.sel = R.by === 'dir' ? [wrap(R.from - A.turn / D2R), wrap(R.to - A.turn / D2R)] : [+(R.from * A.sY).toFixed(1), +(R.to * A.sY).toFixed(1)];
    Object.assign(S.fx, { lift: R.lift ?? 0, length: R.length ?? 1, density: R.density ?? 1, soft: R.by === 'dir' ? R.soft ?? 0 : +((R.soft ?? 0) * A.sY).toFixed(1), strength: R.strength ?? 1 });
    autoView(); draw();
   } }),
   el('input', { type: 'range', min: 0, max: 1, step: 0.05, value: R.strength ?? 1, title: 'Strength', onchange: e => set({ strength: +e.target.value }) }),
   el('button', { type: 'button', title: 'Move up', text: '▲', disabled: !k || null, onclick: () => { const M = L.slice(); [M[k - 1], M[k]] = [M[k], M[k - 1]]; setRules(M); draw(); } }),
   el('button', { type: 'button', title: 'Rename', text: '✎', onclick: () => { const n = prompt('Name', R.name || ruleName(R, A.sY, A.turn)); n != null && (set({ name: n || undefined }), draw()); } }),
   el('button', { type: 'button', title: 'Duplicate', text: '⧉', onclick: () => (setRules([...L.slice(0, k + 1), { ...R }, ...L.slice(k + 1)]), draw()) }),
   el('button', { type: 'button', title: 'Delete', text: '✕', onclick: () => ((S.edit = -1), setRules(L.filter((_, j) => j !== k)), draw()) })
  ]));
 });
 return box;
}

/* ---------- 3D overlay: ruler, compass, crown ghost, selection ---------- */
function scene3d() {
 const T = A.THREE, g = S.g;
 g.traverse(o => (o.geometry?.dispose(), o.material?.dispose?.()));
 g.clear();
 const [bx, by, bz] = A.base, mat = (c, o = 1) => new T.LineBasicMaterial({ color: c, transparent: true, opacity: o, depthTest: false, fog: false, toneMapped: false });
 const segs = (P, c, o) => g.add(new T.LineSegments(new T.BufferGeometry().setFromPoints(P.map(p => new T.Vector3(...p))), mat(c, o)));
 /* height ruler beside the trunk */
 const rx = bx + Math.max(0.3, A.r * 0.12), R = [];
 R.push([rx, by, bz], [rx, by + A.h, bz]);
 for (let m = 0; m <= A.h; m++) R.push([rx, by + m, bz], [rx + (m % 5 ? 0.15 : 0.4), by + m, bz]);
 segs(R, '#ffffff', 0.7);
 /* compass ring on the ground */
 const rr = Math.max(2, A.r * 1.4), Cp = [];
 for (let k = 0; k < 64; k++) { const a = (k / 64) * 6.283, b = ((k + 1) / 64) * 6.283; Cp.push([bx + Math.sin(a) * rr, by + 0.05, bz - Math.cos(a) * rr], [bx + Math.sin(b) * rr, by + 0.05, bz - Math.cos(b) * rr]); }
 for (let k = 0; k < 36; k++) { const a = k * 10 * D2R, l = k % 9 ? 0.2 : 0.6; Cp.push([bx + Math.sin(a) * rr, by + 0.05, bz - Math.cos(a) * rr], [bx + Math.sin(a) * (rr + l), by + 0.05, bz - Math.cos(a) * (rr + l)]); }
 Cp.push([bx, by + 0.05, bz - rr - 0.6], [bx, by + 0.05, bz - rr - 1.6]); /* north */
 segs(Cp, C.dir, 0.8);
 const sun = A.sun?.();
 if (sun != null) segs([[bx + Math.sin(sun * D2R) * rr, by + 0.05, bz - Math.cos(sun * D2R) * rr], [bx + Math.sin(sun * D2R) * (rr + 1.5), by + 0.05, bz - Math.cos(sun * D2R) * (rr + 1.5)]], '#ffd54f', 1);
 ghost();
 selBand();
}
/* the sibling ghosts (main.js siblings(): 3 other shapes as pale limbs), regrown at most once per frame */
function sibs() {
 if (!A || S.sbr) return;
 S.sbr = requestAnimationFrame(() => {
  S.sbr = 0;
  if (!A) return;
  const old = S.g.getObjectByName('sibs');
  old && (S.g.remove(old), old.traverse(o => (o.geometry?.dispose(), o.material?.dispose?.())));
  const g = S.sib && A.siblings?.();
  g && ((g.name = 'sibs'), S.g.add(g));
  A.redraw?.();
 });
}
/* the crown as a green wire: rings up the crown, the profile x the view from above */
function ghost() {
 if (!A) return;
 const T = A.THREE, old = S.g.getObjectByName('ghost');
 old && (S.g.remove(old), old.geometry.dispose(), old.material.dispose());
 if (S.tool !== 1) return;
 const [bx, by, bz] = A.base, pts = prof(), mx = Math.max(...pts.map(p => p[1]), 0.01), tp = Array.from({ length: 8 }, (_, k) => lerpPts(topPts(), k / 8) * 2), P = [];
 const at = (u, w) => { const r = (A.r * lerpPts(pts, u)) / mx * interpTop(tp, wrap(w + A.turn / D2R) / 360), y = by + A.h * (cb() + (ct() - cb()) * u); return [bx + Math.sin(w * D2R) * r, y, bz - Math.cos(w * D2R) * r]; };
 for (let i = 0; i <= 8; i++) for (let k = 0; k < 32; k++) P.push(at(i / 8, k * 11.25), at(i / 8, (k + 1) * 11.25));
 for (let k = 0; k < 8; k++) for (let i = 0; i < 16; i++) P.push(at(i / 16, k * 45), at((i + 1) / 16, k * 45));
 const ln = new T.LineSegments(new T.BufferGeometry().setFromPoints(P.map(p => new T.Vector3(...p))), new T.LineBasicMaterial({ color: C.crown, transparent: true, opacity: 0.55, depthTest: false, fog: false, toneMapped: false }));
 ln.name = 'ghost';
 S.g.add(ln);
 A.redraw?.();
}
/* the selection (or the rule being edited) as an orange band on the trunk or a wedge on the ground */
function selBand() {
 if (!A) return;
 const T = A.THREE;
 S.g.children.filter(o => o.name === 'sel').forEach(o => (S.g.remove(o), o.geometry.dispose(), o.material.dispose()));
 if (S.tool !== 3 || !S.sel) return;
 const [bx, by, bz] = A.base, r = A.r * 1.15, m = new T.MeshBasicMaterial({ color: C.sel, transparent: true, opacity: 0.22, side: T.DoubleSide, depthWrite: false, depthTest: false, fog: false, toneMapped: false });
 let geo;
 if (S.by === 'height') {
  const [a, b] = [Math.min(...S.sel), Math.max(...S.sel)];
  geo = new T.CylinderGeometry(r, r, Math.max(0.05, b - a), 48, 1, true).translate(bx, by + (a + b) / 2, bz);
 } else {
  const span = wrap(S.sel[1] - S.sel[0]) || 360;
  /* three's phi runs from +x toward -z... use thetaStart so the wedge matches compass degrees (0 = -z, 90 = +x) */
  geo = new T.CylinderGeometry(r, r, A.h, 32, 1, true, Math.PI - S.sel[0] * D2R - span * D2R, span * D2R).translate(bx, by + A.h / 2, bz);
  /* the same wedge flat on the ground, so it reads from above (circle t = 90° - compass) */
  const fl = new T.Mesh(new T.CircleGeometry(Math.max(2, A.r * 1.4), 32, Math.PI / 2 - (S.sel[0] + span) * D2R, span * D2R).rotateX(-Math.PI / 2).translate(bx, by + 0.06, bz), m.clone());
  fl.name = 'sel';
  fl.renderOrder = 998;
  S.g.add(fl);
 }
 const me = new T.Mesh(geo, m);
 me.name = 'sel';
 me.renderOrder = 998;
 S.g.add(me);
 A.redraw?.();
}

const CSS = `
.sh-panel{position:absolute;top:44px;right:12px;z-index:30;width:420px;max-height:calc(100% - 60px);overflow:auto;background:#232527ee;border:1px solid #3a3d40;border-radius:6px;color:#ddd;font:12px system-ui,sans-serif;box-shadow:0 6px 24px #0008}
.sh-hd{display:flex;flex-wrap:wrap;gap:6px;align-items:center;padding:6px 8px;background:#2c2f32;border-bottom:1px solid #3a3d40}
.sh-hd b{flex:1 1 100%;font-size:12px}
.sh-panel button{background:#33373a;border:1px solid #474b4f;color:#ddd;border-radius:4px;padding:2px 7px;font:inherit;cursor:pointer}
.sh-panel button.on{background:#3d5a80;border-color:#5b8bd0}
.sh-panel button:hover{border-color:#777}
.sh-seg{display:inline-flex;gap:0}.sh-seg button{border-radius:0}.sh-seg button:first-child{border-radius:4px 0 0 4px}.sh-seg button:last-child{border-radius:0 4px 4px 0}
.sh-note{opacity:.7}
.sh-tools{display:flex;gap:4px;padding:6px 8px}
.sh-body{padding:4px 8px 8px}
.sh-row{display:flex;gap:10px;align-items:flex-start}
.sh-svg{display:block;background:#1b1d1f;border-radius:4px;touch-action:none}.sh-x{cursor:crosshair}
.sh-h{cursor:grab}.sh-h:focus{outline:none;stroke:#fff;stroke-width:2}
.sh-chips{display:flex;flex-wrap:wrap;gap:4px;margin-top:6px}
.sh-hint{margin:6px 0 0;opacity:.6;font-size:11px}
.sh-sl{display:flex;align-items:center;gap:6px;margin-top:4px}.sh-sl input{flex:1}.sh-sl span{width:44px;text-align:right}
.sh-rng{display:flex;flex-direction:column;gap:6px;margin-top:20px}.sh-rng input{width:64px}
.sh-ctx{margin-top:6px;padding:6px;border:1px solid #ff980066;border-radius:4px;background:#ff98000d}
.sh-add{margin-top:6px;background:#a65f00!important;border-color:#ff9800!important}
.sh-stack{padding:6px 8px 8px;border-top:1px solid #3a3d40}
.sh-rule{display:flex;gap:4px;align-items:center;padding:3px;border-radius:4px}.sh-rule.on{background:#ff980022}
.sh-rule .sh-rn{flex:1;cursor:pointer;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.sh-rule input{width:60px}
.sh-rule button{padding:0 4px}
`;
