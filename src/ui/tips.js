/* First-run tips card and searchable shortcut sheet. Hookup: see exports. Styles live under the `tips` block at the end of style.css. */
const KEY = 'fs.tips',
 STEPS = [
  ['Move around', 'Left-drag moves the view, right-drag (or middle-drag) rotates it, the wheel zooms. F frames what you selected.'],
  ['Select', 'Click selects a layer. Double-click a tree to focus it; Esc goes back.'],
  ['Edit', 'Properties on the right edits what you selected. Ctrl+Z undoes anything.'],
  ['Render', 'Render with F12 or the Render button.']
 ],
 SHORTCUTS = [
  ['View (like Blender)', [
   ['Move / rotate / zoom the view', 'Left-drag · Right- or middle-drag · Wheel'],
   ['Fly (right mouse held)', 'W A S D Q E'],
   ['Front / side / top view', 'Numpad 1 / 3 / 7 (Ctrl = opposite)'],
   ['3D / Top / Split / Camera', '1 / 2 / 3 / 0'],
   ['Frame selected', 'F · Numpad .'],
   ['Cycle screen modes', 'Shift+F (F with nothing selected)'],
   ['Focus a tree / back to its layer', 'Tab'],
   ['Hide all panels', 'Ctrl+Tab · Shift+Tab'],
   ['Elevation contours', 'Alt+C'],
   ['Zoom camera focal / render zoom', 'Ctrl+= · Ctrl+- · Ctrl+0'],
   ['Recall saved view', 'Alt+1 … Alt+9']
  ]],
  ['Selection & layers (like Photoshop)', [
   ['Select layer', 'Click'],
   ['Multi-select', 'Shift-click'],
   ['Select all', 'Ctrl+A'],
   ['Deselect', 'Ctrl+D · Esc'],
   ['Hide selected', 'H'],
   ['Hide others', 'Shift+H'],
   ['Show all', 'Alt+H'],
   ['Isolate', '/ · Numpad /'],
   ['Duplicate', 'Shift+D · Ctrl+J'],
   ['Delete', 'Del · X · Backspace'],
   ['Ungroup trees', 'Ctrl+Shift+G'],
   ['Detach tree to its own layer', 'Ctrl+Shift+J'],
   ['Undo / redo', 'Ctrl+Z · Ctrl+Shift+Z · Ctrl+Y']
  ]],
  ['Tools', [
   ['Move', 'V'],
   ['Place', 'O'],
   ['People', 'Y'],
   ['Paint brush', 'B'],
   ['Erase', 'E'],
   ['Sculpt', 'U'],
   ['Lake', 'L'],
   ['Trail', 'P · T'],
   ['Focus pick', 'I'],
   ['Camera', 'C'],
   ['Sketch', 'M'],
   ['Move / rotate / scale gizmo', 'G · R · S'],
   ['Brush size / hardness', '[ ] · Shift+[ ]'],
   ['Rotate placement ghost', 'R (Place tool)'],
   ['Finish / undo point (drawing)', 'Enter · Backspace'],
   ['Toggle low quality', 'Shift+L']
  ]],
  ['Node graph', [
   ['Add node', 'Shift+A'],
   ['Enter / leave group', 'Tab'],
   ['Group / ungroup', 'Ctrl+G · Ctrl+Alt+G'],
   ['Frame all', 'Home'],
   ['Tidy up the layout', 'T · right-click empty space'],
   ['Duplicate', 'Ctrl+D'],
   ['Hide node', 'H'],
   ['Brush / stroke the node', 'B'],
   ['Back to moving nodes', 'V'],
   ['Undo / redo', 'Ctrl+Z · Ctrl+Shift+Z']
  ]],
  ['File', [
   ['Save', 'Ctrl+S'],
   ['Save as file', 'Ctrl+Shift+S'],
   ['Open', 'Ctrl+O'],
   ['Home', 'Ctrl+Alt+S'],
   ['Render / back to editor', 'F12 · Ctrl+Enter'],
   ['Denoise now (Render)', 'N'],
   ['Stop / resume (Render)', 'Space']
  ]]
 ];
let card = null,
 sheet = null,
 off = null;
const el = (t, c, x) => {
  const e = document.createElement(t);
  if (c) e.className = c;
  if (x != null) e.textContent = x;
  return e;
 },
 grab = fn => {
  const h = e => e.key === 'Escape' && (e.preventDefault(), e.stopImmediatePropagation(), fn());
  addEventListener('keydown', h, true);
  return () => removeEventListener('keydown', h, true);
 },
 done = () => {
  try {
   localStorage.setItem(KEY, '1');
  } catch {}
 };
export function closeTips() {
 off?.();
 off = null;
 card?.remove();
 card = null;
}
export function showTips(force) {
 try {
  if (!force && localStorage.getItem(KEY)) return;
 } catch {}
 closeTips();
 let i = 0;
 card = el('div', 'tips-card');
 card.setAttribute('role', 'dialog');
 const t = el('b', 'tips-t'),
  n = el('span', 'tips-n'),
  p = el('p', 'tips-p'),
  row = el('div', 'tips-r'),
  skip = el('button', 'tips-skip', 'Skip'),
  back = el('button', null, 'Back'),
  next = el('button', 'on', 'Next'),
  end = () => (done(), closeTips()),
  draw = () => {
   t.textContent = STEPS[i][0];
   n.textContent = `${i + 1} / ${STEPS.length}`;
   p.textContent = STEPS[i][1];
   back.disabled = !i;
   next.textContent = i === STEPS.length - 1 ? 'Done' : 'Next';
  };
 skip.onclick = end;
 back.onclick = () => (i--, draw());
 next.onclick = () => (i === STEPS.length - 1 ? end() : (i++, draw()));
 row.append(skip, back, next);
 card.append(el('div', 'tips-h'), p, row);
 card.firstChild.append(t, n);
 draw();
 document.body.append(card);
 off = grab(end);
}
export const resetTips = () => {
 try {
  localStorage.removeItem(KEY);
 } catch {}
 showTips(true);
};
export function closeShortcuts() {
 sheet?.remove();
 sheet = null;
 off2?.();
 off2 = null;
}
let off2 = null;
export function showShortcuts() {
 if (sheet) return closeShortcuts();
 sheet = el('div', 'tips-modal');
 sheet.onmousedown = e => e.target === sheet && closeShortcuts();
 const box = el('div', 'tips-box'),
  head = el('div', 'tips-h'),
  q = el('input'),
  list = el('div', 'tips-list'),
  x = el('button', null, '×'),
  rows = [];
 q.type = 'search';
 q.placeholder = 'Search shortcuts…';
 x.onclick = closeShortcuts;
 head.append(el('b', 'tips-t', 'Keyboard shortcuts'), q, x);
 for (const [g, items] of SHORTCUTS) {
  const sec = el('section'),
   rs = items.map(([a, k]) => {
    const r = el('div', 'tips-row');
    r.append(el('span', null, a), el('kbd', null, k));
    r._s = `${a} ${k} ${g}`.toLowerCase();
    return r;
   });
  sec.append(el('h4', null, g), ...rs);
  rows.push([sec, rs]);
  list.append(sec);
 }
 q.oninput = () => {
  const f = q.value.trim().toLowerCase();
  for (const [s, rs] of rows) {
   let n = 0;
   for (const r of rs) n += (r.hidden = !r._s.includes(f)) ? 0 : 1;
   s.hidden = !n;
  }
 };
 box.append(head, list);
 sheet.append(box);
 document.body.append(sheet);
 q.focus();
 off2 = grab(closeShortcuts);
}
