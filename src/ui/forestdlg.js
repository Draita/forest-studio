// "Random forest…" dialog: a few options, a seed and Generate. Options are remembered in localStorage. Styled inline (CSS variables of the app), no stylesheet edits.
import { mk } from '../lib/dom.js';

const KEY = 'forestOpts';
const SEL = {
 area: [
  [150, '150 m'],
  [300, '300 m'],
  [600, '600 m'],
  [900, '900 m']
 ],
 shape: [
  ['rolling', 'Rolling'],
  ['flat', 'Flat'],
  ['round hill', 'Round hill'],
  ['ridge', 'Ridge'],
  ['valley', 'Valley'],
  ['basin', 'Basin'],
  ['random', 'Random']
 ],
 water: [
  ['none', 'None'],
  ['river', 'River'],
  ['lake', 'Lake'],
  ['both', 'River and lake']
 ],
 mix: [
  ['spruce', 'Spruce'],
  ['mixed', 'Mixed'],
  ['broadleaf', 'Broadleaf'],
  ['birch', 'Birch']
 ]
};
const LAB = { area: 'Map size', trees: 'Trees', shape: 'Terrain', water: 'Water', mix: 'Species', snow: 'Snow', clearings: 'Clearings' };
let D = null;

export function forestDialog(def, go) {
 let saved = {};
 try {
  saved = JSON.parse(localStorage.getItem(KEY) || '{}');
 } catch {}
 const v = { ...def, ...saved };
 if (!D) {
  const st = mk('style', {
   textContent:
    '#rfd{position:fixed;inset:0;z-index:20;display:none;place-items:center;background:#0006}#rfd.open{display:grid}' +
    '#rfd .b{width:380px;padding:14px 16px;background:var(--panel);border:1px solid #161616;border-radius:6px;box-shadow:0 18px 60px #000c;font:12px "Segoe UI",system-ui,sans-serif;color:var(--text)}' +
    '#rfd h3{margin:0 0 10px;font-size:13px}#rfd label{display:grid;grid-template-columns:90px 1fr 54px;gap:8px;align-items:center;margin:6px 0}' +
    '#rfd select,#rfd input[type=number]{grid-column:2/4;background:#1d1d1d;color:inherit;border:1px solid #444;border-radius:3px;padding:3px 5px}#rfd input[type=range]{width:100%}' +
    '#rfd .w{min-height:32px;margin:8px 0;color:#e0b56a}#rfd .w.r{color:#e07a6a}#rfd .bt{display:flex;gap:8px;justify-content:flex-end}'
  });
  D = { root: mk('div', { id: 'rfd' }), st };
  document.head.append(st);
  document.body.append(D.root);
 }
 const f = {},
  root = D.root,
  box = mk('div', { className: 'b', role: 'dialog' }),
  warn = mk('div', { className: 'w' }),
  seed = mk('input', { type: 'number', min: 0, max: 99999, step: 1, value: Math.floor(Math.random() * 100000) }),
  upd = () => {
   const n = +f.trees.value;
   warn.className = 'w' + (n > 4000 ? ' r' : '');
   warn.textContent = n > 4000 ? 'Render may fail: this many trees can exhaust memory in the path tracer.' : n > 2500 ? 'The editor gets slow and renders take long above 2500 trees.' : '';
   f.trees.nextSibling.textContent = n;
   f.snow.nextSibling.textContent = (+f.snow.value).toFixed(2);
   f.clearings.nextSibling.textContent = (+f.clearings.value).toFixed(2);
  },
  row = (k, el) => {
   f[k] = el;
   el.oninput = upd;
   return mk('label', {}, [mk('span', { textContent: LAB[k] }), el, ...(el.type === 'range' ? [mk('span')] : [])]);
  },
  sel = k => {
   const e = mk('select', {}, SEL[k].map(([a, b]) => mk('option', { value: a, textContent: b })));
   e.value = v[k];
   return row(k, e);
  },
  rng = (k, a, b, s) => row(k, mk('input', { type: 'range', min: a, max: b, step: s, value: v[k] })),
  close = () => root.classList.remove('open');
 const ok = mk('button', { textContent: 'Generate' }),
  cn = mk('button', { textContent: 'Cancel' });
 box.append(
  mk('h3', { textContent: 'Random forest' }),
  sel('area'),
  rng('trees', 50, 6000, 50),
  sel('shape'),
  sel('water'),
  sel('mix'),
  rng('snow', 0, 1, 0.05),
  rng('clearings', 0, 1, 0.05),
  mk('label', {}, [mk('span', { textContent: 'Seed' }), seed]),
  warn,
  mk('div', { className: 'bt' }, [cn, ok])
 );
 root.replaceChildren(box);
 upd();
 cn.onclick = close;
 root.onkeydown = e => {
  if (e.key === 'Escape') close();
  if (e.key === 'Enter' && e.target.tagName !== 'BUTTON') ok.click();
 };
 ok.onclick = () => {
  const o = { area: +f.area.value, trees: +f.trees.value, shape: f.shape.value, water: f.water.value, mix: f.mix.value, snow: +f.snow.value, clearings: +f.clearings.value };
  localStorage.setItem(KEY, JSON.stringify(o));
  close();
  go(Math.max(0, Math.floor(+seed.value) || 0), o);
 };
 root.classList.add('open');
 ok.focus();
}
