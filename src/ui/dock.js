// Photoshop-style panel system (grew out of the single bottom dock). Every panel is a <section data-pn> that sits in a tab group; groups stack in
// three dock regions around the viewport (left, right, bottom) or float above it. Drag a tab to move one panel, the header (or a [data-grip] bar
// inside a panel) to move the whole group. Drop zones light up while dragging: a group's tabs join it, its top / bottom part stacks above / below,
// the viewport's left / right / bottom edge docks there, anywhere else floats. Splitters resize, a floating group resizes by its corner,
// [data-dk=min|float] buttons inside a panel collapse / float its group. The Window menu shows / hides panels and keeps workspaces
// (presets plus user-saved ones). Section attributes: data-title, data-narrow (fits its content width), data-bare="h|v" (alone in a group:
// a grip strip instead of tabs), data-when="cls" (shown only while the host has that class); a [data-tab] child becomes the tab label.
// Layout in localStorage fs.panels, user workspaces in fs.workspaces. No dependencies.
const KL = 'fs.panels',
 KW = 'fs.workspaces',
 RG = ['L', 'R', 'B'];
const cl = (v, a, b) => Math.min(Math.max(v, a), Math.max(a, b));
const clone = o => JSON.parse(JSON.stringify(o));
const mk = (tag, cls, html) => {
 const e = document.createElement(tag);
 if (cls) e.className = cls;
 if (html != null) e.innerHTML = html;
 return e;
};
const IC = {
 min: '<svg viewBox="0 0 16 16"><path d="M4 6l4 4 4-4"/></svg>',
 max: '<svg viewBox="0 0 16 16"><path d="M6 4l4 4-4 4"/></svg>',
 float: '<svg viewBox="0 0 16 16"><path d="M2.5 5.5h8v8h-8zM5.5 2.5h8v8"/></svg>',
 close: '<svg viewBox="0 0 16 16"><path d="M4.5 4.5l7 7M11.5 4.5l-7 7"/></svg>'
};
let D = {},
 L = null,
 C = null,
 user = {},
 visWas = new Set(),
 scr = 0;
const hi = mk('div', '', ''),
 ghost = mk('div', 'dkGhost');
hi.id = 'dkHi';

// ---------- context menu (shared by panel headers, viewport panes and the timeline style) ----------
let cmEl = null;
const cmClose = () => {
 cmEl?.remove();
 cmEl = null;
};
// items: { t: label, k: shortcut text, on: checked, off: disabled, fn } or '-' (separator)
export function ctxMenu(x, y, items) {
 cmClose();
 cmEl = mk('div', 'cm');
 for (const it of items) {
  if (it === '-') {
   cmEl.append(mk('hr'));
   continue;
  }
  const b = mk('button', it.on ? 'chk' : '', `<span>${it.t}</span>${it.k ? `<kbd>${it.k}</kbd>` : ''}`);
  b.disabled = !!it.off;
  if (it.tip) b.title = it.tip;
  b.onclick = () => {
   cmClose();
   it.fn?.();
  };
  cmEl.append(b);
 }
 document.body.append(cmEl);
 const r = cmEl.getBoundingClientRect();
 cmEl.style.left = cl(x, 4, innerWidth - r.width - 4) + 'px';
 cmEl.style.top = cl(y, 4, innerHeight - r.height - 4) + 'px';
}
addEventListener('pointerdown', e => cmEl && !cmEl.contains(e.target) && cmClose(), true);
addEventListener('keydown', e => e.key === 'Escape' && cmClose());
addEventListener('blur', cmClose);

// ---------- model ----------
const vis = id => D[id] && D[id].el.style.display !== 'none' && (!D[id].when || C.host.classList.contains(D[id].when));
const all = () => [...RG.flatMap(r => L[r].g.map(g => ({ g, r }))), ...L.F.map(g => ({ g, r: 'F' }))];
const arr = r => (r === 'F' ? L.F : L[r].g);
const where = id => all().find(o => o.g.t.includes(id));
const prune = () => {
 for (const r of [...RG, 'F']) {
  const a = arr(r);
  for (let i = a.length - 1; i >= 0; i--) if (!a[i].t.length) a.splice(i, 1);
 }
};
function norm(l) {
 l = l && typeof l === 'object' ? l : {};
 const o = { L: { w: 44, g: [] }, R: { w: 300, g: [] }, B: { g: [] }, F: [], hid: {}, ws: l.ws || 'Edit' };
 const seen = new Set(),
  grp = g => {
   const t = (Array.isArray(g?.t) ? g.t : []).filter(id => D[id] && !seen.has(id) && seen.add(id));
   return t.length && { ...g, t, a: t.includes(g.a) ? g.a : t[0] };
  };
 for (const r of RG) {
  if (l[r]?.w) o[r].w = +l[r].w;
  o[r].g = (l[r]?.g || []).map(grp).filter(Boolean);
 }
 o.F = (l.F || []).map(grp).filter(Boolean);
 o.hid = l.hid && typeof l.hid === 'object' ? Object.fromEntries(Object.entries(l.hid).filter(([k]) => D[k])) : {};
 return o;
}
const save = () => localStorage.setItem(KL, JSON.stringify(L));
// share of a group stacked in a side region: its own, else the average of its neighbours (a bare 1 used to collapse a reopened or docked panel to nothing)
const wt = (r, g) => (g.h > 30 ? g.h : L[r].g.map(o => o.h).filter(h => h > 30).reduce((s, h, i, a) => s + h / a.length, 0) || 300);

// ---------- drawing ----------
function draw() {
 for (const id in D) C.store.append(D[id].el);
 visWas = new Set(Object.keys(D).filter(vis));
 for (const r of RG) {
  const el = C.regions[r],
   vg = L[r].g.filter(g => g.t.some(vis));
  el.replaceChildren();
  el.classList.toggle('empty', !vg.length);
  const narrow = vg.length > 0 && vg.every(g => g.t.filter(vis).every(id => D[id].narrow));
  el.classList.toggle('narrow', narrow);
  if (r !== 'B') el.style.width = narrow || !vg.length ? '' : cl(L[r].w, 120, innerWidth * 0.6) + 'px';
  if (r !== 'B' && !narrow && vg.length) el.append(Object.assign(mk('i', 'rs'), { _r: r, title: 'Drag to resize the panels' }));
  vg.forEach((g, i) => {
   const ge = groupEl(g, r);
   if (r === 'B' && !ge.classList.contains('bare') && !g.min) el.append(Object.assign(mk('i', 'gs'), { _a: ge, _r: r }));
   else if (r !== 'B' && i) el.append(Object.assign(mk('i', 'gs'), { _a: el.lastElementChild, _b: ge, _r: r }));
   el.append(ge);
  });
 }
 C.float.replaceChildren();
 for (const g of L.F) if (g.t.some(vis)) C.float.append(groupEl(g, 'F'));
 save();
 C.onChange?.();
}
function groupEl(g, r) {
 const tv = g.t.filter(vis),
  act = tv.includes(g.a) ? g.a : tv[0],
  bare = tv.length === 1 && D[act].bare,
  fit = bare || tv.every(id => D[id].narrow),
  ge = mk('div', 'grp' + (bare ? ' bare ' + D[act].bare : '') + (g.min ? ' min' : '')),
  h = mk('div', 'gh' + (bare ? ' grip' : '')),
  b = mk('div', 'gb');
 ge._g = g;
 ge._r = r;
 if (bare) h.title = D[act].title + ': drag to move, double-click to collapse, right-click for more';
 else {
  for (const id of tv) {
   const t = mk('button', 'tab' + (id === act ? ' on' : ''));
   t.dataset.id = id;
   t.title = D[id].title + ': drag to move or group, double-click to collapse';
   t.append(D[id].lab);
   h.append(t);
  }
  h.append(mk('span', 'gx'));
  const btn = (a, t, ic) => Object.assign(mk('button', 'ga', ic), { title: t, _a: a });
  h.append(btn('min', g.min ? 'Expand' : 'Collapse', g.min ? IC.max : IC.min), btn('float', r === 'F' ? 'Dock' : 'Float', IC.float), btn('close', 'Close ' + D[act].title, IC.close));
 }
 for (const id of g.t) {
  D[id].el.hidden = id !== act;
  b.append(D[id].el);
 }
 ge.append(h, b);
 if (r === 'F') {
  /* kept inside the window (on load, resize and drop), so a group moved past an edge can't vanish */
  g.w = cl(g.w || 300, 160, innerWidth - 8);
  g.h = cl(g.h || 260, 40, innerHeight - 8);
  g.x = cl(g.x | 0, 0, innerWidth - g.w);
  g.y = cl(g.y | 0, 0, innerHeight - 30);
  Object.assign(ge.style, { left: g.x + 'px', top: g.y + 'px', width: g.w + 'px', height: g.min ? '' : g.h + 'px' });
 }
 else if (r === 'B') ge.style.height = g.min || bare ? '' : cl(g.h || 170, 40, innerHeight * 0.7) + 'px';
 else ge.style.flex = g.min || fit ? 'none' : `${wt(r, g)} 1 0`; /* a narrow group (the toolbar) takes its content height in a stack */
 return ge;
}

// ---------- actions ----------
const groupOf = el => el.closest('.grp');
function act(g, r, a, id) {
 if (a === 'min') g.min = !g.min;
 else if (a === 'float') {
  const ge = [...document.querySelectorAll('.grp')].find(e => e._g === g),
   b = ge?.getBoundingClientRect();
  arr(r).splice(arr(r).indexOf(g), 1);
  if (r === 'F') (g.from === 'B' ? L.B.g : L[g.from || 'R'].g).push(g);
  else {
   Object.assign(g, { from: r, x: (b?.left ?? 200) + 30, y: (b?.top ?? 120) + 30, w: Math.max(260, b?.width ?? 300), h: Math.max(160, Math.min(b?.height ?? 260, innerHeight * 0.6)) });
   L.F.push(g);
  }
 } else if (a === 'close') return hide(id ?? (g.t.filter(vis).includes(g.a) ? g.a : g.t.filter(vis)[0]));
 draw();
}
export function hide(id) {
 const w = where(id);
 if (!w) return;
 L.hid[id] = { r: w.r, nb: w.g.t.find(x => x !== id) };
 w.g.t.splice(w.g.t.indexOf(id), 1);
 if (w.g.a === id) w.g.a = w.g.t[0];
 prune();
 draw();
}
export function show(id) {
 if (where(id)) return reveal(id);
 const h = L.hid[id] || { r: D[id].home || 'R' },
  nb = h.nb && where(h.nb);
 delete L.hid[id];
 if (nb) nb.g.t.push(id), (nb.g.a = id);
 else arr(h.r).push(h.r === 'F' ? { t: [id], a: id, x: 200, y: 140, w: D[id].fw, h: D[id].fh } : { t: [id], a: id, h: h.r === 'B' ? 170 : 0 });
 draw();
}
// bring a panel to the front of its group (and open the group)
export function reveal(id) {
 const w = L && where(id);
 if (!w || (w.g.a === id && !w.g.min)) return;
 w.g.a = id;
 w.g.min = false;
 draw();
}
export const toggle = id => (where(id) ? hide(id) : show(id));
// re-check the contextual panels (style.display / data-when): one that just appeared comes to the front of its group
function refresh() {
 const now = new Set(Object.keys(D).filter(vis));
 if (now.size === visWas.size && [...now].every(id => visWas.has(id))) return;
 for (const id of now) if (!visWas.has(id)) {
  const w = where(id);
  if (w) w.g.a = id;
 }
 draw();
}
let rq = 0;
const refreshSoon = () => rq || (rq = requestAnimationFrame(() => ((rq = 0), refresh())));

// ---------- drag: tabs and groups, drop zones ----------
function target(x, y, ex) {
 for (const ge of document.querySelectorAll('.grp')) {
  if (ge === ex || ge.closest('.empty')) continue;
  const b = ge.getBoundingClientRect();
  if (x < b.left || x > b.right || y < b.top || y > b.bottom) continue;
  const hb = ge.firstChild.getBoundingClientRect(),
   f = (y - b.top) / b.height;
  if (y <= hb.bottom || ge._r === 'F' || (f > 0.3 && f < 0.7)) return { t: 'tab', g: ge._g, box: y <= hb.bottom ? hb : b };
  return { t: f <= 0.3 ? 'before' : 'after', g: ge._g, r: ge._r, box: f <= 0.3 ? { left: b.left, top: b.top, width: b.width, height: b.height * 0.3 } : { left: b.left, top: b.bottom - b.height * 0.3, width: b.width, height: b.height * 0.3 } };
 }
 const m = C.main.getBoundingClientRect(),
  Z = 40;
 if (y > m.top && y < m.bottom) {
  if (x >= m.left && x < m.left + Z) return { t: 'edge', r: 'L', box: { left: m.left, top: m.top, width: 8, height: m.height } };
  if (x <= m.right && x > m.right - Z) return { t: 'edge', r: 'R', box: { left: m.right - 8, top: m.top, width: 8, height: m.height } };
  if (y > m.bottom - Z) return { t: 'edge', r: 'B', box: { left: m.left, top: m.bottom - 8, width: m.width, height: 8 } };
 }
 return null;
}
function showHi(t) {
 hi.style.display = t?.box ? 'block' : 'none';
 if (t?.box) Object.assign(hi.style, { left: t.box.left + 'px', top: t.box.top + 'px', width: t.box.width + 'px', height: t.box.height + 'px' });
}
function drop(g, r, id, t, ev, rect) {
 if (t?.g === g && (t.t === 'tab' || !id)) return;
 let ng;
 if (id && g.t.filter(vis).length > 1) {
  g.t.splice(g.t.indexOf(id), 1);
  if (g.a === id) g.a = g.t[0];
  ng = { t: [id], a: id, h: g.h };
 } else {
  arr(r).splice(arr(r).indexOf(g), 1);
  ng = g;
 }
 const ids = ng.t;
 if (t?.t === 'tab') {
  t.g.t.push(...ids);
  t.g.a = ng.a;
  t.g.min = false;
 } else if (t?.t === 'before' || t?.t === 'after') {
  const a = arr(t.r);
  if (t.r === 'B' && !ng.h) ng.h = 170;
  a.splice(a.indexOf(t.g) + (t.t === 'after'), 0, ng);
 } else if (t?.t === 'edge') {
  if (t.r === 'B') {
   ng.h = ng.h > 30 ? ng.h : 170;
   L.B.g.unshift(ng);
  } else (ng.h = wt(t.r, ng)), L[t.r].g.push(ng);
 } else Object.assign(ng, { from: r === 'F' ? ng.from : r, x: ev.clientX - 30, y: ev.clientY - 10, w: cl(rect.width, 220, 520), h: cl(rect.height, 120, innerHeight * 0.6) }), L.F.push(ng);
 prune();
 draw();
}
function dragStart(e, ge, id) {
 const g = ge._g,
  r = ge._r,
  rect = ge.getBoundingClientRect(),
  x0 = e.clientX,
  y0 = e.clientY,
  whole = !id || g.t.filter(vis).length === 1,
  live = whole && r === 'F',
  ox = x0 - rect.left,
  oy = y0 - rect.top;
 let moved = false,
  t = null;
 e.preventDefault();
 const mv = ev => {
  if (!moved && Math.hypot(ev.clientX - x0, ev.clientY - y0) < 5) return;
  if (!moved) {
   moved = true;
   document.body.classList.add('dkDrag');
   if (!live) {
    ghost.textContent = id ? D[id].title : g.t.filter(vis).map(i => D[i].title).join(' · ');
    document.body.append(ghost);
   }
  }
  if (live) {
   g.x = cl(ev.clientX - ox, 0, innerWidth - rect.width);
   g.y = cl(ev.clientY - oy, 0, innerHeight - 30);
   Object.assign(ge.style, { left: g.x + 'px', top: g.y + 'px' });
  } else Object.assign(ghost.style, { left: ev.clientX + 12 + 'px', top: ev.clientY + 8 + 'px' });
  t = target(ev.clientX, ev.clientY, whole ? ge : null);
  showHi(t ?? (live ? null : { box: { left: ev.clientX - 30, top: ev.clientY - 10, width: cl(rect.width, 220, 520), height: Math.min(rect.height, 200) } }));
 };
 const up = ev => {
  removeEventListener('pointermove', mv);
  removeEventListener('pointerup', up);
  removeEventListener('pointercancel', up);
  document.body.classList.remove('dkDrag');
  ghost.remove();
  showHi(null);
  if (!moved) {
   if (id && g.a !== id) {
    g.a = id;
    draw();
   }
   return;
  }
  if (live && !t) return save();
  drop(g, r, id, t, ev, rect);
 };
 addEventListener('pointermove', mv);
 addEventListener('pointerup', up);
 addEventListener('pointercancel', up);
}
// splitters: a region's inner edge (width), between two stacked groups (their share), above a bottom group (its height)
function splitDrag(e, sp) {
 e.preventDefault();
 sp.setPointerCapture(e.pointerId);
 const r = sp._r,
  x0 = e.clientX,
  y0 = e.clientY,
  reg = C.regions[r];
 let fn;
 if (sp.classList.contains('rs')) {
  const w0 = reg.offsetWidth;
  fn = ev => {
   L[r].w = cl(w0 + (r === 'L' ? 1 : -1) * (ev.clientX - x0), 120, innerWidth * 0.6);
   reg.style.width = L[r].w + 'px';
  };
 } else if (r === 'B') {
  const g = sp._a._g,
   h0 = sp._a.offsetHeight;
  fn = ev => {
   g.h = cl(h0 - (ev.clientY - y0), 40, innerHeight * 0.7);
   sp._a.style.height = g.h + 'px';
  };
 } else {
  const a = sp._a,
   b = sp._b;
  if (a._g.min || b._g.min || a.style.flex === 'none' || b.style.flex === 'none') return;
  for (const ge of reg.querySelectorAll('.grp')) if (!ge._g.min && ge.style.flex !== 'none') (ge._g.h = ge.offsetHeight), (ge.style.flex = `${ge._g.h} 1 0`);
  const ha = a._g.h,
   hb = b._g.h;
  fn = ev => {
   a._g.h = cl(ha + ev.clientY - y0, 50, ha + hb - 50);
   b._g.h = ha + hb - a._g.h;
   a.style.flex = `${a._g.h} 1 0`;
   b.style.flex = `${b._g.h} 1 0`;
  };
 }
 const end = () => {
  sp.removeEventListener('pointermove', fn);
  sp.removeEventListener('pointerup', end);
  sp.removeEventListener('pointercancel', end);
  save();
 };
 sp.addEventListener('pointermove', fn);
 sp.addEventListener('pointerup', end);
 sp.addEventListener('pointercancel', end);
}
function headMenu(e, ge) {
 e.preventDefault();
 const g = ge._g,
  r = ge._r,
  tab = e.target.closest('.tab')?.dataset.id ?? (g.t.filter(vis).includes(g.a) ? g.a : g.t.filter(vis)[0]),
  mv = to => () => {
   arr(r).splice(arr(r).indexOf(g), 1);
   g.h = to === 'B' ? (g.h > 30 ? g.h : 170) : wt(to, g);
   arr(to).push(g);
   draw();
  };
 ctxMenu(e.clientX, e.clientY, [
  { t: 'Close ' + D[tab].title, fn: () => hide(tab) },
  { t: 'Close tab group', fn: () => g.t.slice().forEach(hide) },
  '-',
  { t: g.min ? 'Expand' : 'Collapse', fn: () => act(g, r, 'min') },
  { t: r === 'F' ? 'Dock' : 'Float', fn: () => act(g, r, 'float') },
  '-',
  { t: 'Dock left', off: r === 'L', fn: mv('L') },
  { t: 'Dock right', off: r === 'R', fn: mv('R') },
  { t: 'Dock bottom', off: r === 'B', fn: mv('B') }
 ]);
}

// ---------- workspaces, Window menu, screen modes ----------
const wsSave = () => localStorage.setItem(KW, JSON.stringify(user));
export function workspace(name, pre) {
 const w = (pre && C.presets[name]) || user[name] || C.presets[name];
 if (!w) return;
 L = norm(clone(w.layout));
 L.ws = name;
 draw();
 if (w.panes) C.panes?.set(clone(w.panes));
}
// a preset goes back to its built-in layout (a copy saved under its name used to win, so it never came back); a user workspace to its saved state
export const resetWorkspace = () => (C.host.classList.remove('nopanels'), workspace(user[L.ws] || C.presets[L.ws] ? L.ws : Object.keys(C.presets)[0], true));
// everything back to the first preset: panels shown, saved layout dropped, normal screen
export function resetAll() {
 localStorage.removeItem(KL);
 C.host.classList.remove('nopanels', 'scr2');
 if (scr) (scr = 0), document.fullscreenElement && document.exitFullscreen?.();
 workspace(Object.keys(C.presets)[0], true);
}
function saveWorkspace(name) {
 name = name.trim().slice(0, 40);
 if (!name) return;
 user[name] = { layout: clone(L), panes: C.panes?.get() };
 L.ws = name;
 wsSave();
 save();
}
export function togglePanels(on = !C.host.classList.contains('nopanels')) {
 C.host.classList.toggle('nopanels', on);
}
// F: standard → full screen with panels → full screen, canvas only
export function cycleScreen() {
 scr = (scr + 1) % 3;
 C.host.classList.toggle('scr2', scr === 2);
 if (scr === 1) document.documentElement.requestFullscreen?.().catch(() => {});
 if (!scr && document.fullscreenElement) document.exitFullscreen?.();
}
addEventListener('fullscreenchange', () => {
 if (document.fullscreenElement || !scr) return;
 scr = 0;
 C.host.classList.remove('scr2');
});
function menu(dd) {
 dd.replaceChildren();
 const it = (t, fn, o = {}) => {
  const b = mk('button', o.on ? 'chk' : '', `<span>${t}</span>${o.k ? `<kbd>${o.k}</kbd>` : ''}`);
  if (o.tip) b.title = o.tip;
  b.onclick = e => {
   e.stopPropagation();
   fn();
   menu(dd);
  };
  return dd.appendChild(b);
 };
 for (const id in D) it(D[id].title, () => toggle(id), { on: !!where(id), tip: D[id].whenT && !vis(id) ? 'Shown while ' + D[id].whenT : '' });
 dd.append(mk('hr'), mk('div', 'mh', 'Workspace'));
 for (const n of Object.keys(C.presets)) it(n, () => workspace(n), { on: L.ws === n, k: C.presets[n].k });
 for (const n of Object.keys(user)) {
  if (C.presets[n]) continue;
  const b = it(n, () => workspace(n), { on: L.ws === n });
  const x = mk('b', 'x', '×');
  x.title = 'Delete this workspace';
  x.onclick = e => {
   e.stopPropagation();
   delete user[n];
   wsSave();
   menu(dd);
  };
  b.append(x);
 }
 const row = mk('div', 'sd'),
  inp = Object.assign(mk('input'), { placeholder: 'New workspace name', maxLength: 40 }),
  sv = mk('button', '', 'Save');
 sv.title = 'Save the panels and viewports as a workspace';
 sv.onclick = e => {
  e.stopPropagation();
  saveWorkspace(inp.value);
  menu(dd);
 };
 inp.onkeydown = e => e.key === 'Enter' && sv.click();
 row.append(inp, sv);
 dd.append(row);
 it('Reset workspace', resetWorkspace, { tip: 'Put the panels and viewports back as this workspace was built (or saved)' });
 it('Reset all views', resetAll, { tip: 'Default panels and viewports, all panels shown, normal screen' });
 dd.append(mk('hr'));
 it('Hide panels', () => togglePanels(), { k: 'Tab', on: C.host.classList.contains('nopanels') });
 it('Screen mode', cycleScreen, { k: 'F' });
}

// ---------- setup ----------
// cfg: { host, store, regions: { L, R, B }, float, main, menu (Window menu dropdown), presets: { name: { layout, panes, k } }, panes: { get, set }, onChange }
export function panels(cfg) {
 C = cfg;
 for (const el of cfg.store.querySelectorAll('section[data-pn]')) {
  const id = el.dataset.pn,
   lab = el.querySelector('[data-tab]') ?? mk('span', '', el.dataset.title);
  lab.removeAttribute?.('data-tab');
  D[id] = { id, el, lab, title: el.dataset.title || lab.textContent.trim(), narrow: el.hasAttribute('data-narrow'), bare: el.dataset.bare, when: el.dataset.when, whenT: el.dataset.whenT, home: el.dataset.home, fw: +el.dataset.fw || 300, fh: +el.dataset.fh || 260 };
  new MutationObserver(refreshSoon).observe(el, { attributes: true, attributeFilter: ['style'] });
 }
 new MutationObserver(refreshSoon).observe(cfg.host, { attributes: true, attributeFilter: ['class'] });
 try {
  user = JSON.parse(localStorage.getItem(KW) || '{}') || {};
 } catch {
  user = {};
 }
 let saved = null;
 try {
  saved = JSON.parse(localStorage.getItem(KL) || 'null');
 } catch {}
 const first = Object.keys(cfg.presets)[0];
 L = norm(saved ?? clone(cfg.presets[first].layout));
 if (!saved) L.ws = first;
 // panels added since the layout was saved go where the first preset has them
 const pre = norm(clone(cfg.presets[first].layout));
 for (const id in D) {
  if (where(id) || L.hid[id]) continue;
  const w = [...RG, 'F'].map(r => ({ r, g: (r === 'F' ? pre.F : pre[r].g).find(g => g.t.includes(id)) })).find(o => o.g);
  if (w) arr(w.r).push({ ...w.g, t: [id], a: id });
  else L.hid[id] = { r: D[id].home || 'R' };
 }
 document.body.append(hi);
 document.addEventListener('pointerdown', e => {
  if (e.button) return;
  const sp = e.target.closest?.('.rs,.gs');
  if (sp?._r) return splitDrag(e, sp);
  const ge = e.target.closest?.('.grp');
  if (!ge) return;
  const tab = e.target.closest('.tab'),
   head = e.target.closest('.gh,[data-grip]');
  if (!head || (!tab && e.target.closest('button,input,select,label,textarea,a,[contenteditable]'))) return;
  dragStart(e, ge, tab?.dataset.id);
 });
 document.addEventListener('click', e => {
  const b = e.target.closest?.('.gh .ga,[data-dk]'),
   ge = b && groupOf(b);
  if (!ge) return;
  act(ge._g, ge._r, b._a ?? b.dataset.dk);
 });
 document.addEventListener('dblclick', e => {
  const ge = groupOf(e.target);
  if (!ge || !e.target.closest('.gh,[data-grip]') || e.target.closest('.ga,input,select,textarea,[data-dk]') || (e.target.closest('button') && !e.target.closest('.tab'))) return;
  act(ge._g, ge._r, 'min');
 });
 document.addEventListener('contextmenu', e => {
  const ge = e.target.closest?.('.gh') && groupOf(e.target);
  if (ge) headMenu(e, ge);
 });
 // floating groups: the native corner grip resizes; keep the size it settles on
 const ro = new ResizeObserver(es => {
  let ch = false;
  for (const { target: ge } of es)
   if (ge._g && !ge._g.min && ge.offsetWidth) {
    ch ||= ge._g.w !== ge.offsetWidth || ge._g.h !== ge.offsetHeight;
    ge._g.w = ge.offsetWidth;
    ge._g.h = ge.offsetHeight;
   }
  if (ch) save();
 });
 new MutationObserver(() => cfg.float.querySelectorAll('.grp').forEach(ge => ro.observe(ge))).observe(cfg.float, { childList: true });
 // a window resize re-clamps the floating groups and region widths
 let rz = 0;
 addEventListener('resize', () => (clearTimeout(rz), (rz = setTimeout(draw, 150))));
 // wheel over a slider or number field scrolls the panel; it adjusts the control only after a click on it, and not mid-scroll
 const NUM = '.lil-number, input[type=range], input[type=number]';
 let eng = null,
  scT = 0;
 addEventListener('pointerdown', e => (eng = e.target.closest?.(NUM) ?? null), true);
 addEventListener('scroll', e => e.target.closest?.('.gb') && (scT = performance.now()), true);
 addEventListener(
  'wheel',
  e => {
   const c = e.target.closest?.('.gb') && e.target.closest(NUM);
   if (!c || (c === eng && performance.now() - scT > 400)) return;
   e.stopPropagation();
   if (e.target.type === 'number') e.target.blur();
  },
  true
 );
 const mn = cfg.menu.parentElement;
 mn.addEventListener('pointerenter', () => menu(cfg.menu));
 menu(cfg.menu);
 draw();
 return { show, hide, toggle, reveal, workspace, resetWorkspace, resetAll, togglePanels, cycleScreen, get ws() { return L.ws; } };
}
