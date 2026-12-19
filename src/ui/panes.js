// Viewport panes: 1-4 views over the one canvas (one WebGPU renderer; main.js draws each pane through viewport + scissor).
// A layout = { s: split, x, y: divider positions (0-1), p: [{ c: camera '3d' | 'top' | 'cam', sh: shading 'ed' | 'live' | 'render' }], f: focused pane }.
// Render (the path tracer) looks through the render camera and runs in one pane at most.
export const SPL = { 1: 1, h2: 2, v2: 2, h3: 3, q4: 4 },
 SPLN = { 1: 'One view', h2: 'Side by side', v2: 'Stacked', h3: 'Three views', q4: 'Four views' },
 CAMN = { '3d': '3D', top: 'Top', cam: 'Camera' },
 SHN = { ed: 'Editor', live: 'Live', render: 'Render' };
const DEF = [
 { c: 'cam', sh: 'ed' },
 { c: '3d', sh: 'ed' },
 { c: 'top', sh: 'ed' },
 { c: '3d', sh: 'ed' }
];
const cl = v => Math.min(0.85, Math.max(0.15, +v || 0.5));
export const nPanes = P => SPL[P.s];
export function normPanes(P) {
 const s = SPL[P?.s] ? P.s : '1',
  n = SPL[s],
  p = (Array.isArray(P?.p) ? P.p : []).slice(0, 4).map(q => ({ c: CAMN[q?.c] ? q.c : '3d', sh: SHN[q?.sh] ? q.sh : 'ed', ...(q?.lv && { lv: 1 }) }));
 while (p.length < n) p.push({ ...DEF[p.length] });
 let r = false;
 p.forEach((q, i) => {
  if (q.sh === 'live' && q.c === 'top') (q.sh = 'ed'), (q.lv = 1); /* the Live pipeline is perspective only: lv remembers Live for when the pane turns 3D / Camera again (main.js setPanes) */
  if (q.sh !== 'render') return;
  if (r || i >= n) q.sh = 'ed';
  else (q.c = 'cam'), (r = true);
 });
 return { s, x: cl(P?.x), y: cl(P?.y), p, f: Math.min(n - 1, Math.max(0, P?.f | 0)) };
}
// the old single `view` values (keys 1/2/3/0, View menu, older saves): one pane, or 'split' = top view beside the camera
export function fromView(v, P) {
 const sh = P?.p?.find(q => q.sh === 'render') ? 'render' : P?.p?.slice(0, SPL[P.s]).some(q => q.sh === 'live') ? 'live' : 'ed';
 if (v === 'split') return normPanes({ s: 'h2', x: 0.5, p: [{ c: 'top', sh: 'ed' }, { c: 'cam', sh }], f: 0 });
 return normPanes({ s: '1', p: [{ c: CAMN[v] ? v : 'cam', sh: v === 'cam' || !v ? sh : 'ed' }] });
}
// cell rects [x, y, w, h] in canvas px, and the dividers [axis, x, y, w, h]
export function cells(P, W, H, g = 6) {
 const X = Math.round((W - g) * P.x),
  Y = Math.round((H - g) * P.y),
  x2 = X + g,
  y2 = Y + g;
 const C = {
  1: [[0, 0, W, H]],
  h2: [[0, 0, X, H], [x2, 0, W - x2, H]],
  v2: [[0, 0, W, Y], [0, y2, W, H - y2]],
  h3: [[0, 0, X, H], [x2, 0, W - x2, Y], [x2, y2, W - x2, H - y2]],
  q4: [[0, 0, X, Y], [x2, 0, W - x2, Y], [0, y2, X, H - y2], [x2, y2, W - x2, H - y2]]
 }[P.s];
 const D = { 1: [], h2: [['x', X, 0, g, H]], v2: [['y', 0, Y, W, g]], h3: [['x', X, 0, g, H], ['y', x2, Y, W - x2, g]], q4: [['x', X, 0, g, H], ['y', 0, Y, W, g]] }[P.s];
 return { C: C.map(r => r.map((v, j) => (j > 1 ? Math.max(1, v | 0) : v | 0))), D };
}
// the largest rect of aspect a inside r, centred (the camera frame inside its pane)
export const fit = (r, a) => {
 const w = Math.max(1, Math.floor(Math.min(r[2], r[3] * a))),
  h = Math.max(1, Math.min(r[3], Math.floor(w / a)));
 return [r[0] + ((r[2] - w) >> 1), r[1] + ((r[3] - h) >> 1), w, h];
};
const box = (el, r) => Object.assign(el.style, { left: r[0] + 'px', top: r[1] + 'px', width: r[2] + 'px', height: r[3] + 'px' });
// pane chrome over the canvas: a compact header per pane (camera and shading menus), the focus frame, the draggable dividers
// on: { menu(i, kind, x, y), drag(e, axis), note(i) -> badge text or '' }
export function chrome(host, C, D, P, on) {
 host.replaceChildren();
 const multi = C.length > 1;
 C.forEach((c, i) => {
  const q = P.p[i],
   fr = document.createElement('div'),
   h = document.createElement('div'),
   nt = on.note?.(i);
  fr.className = 'pfr' + (multi && i === P.f ? ' on' : '');
  box(fr, c);
  h.className = 'phd';
  h.style.left = c[0] + 6 + 'px';
  h.style.top = c[1] + 6 + 'px';
  h.innerHTML = `<button data-k="c" title="Camera of this view (1 3D, 2 Top, 0 Camera over the view)">${CAMN[q.c]}<i>▾</i></button><button data-k="sh" class="sh-${q.sh}" title="Shading: Editor, Live (real-time) or Render (path traced, one view at a time)">${SHN[q.sh]}<i>▾</i></button>${nt ? `<em>${nt}</em>` : ''}`;
  h.onclick = e => {
   const b = e.target.closest('button');
   if (!b) return;
   const r = b.getBoundingClientRect();
   on.menu(i, b.dataset.k, r.left, r.bottom + 2);
  };
  h.oncontextmenu = e => {
   e.preventDefault();
   on.menu(i, 'all', e.clientX, e.clientY);
  };
  host.append(fr, h);
 });
 for (const [k, x, y, w, hh] of D) {
  const d = document.createElement('div');
  d.className = 'pdv ' + k;
  d.title = 'Drag to resize the views';
  box(d, [x, y, w, hh]);
  d.onpointerdown = e => on.drag(e, k, d);
  host.append(d);
 }
}
// the layout picker in the options bar: one button showing the current layout (the .on item main.js marks), its list opens on hover or click/tap
export function layoutMenu(dd = document.getElementById('paneDD')) {
 const cur = dd.firstElementChild,
  list = dd.lastElementChild,
  open = on => {
   dd.classList.toggle('open', on);
   if (!on) return;
   const r = cur.getBoundingClientRect();
   list.style.top = r.bottom + 'px';
   list.style.left = Math.min(r.left, innerWidth - list.offsetWidth - 4) + 'px';
  },
  sync = () => (cur.innerHTML = (list.querySelector('.on') ?? list.firstElementChild).querySelector('svg').outerHTML);
 dd.onpointerenter = e => e.pointerType === 'mouse' && open(true);
 dd.onpointerleave = e => e.pointerType === 'mouse' && open(false);
 cur.onclick = e => open(e.pointerType === 'mouse' || !dd.classList.contains('open'));
 list.addEventListener('click', () => open(false));
 addEventListener('pointerdown', e => !dd.contains(e.target) && open(false), true);
 new MutationObserver(sync).observe(list, { subtree: true, attributes: true, attributeFilter: ['class'] });
 sync();
}
