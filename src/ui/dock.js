// Photoshop-style bottom dock (render bar + timeline). Docked: drag the top edge to resize. A [data-grip] bar drags it out into a floating panel
// (move it by the same bar, resize it by its corner) and dropping it on the bottom edge docks it again. [data-dk=min] collapses, [data-dk=float] floats / docks,
// double-click on the bar does the same. The layout is kept in localStorage; the canvas follows through the ResizeObserver on <main>.
const K = 'fs.dock';
const cl = (v, a, b) => Math.min(Math.max(v, a), Math.max(a, b));
export function dock(el) {
 let L = { h: 170, min: false, float: false, x: 160, y: 240, w: 820, fh: 210 };
 try { Object.assign(L, JSON.parse(localStorage.getItem(K) || '{}')); } catch { }
 const drop = document.body.appendChild(Object.assign(document.createElement('div'), { id: 'dkDrop' }));
 el.prepend(Object.assign(document.createElement('i'), { className: 'dkE', title: 'Drag to resize the panel' }));
 const nearBottom = e => e.clientY > innerHeight - 44;
 function apply() {
  L.h = cl(L.h, 64, innerHeight * .7);
  L.w = cl(L.w, 420, innerWidth - 8);
  L.fh = cl(L.fh, 64, innerHeight - 40);
  L.x = cl(L.x, 0, innerWidth - 120);
  L.y = cl(L.y, 0, innerHeight - 40);
  el.classList.toggle('float', L.float);
  el.classList.toggle('min', L.min);
  const hgt = L.min ? '' : (L.float ? L.fh : L.h) + 'px';
  Object.assign(el.style, L.float ? { left: L.x + 'px', top: L.y + 'px', width: L.w + 'px', height: hgt } : { left: '', top: '', width: '', height: hgt });
  localStorage.setItem(K, JSON.stringify(L));
 }
 // drag helper: pointer capture on the dock, move(e) per move, up(e) on release
 function track(e, move, up) {
  el.setPointerCapture(e.pointerId);
  const mv = ev => move(ev);
  const end = ev => {
   el.removeEventListener('pointermove', mv);
   el.removeEventListener('pointerup', end);
   el.removeEventListener('pointercancel', end);
   up?.(ev);
  };
  el.addEventListener('pointermove', mv);
  el.addEventListener('pointerup', end);
  el.addEventListener('pointercancel', end);
 }
 el.addEventListener('pointerdown', e => {
  if (e.button) return;
  if (e.target.classList.contains('dkE')) {
   const y0 = e.clientY, h0 = L.h;
   e.preventDefault();
   return track(e, ev => { L.h = h0 - (ev.clientY - y0); apply(); });
  }
  if (!e.target.closest('[data-grip]') || e.target.closest('button,input,select,label,textarea')) return;
  e.preventDefault();
  const r = el.getBoundingClientRect(), x0 = e.clientX, y0 = e.clientY;
  let ox = x0 - r.left, oy = y0 - r.top, moved = false;
  track(e, ev => {
   if (!moved && Math.hypot(ev.clientX - x0, ev.clientY - y0) < 6) return;
   if (!moved && !L.float) {
    L.float = true;
    L.w = Math.min(L.w, r.width);
    ox = Math.min(ox, L.w - 40);
    oy = 12;
   }
   moved = true;
   L.x = ev.clientX - ox;
   L.y = ev.clientY - oy;
   drop.classList.toggle('on', nearBottom(ev));
   apply();
  }, ev => {
   drop.classList.remove('on');
   if (moved && nearBottom(ev)) {
    L.float = false;
    apply();
   }
  });
 });
 el.addEventListener('dblclick', e => {
  if (!e.target.closest('[data-grip]') || e.target.closest('button,input,select,label,textarea')) return;
  L.float = !L.float;
  apply();
 });
 el.addEventListener('click', e => {
  const b = e.target.closest('[data-dk]');
  if (!b) return;
  L[b.dataset.dk] = !L[b.dataset.dk];
  apply();
 });
 // floating: the native corner grip resizes; keep the size it settles on
 new ResizeObserver(() => {
  if (!L.float || L.min || !el.offsetWidth) return;
  L.w = el.offsetWidth;
  L.fh = el.offsetHeight;
  localStorage.setItem(K, JSON.stringify(L));
 }).observe(el);
 addEventListener('resize', apply);
 apply();
}
