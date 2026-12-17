// Breadcrumb strip over the viewport: Scene > layer · species (N trees) > Tree i, with prev / next tree and the Isolate toggle.
// main.js owns the state: it calls crumb.set(info) after every selection change; clicks come back through the cb object.
//   info = { name, preset?, N?, tree (-1 = whole layer), iso, multi (layers selected, > 1) } or null (hidden)
//   cb   = { home(), layer(), step(d), iso() }
let el = null,
 cb = {},
 last = null;
const b = (t, title, fn, cls = '') => {
 const x = document.createElement('button');
 x.type = 'button';
 x.textContent = t;
 x.title = title;
 x.className = cls;
 x.onclick = fn;
 return x;
};
const sep = () => Object.assign(document.createElement('i'), { textContent: '›' });
const txt = t => Object.assign(document.createElement('span'), { textContent: t });
function draw() {
 if (!el) return;
 const i = last;
 el.hidden = !i;
 if (!i) return;
 const kids = [b('Scene', 'Deselect (Ctrl+D)', () => cb.home?.(), 'cr-a')];
 if (i.multi > 1) kids.push(sep(), txt(`${i.multi} layers`));
 else {
  const lab = i.name + (i.preset ? ` · ${i.preset}` : '') + (i.N ? ` (${i.N} tree${i.N === 1 ? '' : 's'})` : '');
  kids.push(sep(), i.tree >= 0 ? b(lab, 'Back to the layer (Esc)', () => cb.layer?.(), 'cr-a') : txt(lab));
  if (i.tree >= 0)
   kids.push(
    sep(),
    txt(`Tree ${i.tree + 1}`),
    b('◀', 'Previous tree', () => cb.step?.(-1), 'cr-s'),
    b('▶', 'Next tree', () => cb.step?.(1), 'cr-s')
   );
 }
 const iso = b('Isolate', 'Show only the selection (/)  ·  view only, never saved', () => cb.iso?.(), 'cr-i');
 iso.classList.toggle('on', !!i.iso);
 el.replaceChildren(...kids, iso);
}
export const crumb = {
 mount(host, callbacks) {
  cb = callbacks;
  el = document.createElement('div');
  el.id = 'crumb';
  el.hidden = true;
  /* the strip sits over the viewport: its clicks must not reach the frame's pick / deselect handlers */
  ['pointerdown', 'pointerup', 'dblclick', 'contextmenu'].forEach(t => el.addEventListener(t, e => e.stopPropagation()));
  host.append(el);
  draw();
 },
 set(info) {
  last = info;
  draw();
 }
};
