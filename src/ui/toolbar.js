// ---------- toolbar, options bar, brushes panel: scrubby fields, prop palette icons and brush thumbnails, the brush-settings panel, brush presets, the per-tool options bar (optsUI), lake options ----------
import { mk, lsArr } from '../lib/dom.js';
import { icon } from '../lib/tiles.js';
import { PEOPLE } from '../gen/pose.js';
import GUI from 'lil-gui';
import { D2R, mul, sstep } from '../lib/util.js';
import { PROPS } from '../gen/props.js';
import { PRESETS } from '../gen/trees.js';
import { SKPRE, SKSP, smooth } from '../gen/sketchtree.js';
import { tdOpts } from './treeDraw.js';
import { SPECIES } from '../gen/birds.js';
import { commit } from '../history.js';
import { S, OLIM, LIM, SHUTTER, SHUTTERS } from '../state.js';
import { $ } from './boot.js';
import { reveal } from './dock.js';
import { tcam, tc } from '../view.js';
import { lkHint, lkClear } from '../water.js';
import {
 tool,
 hint,
 BRUSHES,
 br,
 sel,
 curTool,
 startPlace,
 KIND,
 LOOK,
 B,
 setTool,
 brushLook,
 build,
 objPanel,
 brushFrom,
 POSES,
 catOf,
 cat,
 applyMode,
 GROUPS,
 PP,
 BRUSHES0,
 MODELS,
 personPose,
 painted,
 SKT,
 skPreset,
 skApply,
 startPaint,
 ER,
 DP,
 drawPreview,
 clearRiver,
 TRL,
 FENCES,
 applyCam,
 sync,
 guides,
 placed,
 treeQuick,
 flightPaths,
 flockRoute,
 flockHeight,
 setFlockPath,
 flockOn,
 repositionFlock,
 updatePlacePreview,
 startDraw,
 finishDraw,
 select,
 backToEditor
} from '../main.js';

function lakeGui(tip, b) {
 tip.add(b, 'mode', ['water', 'ice', 'erase']).name('Mode');
 tip.add(b, 'frozen').name('Freeze new water');
 tip.add(b, 'ice', 0, 100, 1).name('Ice %');
 tip.add(b, 'snow', 0, 100, 1).name('Snow on ice %');
}
function lakeOpts(add, b) {
 const re = () => {
   optsUI();
   bsGui?.controllersRecursive().forEach(c => c.updateDisplay());
   renderGrid();
   if (tool?.type === 'lake') hint(lkHint());
  },
  ch = mk('button', { className: 'chip', title: 'Brush presets panel' }, [thumb(b, 48), b.name]);
 ch.onclick = () => showBrushPane();
 add(
  ch,
  num('Size', b, 'size', 1, 80, 0.5, 'm', () => bsGui?.controllersRecursive().forEach(c => c.updateDisplay())),
  num('Hardness', b, 'hard', 0, 100, 1, '%', re),
  choose('Mode', b, 'mode', ['water', 'ice', 'erase'], re)
 );
 if (b.mode === 'water')
  add(
   btn(
    'Frozen',
    () => {
     b.frozen = !b.frozen;
     re();
    },
    b.frozen,
    'Freeze the new water as you paint it'
   )
  );
 if (b.mode === 'ice' || (b.mode === 'water' && b.frozen)) add(num('Ice', b, 'ice', 0, 100, 1, '%', re), num('Snow on ice', b, 'snow', 0, 100, 1, '%', re));
 add(btn('Clear all lakes', lkClear, 0, 'Remove every painted lake and the ice on them (Ctrl Z undoes)'));
}
function lakeThumb(c, x, b, px) {
 const m = px / 2,
  h = (b.hard ?? 50) / 100,
  ic = b.mode === 'ice' || b.frozen,
  k = b.mode === 'erase' ? '232,232,232' : ic ? (b.ice < 50 ? '96,160,214' : '212,230,242') : '84,150,210',
  g = x.createRadialGradient(m, m, 0, m, m, m * 0.9);
 g.addColorStop(0, `rgba(${k},1)`);
 g.addColorStop(Math.max(0.01, h * 0.98), `rgba(${k},1)`);
 g.addColorStop(1, `rgba(${k},0)`);
 x.fillStyle = g;
 x.fillRect(0, 0, px, px);
 x.strokeStyle = 'rgba(20,30,40,.75)';
 x.lineWidth = Math.max(1, px * 0.03);
 x.lineCap = 'round';
 x.beginPath();
 if (b.mode === 'erase') {
  x.moveTo(m * 0.62, m * 0.62);
  x.lineTo(m * 1.38, m * 1.38);
  x.moveTo(m * 1.38, m * 0.62);
  x.lineTo(m * 0.62, m * 1.38);
 } else if (ic && b.ice >= 50) {
  x.moveTo(m * 0.45, m * 0.85);
  x.lineTo(m * 0.9, m);
  x.lineTo(m * 1.1, m * 0.7);
  x.lineTo(m * 1.55, m * 1.1);
  x.moveTo(m * 0.9, m);
  x.lineTo(m * 0.85, m * 1.45);
  if (b.snow > 50) {
   x.stroke();
   x.fillStyle = '#fafcff';
   x.beginPath();
   x.ellipse(m * 1.1, m * 1.25, m * 0.35, m * 0.14, -0.3, 0, 7);
   x.fill();
   return c;
  }
 } else
  for (const y of [0.85, 1.15]) {
   x.moveTo(m * 0.5, m * y);
   x.quadraticCurveTo(m * 0.75, m * (y - 0.12), m, m * y);
   x.quadraticCurveTo(m * 1.25, m * (y + 0.12), m * 1.5, m * y);
  }
 x.stroke();
 return c;
}
// Photoshop scrubby field: drag the label sideways or type a value
function num(label, o, k, min, max, step, unit = '', cb) {
 const i = mk('input', { type: 'number', min, max, step, value: o[k] }),
  l = mk('label', { className: 'sc', textContent: label, title: 'Drag sideways to change · Shift = 10× faster' });
 const set = v => {
  v = Math.min(max, Math.max(min, Math.round(v / step) * step));
  o[k] = +v.toFixed(4);
  i.value = +v.toFixed(3);
  cb?.(o[k]);
 };
 i.onchange = () => (isFinite(parseFloat(i.value)) ? set(+i.value) : (i.value = o[k]));
 i.onkeydown = e => {
  if (e.key === 'Enter') {
   i.onchange();
   i.blur();
  } else if (e.key === 'Escape') {
   i.value = +(+o[k]).toFixed(3);
   i.blur();
  }
 };
 l.onpointerdown = e => {
  l.setPointerCapture(e.pointerId);
  let x = e.clientX,
   v = +o[k];
  l.onpointermove = m => {
   v += ((m.clientX - x) / 3) * step * (m.shiftKey ? 10 : 1);
   x = m.clientX;
   set(v);
  };
  l.onpointerup = l.onpointercancel = () => (l.onpointermove = null);
 }; // Shift = 10x
 return mk('span', { className: 'f' }, [l, i, unit ? mk('em', { textContent: unit }) : '']);
}
function choose(label, o, k, opts, cb) {
 const sl = mk('select');
 opts.forEach(v => sl.append(mk('option', { value: v, textContent: v })));
 sl.value = o[k];
 sl.onchange = () => {
  o[k] = sl.value;
  cb?.(o[k]);
 };
 return mk('span', { className: 'f' }, [label ? mk('label', { textContent: label }) : '', sl]);
}
const btn = (t, fn, on, title = '') => {
 const b = mk('button', { textContent: t, title, onclick: fn });
 b.classList.toggle('on', !!on);
 return b;
};
const grp = (...b) => mk('span', { className: 'grp' }, b),
 dim = t => mk('span', { className: 'd', textContent: t });
// prop palette icons: line drawings in a 100x100 box, ground at y 82
const el = (x, y, a, b) => `M${x - a} ${y}a${a} ${b} 0 1 0 ${2 * a} 0a${a} ${b} 0 1 0 ${-2 * a} 0`,
 PICON = {
  'fallen log': 'M8 82H92M14 70Q50 60 86 66M14 80Q50 74 86 78M86 66l-4 5 5 3-1 4' + el(14, 75, 4, 5) + 'M40 63l-6-10M62 62l4-9',
  'tree stump': 'M8 82H92M34 80V50M66 80V48M34 80Q26 82 18 84M66 80Q74 82 84 84' + el(50, 49, 16, 5) + el(50, 49, 7, 2),
  woodpile:
   'M8 82H92' +
   [0, 1, 2]
    .map(r =>
     [0, 1, 2, 3, 4]
      .slice(0, 5 - r)
      .map(i => el(22 + i * 14 + r * 7, 74 - r * 12, 6, 6))
      .join('')
    )
    .join(''),
  bench: 'M8 82H92M18 58H82M18 52H82M24 58V80M76 58V80M24 46V30M76 46V30M20 36H80M20 44H80',
  'split-rail fence': 'M8 82H92M22 82V34M78 82V34M10 48Q50 45 90 48M10 66Q50 63 90 66',
  'wire fence': 'M8 82H92M16 82V36M50 82V34M84 82V36M16 44Q33 47 50 42Q67 47 84 44M16 58Q33 61 50 56Q67 61 84 58M16 72Q33 74 50 70Q67 74 84 72',
  signpost: 'M8 82H92M50 82V18M50 26H80l8 6-8 6H50M50 44H22l-8 6 8 6H50',
  'lamp post': 'M8 82H92M44 82H56M50 80V30M42 30H58l3-14H39zM38 16H62L50 6z',
  'hunting hut': 'M8 82H92M20 82V48M80 82V48M12 50L50 22 88 50M44 82V60H56V82M64 58H74V66H64z',
  sled: 'M8 82H92M16 74H74Q86 74 86 64Q86 56 78 58M20 64H76M28 74V64M64 74V64',
  boulder: 'M8 82H92M18 82Q16 56 34 46Q50 36 66 44Q84 52 84 82',
  cairn: 'M8 82H92' + el(50, 74, 24, 8) + el(50, 59, 18, 7) + el(50, 46, 12, 6) + el(50, 35, 7, 5),
  'bird feeder': 'M8 82H92M50 82V48M30 48H70M32 48V38M68 48V38M24 40L50 24 76 40',
  snowman: 'M8 82H92' + el(50, 66, 18, 16) + el(50, 38, 13, 12) + el(50, 18, 9, 8) + 'M50 18H62M37 38L20 28M63 38L80 28',
  trail: 'M8 82H92' + el(22, 74, 4, 6) + el(34, 62, 4, 6) + el(48, 70, 4, 6) + el(60, 56, 4, 6) + el(74, 64, 4, 6) + el(84, 46, 4, 6),
  river: 'M8 82H92M30 12Q58 28 40 46T58 80M42 12Q70 28 52 46T70 80',
  'flight path': 'M10 80Q28 30 52 52T90 20M80 16l11 3-4 10M28 46Q34 38 40 46Q46 38 52 46',
  'broken branch': 'M8 82H92M12 74L88 64M12 74l-3-6 6 2M40 70L52 52M52 52l8-6M64 67L78 54M70 61l6 4'
 };
// compact picker for lists that can grow: a chip (icon + name + ▾) opening a tile popover with recents, search (over 8 entries) and groups; arrows, Enter and Esc work
// items: { id, name, tip?, cat?, icon?: px => canvas }
let PKO, PKS;
const pkClose = () => {
 PKO?.remove();
 PKO = null;
 document.removeEventListener('pointerdown', PKS, true);
};
function pick(key, items, cur, onPick, label = '') {
 const it = items.find(i => i.id === cur) ?? (cur === null ? { name: label || 'Choose…' } : items[0]),
  ch = mk('button', { className: 'chip', title: (label ? label + ': ' : '') + 'click to choose' }, [it?.icon?.(48) ?? '', it?.name ?? '', mk('i', { className: 'car', textContent: '▾' })]);
 ch.onclick = () => {
  if (PKO) return pkClose();
  const big = items.length > 8,
   cats = [...new Set(items.map(i => i.cat))],
   cl = new Set(),
   rk = 'fs-pick-' + key,
   rec = lsArr(rk),
   qi = mk('input', { type: 'search', className: 'bq', placeholder: 'Search ' + (label || 'list').toLowerCase() + '…' }),
   body = mk('div'),
   r = ch.getBoundingClientRect(),
   box = (PKO = mk('div', { className: 'pk' }, big ? [qi, body] : [body])),
   tiles = () => [...box.querySelectorAll('.bt')],
   go = i => {
    pkClose();
    localStorage.setItem(rk, JSON.stringify([i.id, ...rec.filter(n => n !== i.id)].slice(0, 8)));
    onPick(i.id);
   },
   tile = (i, sm) => {
    const t = mk('div', { className: 'bt' + (sm ? ' sm' : '') + (i.id === cur ? ' on' : ''), tabIndex: 0, title: i.name + (i.tip ? ' · ' + i.tip : '') }, [i.icon?.(48) ?? '', ...(sm ? [] : [mk('span', { textContent: i.name })])]);
    if (sm && !i.icon) t.append(mk('span', { textContent: i.name }));
    t.it = i;
    t.onclick = () => go(i);
    return t;
   },
   draw = () => {
    const q = qi.value.toLowerCase(),
     f = items.filter(i => i.name.toLowerCase().includes(q)),
     rl = rec.map(n => items.find(i => i.id === n)).filter(Boolean);
    body.replaceChildren();
    if (big && !q && rl.length) body.append(mk('div', { className: 'brec' }, rl.map(i => tile(i, 1))));
    cats.forEach(c => {
     const L = f.filter(i => i.cat === c);
     if (!L.length) return;
     if (cats.length > 1) {
      const h = mk('div', { className: 'bg' + (cl.has(c) && !q ? ' cl' : ''), textContent: c + ' (' + L.length + ')' });
      h.onclick = () => (cl.has(c) ? cl.delete(c) : cl.add(c), draw());
      body.append(h);
     }
     if (!cl.has(c) || q) body.append(mk('div', { className: 'bgr' }, L.map(i => tile(i))));
    });
    if (!f.length) body.append(mk('div', { className: 'bg', textContent: 'No match for “' + qi.value + '”' }));
   };
  /* module PKS (not a new const), so pkClose can remove it */
  PKS = e => !box.contains(e.target) && !ch.contains(e.target) && pkClose();
  qi.oninput = draw;
  draw();
  box.style.width = Math.min(big ? 5 : items.length, 5) * 76 + 14 + 'px';
  box.style.left = Math.max(4, Math.min(r.left, innerWidth - 4 - parseFloat(box.style.width))) + 'px';
  box.style.top = r.bottom + 2 + 'px';
  box.style.maxHeight = innerHeight - r.bottom - 12 + 'px';
  box.onkeydown = e => {
   const T = tiles(),
    a = document.activeElement,
    i = T.indexOf(a);
   e.stopPropagation();
   if (e.key === 'Escape') {
    pkClose();
    return ch.focus();
   }
   if (e.key === 'Enter' && i >= 0) return go(a.it), e.preventDefault();
   if (e.key.startsWith('Arrow') && T.length) {
    e.preventDefault();
    if (a === qi && e.key !== 'ArrowDown') return;
    const c = a.getBoundingClientRect(),
     dx = { ArrowLeft: -1, ArrowRight: 1 }[e.key],
     down = e.key === 'ArrowDown' ? 1 : -1;
    if (i < 0) return T[0].focus();
    if (dx) return T[Math.max(0, Math.min(T.length - 1, i + dx))].focus();
    const rows = T.filter(t => (t.getBoundingClientRect().top - c.top) * down > 4);
    if (!rows.length) return down < 0 ? qi.focus() : 0;
    const row = rows.reduce((m, t) => (Math.abs(t.getBoundingClientRect().top - c.top) < Math.abs(m.getBoundingClientRect().top - c.top) ? t : m)),
     near = rows.filter(t => Math.abs(t.getBoundingClientRect().top - row.getBoundingClientRect().top) < 4);
    near.reduce((m, t) => (Math.abs(t.getBoundingClientRect().left - c.left) < Math.abs(m.getBoundingClientRect().left - c.left) ? t : m)).focus();
   } else if (big && e.key.length === 1 && a !== qi && !e.ctrlKey && !e.metaKey) qi.focus();
  };
  document.body.append(box);
  document.addEventListener('pointerdown', PKS, true);
  (big ? qi : tiles().find(t => t.classList.contains('on')) ?? tiles()[0])?.focus();
 };
 return ch;
}
function thumb(b, px = 92) {
 const c = mk('canvas', { width: px, height: px }),
  x = c.getContext('2d'),
  r = mul([...b.name].reduce((a, ch) => a + ch.charCodeAt(0), 7)),
  m = px / 2,
  h = (b.hard ?? 50) / 100;
 if (b.kind === 'sculpt') {
  const g = x.createRadialGradient(m, m, 0, m, m, m * 0.9);
  g.addColorStop(0, '#e8e8e8');
  g.addColorStop(Math.max(0.01, h * 0.98), '#e8e8e8');
  g.addColorStop(1, 'rgba(232,232,232,0)');
  x.fillStyle = g;
  x.fillRect(0, 0, px, px);
  x.fillStyle = '#1b1b1b';
  x.font = `bold ${px * 0.32}px sans-serif`;
  x.textAlign = 'center';
  x.textBaseline = 'middle';
  x.fillText({ raise: '+', lower: '−', smooth: '≈', flatten: '=' }[b.mode], m, m);
  return c;
 }
 if (b.kind === 'lake') return lakeThumb(c, x, b, px);
 if (b.kind === 'place' && b.obj === 'birds')
  return icon(
   b.p.kind === 'flying'
    ? 'M12 40Q22 28 32 40Q40 30 48 40M54 62Q64 50 74 62Q81 53 88 62M30 78Q38 68 46 78Q52 70 58 78'
    : 'M18 80H82M30 80V62Q30 50 44 48Q54 40 60 46L72 44L62 52Q66 66 58 70V80',
   px
  );
 if (b.kind === 'place' && b.obj === 'prop') return icon(PICON[b.p.type] ?? PICON.boulder, px);
 if (b.kind === 'place') {
  const p = b.p;
  return thumb(
   b.obj === 'trees'
    ? { name: b.name, kind: 'trees', size: p.count > 1 ? Math.min(14, 4 + p.count / 3) : 1, spacing: p.count > 1 ? 2.4 : 9, hard: 60, scale: p.scale }
    : b.obj === 'scatter'
      ? { name: b.name, kind: 'scatter', type: p.type, size: 4, spacing: 0.5, hard: 30 }
      : { name: b.name, members: [['p', 0, 0, 0, (p.height ?? 1.75) / 1.75]] },
   px
  );
 }
 if (b.members) {
  // people arrangement, front view
  for (const [w, mx, mz, , sc = 1] of [...b.members].sort((p, q) => q[2] - p[2])) {
   const cx = m + mx * px * 0.16,
    by = px * 0.82 - mz * px * 0.025,
    hh = px * 0.5 * sc * (1 - mz * 0.03);
   x.strokeStyle = x.fillStyle = w === 'tree' ? '#8a8a8a' : '#e6e6e6';
   if (w === 'tree') {
    x.lineWidth = px * 0.03;
    x.beginPath();
    x.moveTo(cx, by);
    x.lineTo(cx, by - px * 0.62);
    for (let i = 1; i < 5; i++) {
     const y = by - px * 0.12 * i;
     x.moveTo(cx, y);
     x.lineTo(cx - px * 0.1, y - px * 0.1);
     x.moveTo(cx, y);
     x.lineTo(cx + px * 0.1, y - px * 0.1);
    }
    x.stroke();
    continue;
   }
   x.beginPath();
   x.arc(cx, by - hh * 0.92, hh * 0.08, 0, 7);
   x.fill();
   x.fillRect(cx - hh * 0.1, by - hh * 0.82, hh * 0.2, hh * 0.45);
   x.fillRect(cx - hh * 0.08, by - hh * 0.4, hh * 0.07, hh * 0.4);
   x.fillRect(cx + hh * 0.01, by - hh * 0.4, hh * 0.07, hh * 0.4);
  }
  return c;
 }
 const n =
  b.kind === 'trees'
   ? Math.max(1, Math.min(34, Math.round(((b.size * b.size) / (b.spacing * b.spacing)) * 1.3)))
   : Math.min(90, Math.round(((b.size * b.size) / (b.spacing * b.spacing)) * 0.5) + 12);
 const P = [];
 for (let t = 0; t < 400 && P.length < n; t++) {
  const a = r() * 6.283,
   d = Math.sqrt(r());
  if (d > h && r() > sstep(1, h, d)) continue;
  P.push([m + Math.cos(a) * d * m * 0.78, m + Math.sin(a) * d * m * 0.55 + px * 0.1]);
 }
 P.sort((p, q) => p[1] - q[1]).forEach(([px_, py]) => {
  if (b.kind === 'trees') {
   const tl = px * 0.26 * b.scale * (0.8 + r() * 0.4);
   x.strokeStyle = '#d8d8d8';
   x.lineWidth = Math.max(1, px * 0.018);
   x.beginPath();
   x.moveTo(px_, py);
   x.lineTo(px_, py - tl);
   x.moveTo(px_, py - tl * 0.45);
   x.lineTo(px_ - tl * 0.22, py - tl * 0.8);
   x.moveTo(px_, py - tl * 0.6);
   x.lineTo(px_ + tl * 0.2, py - tl * 0.9);
   x.stroke();
  } else {
   x.fillStyle = '#cfcfcf';
   x.beginPath();
   b.type === 'rocks'
    ? x.arc(px_, py, px * 0.03, 0, 7)
    : b.type === 'branches'
      ? x.rect(px_ - px * 0.05, py, px * 0.1, 1.5)
      : x.rect(px_, py - px * 0.06, 1.2, px * 0.06);
   x.fill();
  }
 });
 return c;
}
export const isBL = o => ['trees', 'scatter'].includes(o?.userData?.kind),
 saveBR = () => localStorage.setItem('fs-brushes', JSON.stringify(BRUSHES.filter(x => x.custom || x.edited)));
const same = (a, b) => JSON.stringify({ ...a, custom: 0, edited: 0 }) === JSON.stringify({ ...b, custom: 0, edited: 0 });
export let bsGui = null;
export function bsUI() {
 bsGui?.destroy();
 bsGui = null;
 const b = br(),
  ft = $('bsFoot');
 ft.innerHTML = '';
 $('bsT').textContent = b.name;
 bsGui = new GUI({ container: $('bset') });
 const g = bsGui,
  done = () => {
   renderGrid();
   optsUI();
  },
  bl = isBL(sel) && sel.userData.kind === b.kind ? sel : null;
 if (b.kind === 'place') {
  placeGui(g, b);
  g.onFinishChange(() => {
   renderGrid();
   if (curTool === 'place') startPlace(b.obj, structuredClone(b.p), b.rot ?? 0);
  });
  return;
 }
 const tip = g.addFolder('Brush tip');
 tip.add(b, 'size', 1, 80, 0.5).name('Size (m)');
 tip.add(b, 'hard', 0, 100, 1).name('Hardness %');
 if (b.kind === 'lake') lakeGui(tip, b);
 else if (b.kind === 'sculpt') {
  tip.add(b, 'mode', ['raise', 'lower', 'smooth', 'flatten']).name('Mode');
  tip.add(b, 'strength', 1, 100, 1).name('Strength %');
 } else {
  b.flow ??= 14;
  tip.add(b, 'spacing', 0.1, 40, 0.05).name('Spacing (m)');
  tip.add(b, 'flow', 1, 60, 1).name('Flow (dabs/tick)');
  const lk = g.addFolder(b.kind === 'trees' ? 'Trees' : 'Ground cover'),
   d = KIND[b.kind].p;
  LOOK[b.kind].forEach(k => (b[k] ??= d[k]));
  if (b.kind === 'trees') {
   lk.add(b, 'species', PRESETS).name('Species');
   lk.add(b, 'scale', ...OLIM.trees.scale, 0.01).name('Tree size (1 = real)');
   lk.add(b, 'vary', ...OLIM.trees.vary, 0.01).name('Size jitter');
   lk.add(b, 'lean', ...OLIM.trees.lean, 0.5).name('Lean jitter °');
   lk.add(b, 'twigs', ...OLIM.trees.twigs, 0.05).name('Twig density');
   lk.add(b, 'branches', ...OLIM.trees.branches, 0.05).name('Branch density');
   lk.add(b, 'snow', 0, 1, 0.01).name('Snow on branches');
   lk.addColor(b, 'bark').name('Bark');
   lk.add(b, 'leaves').name('Leaves');
   lk.addColor(b, 'leaf').name('Leaf colour');
  } else {
   lk.add(b, 'type', ['dry grass', 'reeds', 'branches', 'rocks']).name('Type');
   lk.add(b, 'scale', ...OLIM.scatter.scale, 0.05).name('Size');
   lk.add(b, 'snow', 0, 1, 0.01).name('Snow cover');
   lk.addColor(b, 'color').name('Colour');
  }
  if (bl) {
   ft.append(
    btn(
     'Paint into layer',
     () => {
      B.paint = structuredClone(b);
      setTool('brush');
      tool.target = bl;
     },
     0,
     'Next strokes add to the selected layer'
    ),
    btn(
     'Apply to layer',
     () => {
      Object.assign(bl.userData.p, brushLook(b));
      build(bl);
      objPanel();
      commit();
     },
     0,
     "Give the selected layer this brush's look"
    )
   );
  }
  if (isBL(sel))
   ft.append(
    btn(
     'From layer',
     () => {
      B.paint = brushFrom(sel);
      renderBrushes('brush');
      optsUI();
     },
     0,
     "Load the selected layer's look into the brush"
    )
   );
 }
 g.onFinishChange(done);
}
const RNG = {
 count: [1, 300, 1],
 width: [0, 300, 1],
 depth: [0, 150, 1],
 seed: [1, 999, 1],
 scale: [0.1, 3, 0.01],
 vary: [...OLIM.trees.vary, 0.01],
 lean: [...OLIM.trees.lean, 0.5],
 twigs: [...OLIM.trees.twigs, 0.05],
 branches: [...OLIM.trees.branches, 0.05],
 snow: [0, 1, 0.01],
 well: [0, 2, 0.01],
 height: [1, 2, 0.01],
 tone: [0, 1, 0.01]
};
const OPTS = {
  kind: ['perched', 'flying'],
  species: Object.keys(SPECIES),
  preset: PRESETS,
  type: ['dry grass', 'reeds', 'branches', 'rocks'],
  coat: ['coat', 'long coat', 'dress'],
  who: PEOPLE
 },
 NAMES = {
  preset: 'Species',
  count: 'Count',
  width: 'Spread width',
  depth: 'Spread depth',
  vary: 'Size variation',
  lean: 'Lean °',
  twigs: 'Twig density',
  snow: 'Snow',
  well: 'Tree well & litter',
  bark: 'Bark',
  leaves: 'Leaves',
  leaf: 'Leaf colour',
  type: 'Type',
  color: 'Colour',
  height: 'Height',
  pose: 'Pose',
  coat: 'Clothing',
  hat: 'Hat',
  scarf: 'Scarf',
  who: 'Person',
  tone: 'Clothing darkness',
  tint: 'Plumage tint',
  alt: 'Altitude (m)',
  t: 'Time t (s)'
 };
function placeGui(g, b) {
 const rt = {
   get r() {
    return Math.round((b.rot ?? 0) / D2R);
   },
   set r(v) {
    b.rot = v * D2R;
   }
  },
  f = g.addFolder({ trees: 'Trees', scatter: 'Ground cover', person: 'Person', prop: 'Prop', birds: 'Birds' }[b.obj] ?? b.obj);
 for (const [k, v] of Object.entries(b.p)) {
  if (k === 'pts') continue;
  const n = NAMES[k] ?? k[0].toUpperCase() + k.slice(1),
   op = k === 'pose' ? (b.obj === 'person' ? POSES : ['stand', 'walk', 'hand in hand']) : k === 'type' && b.obj === 'prop' ? PROPS : OPTS[k];
  op
   ? f.add(b.p, k, op).name(n)
   : typeof v === 'boolean'
     ? f.add(b.p, k).name(n)
     : typeof v === 'string' && v[0] === '#'
       ? f.addColor(b.p, k).name(n)
       : typeof v === 'number'
         ? f.add(b.p, k, ...(OLIM[b.obj]?.[k] ? [...OLIM[b.obj][k], 0.01] : (RNG[k] ?? [0, Math.max(1, v * 4), 0.01]))).name(n)
         : 0;
 }
 f.add(rt, 'r', -180, 180, 1).name('Facing °');
}
function renderGrid() {
 const el = $('brushes');
 el.innerHTML = '';
 const list = BRUSHES.filter(b => catOf(b) === cat());
 if (applyMode())
  return (
   el.append(mk('div', { className: 'bgr' })),
   BRUSHES.filter(b => b.kind === 'place' && b.obj === sel.userData.kind).forEach(b => {
    const t = mk('div', { className: 'bt', title: 'Apply “' + b.name + '” to ' + sel.name }, [thumb(b), mk('span', { textContent: b.name })]);
    t.onclick = () => {
     Object.assign(sel.userData.p, structuredClone(b.p));
     build(sel);
     objPanel();
     commit();
    };
    el.lastChild.append(t);
   })
  );
 // like Photoshop's brush panel: recently used strip on top, a name filter, then the presets in collapsible groups (yours, built-in)
 const tile = (b, sm) => {
  const on = br().name === b.name,
   t = mk(
    'div',
    {
     className: 'bt' + (sm ? ' sm' : '') + (on ? ' on' : '') + (on && !same(b, br()) ? ' mod' : ''),
     title: b.name + (b.custom ? ' (yours)' : '') + (sm ? '' : ' · double-click to rename')
    },
    [thumb(on ? br() : b), ...(sm ? [] : [mk('span', { textContent: b.name })])]
   );
  t.onclick = () => useBrush(b);
  t.ondblclick = () => b.custom && renBR(b);
  return t;
 };
 const rec = BRREC.map(n => list.find(b => b.name === n))
   .filter(Boolean)
   .slice(0, 8),
  q = BRQ.toLowerCase(),
  f = list.filter(b => b.name.toLowerCase().includes(q));
 if (rec.length)
  el.append(
   mk(
    'div',
    { className: 'brec' },
    rec.map(b => tile(b, 1))
   )
  );
 const qi = mk('input', { type: 'search', className: 'bq', placeholder: 'Search brushes', value: BRQ });
 qi.oninput = () => {
  BRQ = qi.value;
  renderGrid();
  const n = $('brushes').querySelector('.bq');
  n.focus();
  n.setSelectionRange(n.value.length, n.value.length);
 };
 el.append(qi);
 [
  ['Yours', f.filter(b => b.custom)],
  ['Built-in', f.filter(b => !b.custom)]
 ].forEach(([g, L]) => {
  if (!L.length) return;
  const h = mk('div', { className: 'bg' + (BRCL.has(g) ? ' cl' : ''), textContent: g + ' (' + L.length + ')' });
  h.onclick = () => {
   BRCL.has(g) ? BRCL.delete(g) : BRCL.add(g);
   renderGrid();
  };
  el.append(h);
  if (!BRCL.has(g))
   el.append(
    mk(
     'div',
     { className: 'bgr' },
     L.map(b => tile(b))
    )
   );
 });
 if (!f.length) el.append(mk('div', { className: 'bg', textContent: 'No brush matches “' + BRQ + '”' }));
}
function renBR(b = BRUSHES.find(x => x.name === br().name)) {
 if (!b?.custom) return hint('Built-in presets keep their name: Save makes a copy you can rename');
 const n = prompt('Rename brush preset', b.name)?.trim();
 if (!n || n === b.name) return;
 if (BRUSHES.some(x => x.name === n)) return hint('A preset with that name exists');
 if (br().name === b.name) br().name = n;
 b.name = n;
 saveBR();
 renderBrushes('brush');
 optsUI();
}
export function newBR(src = br(), ask = 'Name for the new brush preset') {
 let n = prompt(ask, src.name + ' 2')?.trim();
 if (!n) return;
 while (BRUSHES.some(x => x.name === n)) n += ' 2';
 const b = { ...structuredClone(src), name: n, custom: true };
 delete b.edited;
 BRUSHES.push(b);
 B[catOf(b)] = structuredClone(b);
 saveBR();
 if (!['brush', 'sculpt', 'place', 'lake'].includes(curTool) && !isBL(sel)) setTool({ sculpt: 'sculpt', place: 'place', lake: 'lake' }[b.kind] ?? 'brush');
 else (renderBrushes('brush'), optsUI());
 hint(`Saved brush “${n}”`);
}
let BRREC = lsArr('fs-brush-recent'),
 BRQ = '',
 BRCL = new Set(); // recently used brush names (newest first), search text, collapsed groups
function useBrush(b) {
 BRREC = [b.name, ...BRREC.filter(n => n !== b.name)].slice(0, 24);
 localStorage.setItem('fs-brush-recent', JSON.stringify(BRREC));
 if (b.kind === 'place') {
  B.place = structuredClone(b);
  return setTool('place');
 }
 const tn = b.kind === 'sculpt' || b.kind === 'lake' ? b.kind : 'brush';
 B[tn === 'brush' ? 'paint' : tn] = structuredClone(b);
 if (curTool !== tn) setTool(tn);
 else {
  if (tool) tool.target = null;
  toolUI();
 }
}
function renderBrushes(which) {
 $('bFoot').style.display = which === 'people' ? 'none' : '';
 $('pBS').style.display = which === 'people' ? 'none' : '';
 if (which !== 'people') {
  renderGrid();
  ['bSave', 'bRen', 'bDel'].forEach(i => ($(i).style.display = applyMode() ? 'none' : ''));
  if (applyMode()) return ($('pBS').style.display = 'none');
  return bsUI();
 }
 const el = mk('div', { className: 'bgr' });
 $('brushes').replaceChildren(el);
 Object.entries(GROUPS).forEach(([name, members]) => {
  const t = mk('div', { className: 'bt' + (PP.variant === name ? ' on' : ''), title: name }, [thumb({ name, members }), mk('span', { textContent: name })]);
  t.onclick = () => {
   PP.variant = name;
   setTool('people');
  };
  el.append(t);
 });
}
$('bNew').onclick = () =>
 applyMode()
  ? newBR({ name: sel.name, kind: 'place', obj: sel.userData.kind, p: structuredClone(sel.userData.p), rot: 0 }, 'Save the selected object as a preset')
  : newBR();
$('bSave').onclick = () => {
 const i = BRUSHES.findIndex(x => x.name === br().name);
 if (i < 0 || !BRUSHES[i].custom) return newBR(br(), 'Built-in preset: save your version as');
 BRUSHES[i] = { ...structuredClone(br()), custom: true };
 saveBR();
 renderGrid();
 hint(`Saved “${br().name}”`);
};
$('bRen').onclick = () => renBR();
$('bDel').onclick = () => {
 const i = BRUSHES.findIndex(x => x.name === br().name);
 if (i < 0) return;
 const b = BRUSHES[i];
 if (!b.custom) {
  const d = BRUSHES0.find(x => x.name === b.name);
  B[catOf(b)] = structuredClone(d);
  hint('Built-in preset reset to default');
 } else {
  if (!confirm(`Delete brush preset “${b.name}”?`)) return;
  BRUSHES.splice(i, 1);
  saveBR();
  const nx = BRUSHES.find(x => catOf(x) === catOf(b));
  B[catOf(b)] = structuredClone(nx);
 }
 renderBrushes('brush');
 optsUI();
};
const TNAME = {
 move: 'Move',
 place: 'Place',
 people: 'People',
 brush: 'Forest brush',
 erase: 'Eraser',
 sculpt: 'Sculpt terrain',
 lake: 'Lake & ice',
 trail: 'Draw path',
 focus: 'Focus picker',
 cam: 'Camera',
 sketch: 'Sketch tree'
};
// Trees layer or single tree selected: quick Snow and Size, switch between the group and one tree
function treeOpts() {
 const q = treeQuick(),
  fin = f => (f.addEventListener('pointerup', q.done), f.addEventListener('change', q.done), f);
 return [
  fin(num('Snow', q.snow, 'v', 0, 1, 0.01)),
  fin(num(q.one ? 'Tree size' : 'Size', q.size, 'v', ...q.sizeR, 0.01)),
  ...(q.one ? [btn('New random shape', q.shape)] : [])
 ];
}
function birdOpts(o) {
 const path = flockRoute(o);
 const paths = flightPaths();
 const picker = mk('select', { ariaLabel: 'Flight path' }, [
  mk('option', { value: '', textContent: 'Free flight' }),
  ...paths.map(f => mk('option', { value: f.userData.uid, textContent: f.name }))
 ]);
 picker.value = path?.userData.uid ?? '';
 picker.onchange = () => setFlockPath(o, paths.find(f => String(f.userData.uid) === picker.value));
 const saveField = field => {
  field.addEventListener('pointerup', commit);
  field.addEventListener('change', commit);
  field.addEventListener('keydown', e => { if (e.key === 'Enter') commit(); });
  return field;
 };
 return [
  ...(paths.length ? [mk('label', { className: 'f' }, [document.createTextNode('Flight path'), picker])] : []),
  ...(path
   ? [
      btn('Edit path', () => select(path)),
      saveField(num('Flight time', o.userData.p, 't', ...OLIM.birds.t, 0.1, 's', () => build(o)))
     ]
   : [
      saveField(num('Height', flockHeight(o), 'value', 2, 300, 1, 'm')),
      btn('Reposition', () => repositionFlock(o)),
      btn('Draw flight path', () => startDraw(null, 'flight', o))
     ])
 ];
}
// Sketch tree: presets (icon = the drawn skeleton seen from the side), species and the growth sliders; edits regrow the selected sketch tree
function skOpts() {
 const sk = (o => o.userData.p.sk)(sel?.userData.p?.sk ? sel : { userData: { p: {} } }),
  ch = () => skApply(),
  ic = n => px => {
   const c = mk('canvas', { width: px, height: px }),
    g = c.getContext('2d'),
    K = SKPRE[n](),
    Q = K.S.map(s => smooth(s.P, 0.5)),
    m = Math.max(...Q.flat().map(q => Math.max(q[1], Math.abs(q[0]) * 1.6, Math.abs(q[2]) * 1.6))) || 1;
   g.fillStyle = '#20262c';
   g.fillRect(0, 0, px, px);
   g.strokeStyle = '#b8e07a';
   g.lineCap = 'round';
   Q.forEach((P, i) => {
    g.lineWidth = i ? 1.5 : 3;
    g.beginPath();
    P.forEach((q, j) => g[j ? 'lineTo' : 'moveTo'](px / 2 + (q[0] / m) * px * 0.42, px * 0.94 - (q[1] / m) * px * 0.86));
    g.stroke();
   });
   return c;
  },
  fin = f => (f.addEventListener('pointerup', ch), f.addEventListener('change', ch), f);
 return [
  pick('sketch', Object.keys(SKPRE).map(n => ({ id: n, name: n, icon: ic(n) })), SKT.pr || null, skPreset, 'Sketch presets'),
  pick('sketchsp', SKSP.map(n => ({ id: n, name: n })), SKT.sp, v => ((SKT.sp = v), ch(), optsUI()), 'Species'),
  fin(num('Gnarl', SKT, 'gn', 0, 2, 0.05)),
  fin(num('Fullness', SKT, 'fu', 0.3, 3, 0.05)),
  fin(num('Twigs', SKT, 'tw', 0.3, 3, 0.05)),
  fin(num('Snow', SKT, 'snow', 0, 1, 0.01)),
  fin(num('Seed', SKT, 'seed', 1, 999, 1)),
  btn('🎲', () => ((SKT.seed = 1 + Math.floor(Math.random() * 998)), ch(), optsUI()), 0, 'New seed'),
  dim(sk ? 'Drag from the tree for limbs · Alt-drag a loop for the crown outline' : 'Drag from the snow to draw a trunk')
 ];
}
export function optsUI() {
 const t = curTool,
  O = $('optL'),
  add = (...e) => O.append(...e),
  b = br(),
  re = () => {
   if (tool) tool.target = null;
   renderBrushes(t === 'people' ? 'people' : 'brush');
  };
 pkClose();
 O.innerHTML = '';
 if ($('app').classList.contains('rendering')) return add(btn('← Back to edit', backToEditor, 0, 'Esc'));
 if (t !== 'move') add(btn('← Back to Move', backToEditor, 0, 'Esc'));
 add(mk('span', { className: 'ti', innerHTML: document.querySelector(`#tools [data-t="${t}"]`).innerHTML + TNAME[t] }));
 if (t === 'sketch') return add(...(sel?.userData.p?.sk && !sel.userData.p.sk.g ? skOpts() : tdOpts(() => sel, o => (build(o), commit()))));
 if (t === 'move') {
  const kind = sel?.userData.kind;
  const flying = kind === 'birds' && sel.userData.p.kind === 'flying';
  if (sel) add(btn('Deselect', () => select(null), 0, 'Ctrl+D'));
  if (flying) add(...birdOpts(sel));
  if (kind === 'flight') {
   const drawn = sel.userData.p.path?.length > 1;
   if (drawn) add(btn('Add flock', () => flockOn(sel)));
   add(btn(drawn ? 'Redraw path' : 'Draw path', () => startDraw(sel)));
  }
  add(
   ...(!flockRoute(sel) ? [grp(
    ...[
     ['translate', 'Move', 'G'],
     ['rotate', 'Rotate', 'R'],
     ['scale', 'Scale', 'S']
    ].map(([m, l, k]) =>
     btn(
      l,
      () => {
       tc.setMode(m);
       tc.showY = tc.camera !== tcam || m !== 'translate';
       optsUI();
      },
      tc.mode === m,
      k
     )
    )
   )] : []),
   ...(sel?.userData.p?.sk ? skOpts() : sel?.userData.kind === 'trees' ? treeOpts() : []),
    ...(!flying && kind !== 'flight' ? [dim(kind === 'trees' ? 'Double-click a tree to edit it alone' : sel ? 'Drag the gizmo, or use the Properties panel' : 'Click an object or a layer to select it')] : [])
  );
 }
 if (t === 'place') {
  add(
   pick(
    'place',
    BRUSHES.filter(x => x.kind === 'place').map(x => ({ id: x.name, name: x.name, cat: { trees: 'Trees', scatter: 'Cover', prop: 'Props', birds: 'Birds' }[x.obj] ?? 'Other', tip: x.custom ? 'yours' : '', icon: px => thumb(x, px) })),
    B.place.name,
    v => useBrush(BRUSHES.find(x => x.name === v)),
    'Preset'
   ),
   ...(MODELS.size + MODELS.lazy.size ? [choose('Model', { m: '' }, 'm', ['', ...MODELS.keys(), ...MODELS.lazy.keys()], v => v && startPlace('model', { asset: v }, Math.PI))] : []),
   ...(tool?.airborne
     ? [num('Height', tool, 'height', 2, 300, 1, 'm', () => updatePlacePreview())]
    : [dim('Click in any view · R turns it · V to stop')])
  );
 }
 if (t === 'people')
  add(
   pick(
    'people',
    Object.entries(GROUPS).map(([name, members]) => ({ id: name, name, icon: px => thumb({ name, members }, px) })),
    PP.variant,
    v => ((PP.variant = v), setTool('people')),
    'Arrangement'
   ),
   num('Size', PP, 'scale', ...OLIM.group.scale, 0.01, '×', () => setTool('people')),
   num('Clothing darkness', PP, 'tone', 0, 1, 0.05, '', () => setTool('people')),
   mk('span', { className: 'd', textContent: '|' }),
   btn('Place one person…', async () => {
    const s = await personPose(PP);
    if (s) {
     Object.assign(PP, s);
     startPlace('person', { who: s.who, pose: s.pose, mirror: s.mirror, tone: s.tone }, Math.PI);
    }
   })
  );
 if (t === 'brush' || t === 'sculpt' || (t === 'move' && painted(sel))) {
  const ch = mk('button', { className: 'chip', title: 'Brush presets panel' }, [thumb(b, 48), b.name]);
  if (t === 'move') return add(ch, btn('Paint more', startPaint), dim('Brush settings are in the right panel'));
  ch.onclick = () => showBrushPane();
  add(
   ch,
   num('Size', b, 'size', 1, 80, 0.5, 'm', () => bsGui?.controllersRecursive().forEach(c => c.updateDisplay())),
   num('Hardness', b, 'hard', 0, 100, 1, '%', re)
  );
  if (t === 'sculpt') add(choose('Mode', b, 'mode', ['raise', 'lower', 'smooth', 'flatten']), num('Strength', b, 'strength', 1, 100, 1, '%'));
  else if (b.kind === 'trees')
   add(
    num('Spacing', b, 'spacing', 0.5, 40, 0.1, 'm', re),
    pick(
     'species',
     PRESETS.map(id => ({ id, name: id })),
     b.species,
     v => ((b.species = v), re(), optsUI()),
     'Species'
    ),
    num('Tree size', b, 'scale', ...OLIM.trees.scale, 0.01, '', re),
    num('Size jitter', b, 'vary', ...OLIM.trees.vary, 0.01, '', re)
   );
  else
   add(
    num('Spacing', b, 'spacing', 0.1, 10, 0.05, 'm', re),
    choose('Type', b, 'type', ['dry grass', 'reeds', 'branches', 'rocks'], re),
    num('Size', b, 'scale', ...OLIM.scatter.scale, 0.05, '×', re)
   );
  if (t === 'brush') add(btn('New group', re, 0, 'Next stroke starts a new layer'));
 }
 if (t === 'lake') lakeOpts(add, b);
 if (t === 'erase')
  add(num('Size', B.paint, 'size', 1, 80, 0.5, 'm'), choose('Erase', ER, 'what', ['Trees & cover', 'Trees', 'Cover']), dim('Erases painted trees and cover'));
 if (t === 'trail') {
  const k = tool?.k ?? DP.type,
   types = [
    ['trail', 'Trail', 'trail', 'Footprint trail: walkers leave tracks in the snow'],
    ['fence', 'Fence', 'wire fence', 'Posts and rails or wire along the path'],
    ['flight', 'Flight path', 'flight path', 'A camera or bird route flying above the snow'],
    ['river', 'River', 'river', 'Draw the river course: it follows a smooth curve through your points (replaces the procedural river)']
   ];
  if (!tool?.flock && !tool?.target) add(
   pick(
    'path',
    types.map(([id, name, ic, tip]) => ({ id, name, tip, icon: px => icon(PICON[ic], px) })),
    k,
    c => {
     DP.type = c;
     if (tool?.type === 'draw' && !tool.target) {
      tool.k = c;
      drawPreview();
       if (c === 'flight') hint('Click two or more points, then choose Finish path');
     }
     optsUI();
    },
    'Path type'
   )
  );
  if (k === 'trail')
   add(
    num('Walkers', TRL, 'walkers', 1, 4, 1),
    num('Stride', TRL, 'stride', ...OLIM.trail.stride, 0.01, 'm'),
    num('Depth', TRL, 'depth', 0.02, 0.3, 0.005, 'm'),
    num('Drag trench', TRL, 'drag', 0, 1, 0.01),
    num('Wander', TRL, 'wander', ...OLIM.trail.wander, 0.01),
    num('Age', TRL, 'age', 0, 1, 0.01)
   );
  if (k === 'fence')
   add(
    pick(
     'fence',
     FENCES.map(id => ({ id, name: id, icon: px => icon(PICON[id], px) })),
     DP.style,
     v => (DP.style = v) && optsUI(),
     'Style'
    ),
    num('Height', DP, 'height', ...OLIM.fence.height, 0.05, 'm'),
    num('Post spacing', DP, 'spacing', ...OLIM.fence.spacing, 0.1, 'm')
   );
  if (k === 'river')
   add(
    btn('Clear drawn course', clearRiver, 0, 'Go back to the procedural river course'),
    dim('The river follows your points; width and frozen are under World > Terrain')
   );
  if (k === 'flight')
   add(
    num('Height', tool?.fly === undefined ? DP : tool, 'fly', 2, 300, 1, 'm', drawPreview),
    ...(!tool?.target ? [btn(
     'Loop',
     () => {
      DP.loop = !DP.loop;
      optsUI();
     },
     DP.loop,
     'Close the new flight path into a loop'
    )] : []),
    btn('Finish path', finishDraw)
   );
 }
 if (t === 'focus') add(dim('Click what should be sharp in the camera view'));
 if (t === 'cam')
  add(
   num('Focal', S.cam, 'focal', 14, 300, 1, 'mm', () => {
    applyCam();
    sync();
   }),
   choose('Shutter', SHUTTER, 'v', SHUTTERS, () => {
    applyCam();
    sync();
    commit();
   }),
   btn(
    'Blur',
    () => {
     S.cam.mbPrev = !S.cam.mbPrev;
     applyCam();
     optsUI();
    },
    S.cam.mbPrev,
    'Preview motion blur while editing (Render always blurs)'
   ),
   num('Eye height', S.cam, 'eye', ...LIM.cam.eye, 0.01, 'm'),
   btn('Walk', () => $('walk').click(), S.cam.walk, 'Keep the camera at eye height above the snow'),
   btn(
    'Guides',
    () => {
     $('guide').click();
     optsUI();
    },
    guides
   ),
   dim('W A S D fly · Q E down/up · right-drag look · wheel zoom')
  );
}
// Properties is one inspector: with a brush tool it gets a Brush | Selection switch (brush presets + settings fold into it, no extra dock tabs)
let insV = 'brush',
 insHad = false;
function insApply() {
 const on = insHad;
 $('insSw').hidden = !on;
 $('insBr').hidden = !on || insV !== 'brush';
 $('props').style.display = on && insV === 'brush' ? 'none' : '';
 $('insSw').querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.v === insV));
}
function showBrushPane() {
 reveal('props');
 insV = 'brush';
 insApply();
}
$('insSw').onclick = e => {
 const v = e.target.dataset?.v;
 if (!v) return;
 insV = v;
 insApply();
};
export function toolUI() {
 document.querySelectorAll('#tools [data-t]').forEach(b => b.classList.toggle('on', b.dataset.t === curTool));
 const pb =
  ['brush', 'sculpt', 'place', 'lake'].includes(curTool) || (curTool === 'move' && (painted(sel) || placed(sel)))
   ? 'brush'
   : curTool === 'people'
     ? 'people'
     : null;
 $('pBS').style.display = pb === 'brush' && !applyMode() ? '' : 'none';
 $('pBrush').style.display = pb ? '' : 'none';
 if (pb && !insHad) insV = curTool === 'move' ? 'sel' : 'brush'; /* Move edits what you picked; the brush tools start on their brush */
 insHad = !!pb;
 insApply();
 if (pb) {
  $('pBrushT').textContent =
   pb === 'people'
    ? 'People'
    : applyMode()
      ? 'Presets · click to apply to selection'
      : ({ sculpt: 'Sculpt brushes', place: 'Place presets', lake: 'Lake & ice brushes' }[curTool] ?? 'Brushes');
  renderBrushes(pb);
 }
 optsUI();
}
