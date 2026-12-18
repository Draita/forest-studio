// App entry: the home screen (Photoshop-style start: New / Open and a gallery of saves) and the boot of the engine behind it.
// Nothing here imports three.js. index.html loads this file and it imports main.js last, so home is drawn while the engine (WebGPU, textures, generators) loads; picking or creating a scene waits on provide() and shows "Preparing…" only if the user was faster.
import { showTips } from './ui/tips.js';
import './style.css';
import { $, bg, fail, paint } from './ui/boot.js';
import { mk } from './lib/dom.js';
import { snowTile } from './lib/tiles.js';
import { gz } from './lib/gz.js';
import * as SP from './lib/saves.js';
addEventListener('contextmenu', e => e.target.closest?.('input, textarea, [contenteditable]') || e.preventDefault()); // no browser menu anywhere (home included, before the engine loads); text fields keep copy and paste

bg.hold = true;
const q = new URLSearchParams(location.search),
 skip = q.has('cap') || /^#scene=/.test(location.hash),
 T = (window.__fsT = { home: 0, engine: 0 });
let eng = null,
 dlg = null,
 root,
 prog,
 homeOpen = false,
 homeP = Promise.resolve(); // resolves once home is drawn and painted
// the procedural snow maps and the water ripple (snowgen.js) start building in workers now, so their ~13 s of noise overlap the engine's download and never block the page;
// snowmat.js and water.js await them. No worker (file:// page, an old browser): they are built here, as before
const job = name =>
 new Promise((ok, no) => {
  const w = new Worker(new URL('./snowgen.js', import.meta.url), { type: 'module' });
  w.onmessage = e => (w.terminate(), e.data ? ok(e.data) : no());
  w.onerror = no;
  w.postMessage({ url: import.meta.resolve('simplex-noise'), job: name });
 }).catch(async () => (await import('./snowgen.js')).JOBS[name]((await import('simplex-noise')).createNoise4D));
export const snowJob = job('snow'),
 rippleJob = job('ripple');
// the engine: src/main.js (imported at the end of this file) calls provide() with its API once it is ready
let ready;
const engineP = new Promise(r => (ready = r));
export const provide = m => {
 eng = m;
 T.engine = Math.round(performance.now());
 bg.hold = false;
 bg.fn = null;
 m.hooks.shown = hide;
 if (prog) {
  prog.classList.add('ok');
  prog.lastChild.textContent = 'Engine ready';
 }
 ready(m);
};
// run f(engine) once it is loaded; "Preparing…" covers the page only when the user got here first
const withEngine = async f => {
 if (!eng) {
  bg.hold = false;
  $('bootT').textContent = 'Preparing…';
  $('boot').classList.remove('off', 'busy');
  bg.fn = t => ($('bootT').textContent = t);
 }
 try {
  return f(await engineP);
 } catch (e) {
  $('boot').classList.add('off');
  fail('Could not start: ' + (e.message || e));
 }
};
const go = spec => withEngine(m => m.createScene(spec));
const openId = id => withEngine(m => m.openSave(id));

// ---------- New dialog ----------
const openNew = async tab => {
 if (!dlg) {
  const [th, { newDialog }, { SCENES }, pre] = await Promise.all([
   Promise.race([SP.thumbs().catch(() => ({})), new Promise(r => setTimeout(r, 1500, {}))]), // storage blocked or stalled (Brave Shields, an old tab holding the db): open without cached thumbnails instead of never
   import('./ui/newdlg.js') /* the dialog, the presets and the forest generator it previews: loaded on the first New…, not before home is drawn */,
   import('./scenes.js'),
   import('./scene-thumbs.json').then(m => m.default, () => ({})) /* the presets' thumbnails, committed: building every preset to draw them took minutes on a slow PC */
  ]),
  fresh = Object.fromEntries(Object.entries(pre).filter(([k, v]) => v.len === JSON.stringify(SCENES[k] ?? null).length)); /* a preset changed since keeps the engine-drawn one */
  dlg = newDialog(Object.fromEntries(Object.entries({ ...th, ...fresh }).map(([k, v]) => [k, v.data])));
  engineP.then(m => m.presetThumbs((k, d) => dlg.setThumb(k, d), fresh)).catch(() => {});
 }
 dlg.open(go, tab);
};

// ---------- file open ----------
const file = $('file');
$('load').onclick = () => file.click();
file.onchange = async e => {
 const f = e.target.files[0];
 e.target.value = '';
 if (!f) return;
 let st;
 try {
  const b = new Uint8Array(await f.arrayBuffer());
  st = JSON.parse(b[0] === 0x1f && b[1] === 0x8b ? await (await gz(b, new DecompressionStream('gzip'))).text() : new TextDecoder().decode(b));
  if (!st || typeof st !== 'object') throw new Error('empty');
 } catch (er) {
  return fail('Not a forest scene: ' + er.message);
 }
 withEngine(m => m.openState(f.name.replace(/\.(forest|json)$/i, ''), st));
};

// ---------- gallery ----------
const when = t => new Date(t).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });
let metas = [],
 filter = '',
 sort = 'new',
 autoOpen = false;
const confirmBox = (text, ok) =>
 new Promise(res => {
  const done = v => (b.remove(), res(v)),
   b = mk('div', { className: 'hc', onclick: e => e.target === b && done(false), onkeydown: e => e.key === 'Escape' && (e.stopPropagation(), done(false)) }, [
    mk('div', { className: 'hcb' }, [
     mk('p', { textContent: text }),
     mk('div', {}, [mk('button', { textContent: 'Cancel', onclick: () => done(false) }), mk('button', { className: 'prim danger', textContent: ok, onclick: () => done(true) })])
    ])
   ]);
  document.body.append(b);
  b.querySelector('.prim').focus();
 });
// a card: m = the newest save of the group, n = how many saves it stands for
const card = (m, n, ids) => {
 const name = mk('span', { className: 'cn', textContent: m.name || 'Untitled' }),
  th = m.thumb ? mk('img', { src: m.thumb, alt: '' }) : snowTile(m.id, 320, 200),
  act = (t, tip, f) => mk('button', { className: 'ca', textContent: t, title: tip, onclick: e => (e.stopPropagation(), f()) }),
  rename = () => {
   const i = mk('input', { value: m.name, className: 'rn', onclick: e => e.stopPropagation() }),
    end = async ok => {
     i.onblur = null;
     if (ok && i.value.trim()) await SP.rename(m.id, i.value.trim());
     refresh();
    };
   i.onkeydown = e => (e.stopPropagation(), e.key === 'Enter' ? end(true) : e.key === 'Escape' && end(false));
   i.onblur = () => end(true);
   name.replaceWith(i);
   i.select();
   i.focus();
  },
  acts = mk('div', { className: 'cas' }, [
   m.auto ? null : act('✎', 'Rename', rename),
   act('⧉', 'Duplicate as a named save', async () => (await SP.dup(m.id), refresh())),
   act('✕', n > 1 ? 'Delete these ' + n + ' autosaves' : 'Delete', async () => {
    if (await confirmBox(n > 1 ? `Delete ${n} autosaves of “${m.name}”? This cannot be undone.` : `Delete “${m.name}”? This cannot be undone.`, 'Delete')) {
     for (const id of ids) await SP.del(id);
     refresh();
    }
   })
  ].filter(Boolean));
 return mk('div', { className: 'hcard', tabIndex: 0, title: 'Open ' + (m.name || ''), onclick: () => openId(m.id), onkeydown: e => e.key === 'Enter' && e.target === e.currentTarget && openId(m.id) }, [
  mk('div', { className: 'ht' }, [th, n > 1 ? mk('b', { className: 'badge', textContent: '+' + (n - 1), title: n + ' autosaves of this scene' }) : null, acts].filter(Boolean)),
  mk('div', { className: 'hi' }, [name, mk('em', { textContent: when(m.t) + (m.trees ? ' · ' + m.trees.toLocaleString() + ' trees' : '') })])
 ]);
};
const order = a => {
 const s = { new: (x, y) => y.t - x.t, name: (x, y) => (x.name || '').localeCompare(y.name || ''), trees: (x, y) => (y.trees || 0) - (x.trees || 0) }[sort];
 return a.slice().sort(s);
};
const draw = () => {
 const f = filter.toLowerCase(),
  hit = m => !f || (m.name || '').toLowerCase().includes(f),
  named = metas.filter(m => !m.auto && hit(m)),
  // consecutive autosaves of one scene (same sid) collapse into one card
  groups = [];
 for (const m of metas.filter(m => m.auto && hit(m))) {
  const g = groups.find(g => g.m.sid && g.m.sid === m.sid);
  g ? (g.n++, g.ids.push(m.id)) : groups.push({ m, n: 1, ids: [m.id] });
 }
 const more = metas.length > 12,
  last = metas.find(m => m.auto);
 $('hBar').style.display = more ? '' : 'none';
 $('hCont').style.display = last || eng?.hasScene() ? '' : 'none';
 $('hCont').textContent = eng?.hasScene() ? 'Back to the editor' : 'Continue last session';
 $('hCont').title = eng?.hasScene() ? 'Close the home screen' : last ? 'Open “' + last.name + '” from ' + when(last.t) : '';
 const rec = $('hRec'),
  au = $('hAuto'),
  agrid = mk('div', { className: 'hg' }, order(groups.map(g => g.m)).map(m => groups.find(g => g.m === m)).map(g => card(g.m, g.n, g.ids)));
 rec.replaceChildren(...(named.length ? order(named).map(m => card(m, 1, [m.id])) : [mk('p', { className: 'hempty', textContent: f ? 'No saves match “' + filter + '”.' : 'No saved scenes yet. Use File → Save point in the editor to keep one here, or press New… to start.' })]));
 $('hAutoH').firstChild.textContent = (autoOpen ? '▾ ' : '▸ ') + 'Autosaves';
 $('hAutoH').lastChild.textContent = groups.length ? groups.length + (groups.length > 1 ? ' scenes' : ' scene') : '';
 au.replaceChildren(...(autoOpen ? (groups.length ? [agrid] : [mk('p', { className: 'hempty', textContent: 'Autosaves of the scene you work on collect here.' })]) : []));
 $('hAutoH').style.display = metas.some(m => m.auto) ? '' : 'none';
 au.style.display = metas.some(m => m.auto) ? '' : 'none';
};
const refresh = async () => {
 metas = await SP.list();
 draw();
};
const show = async () => {
 if (eng) await eng.flush();
 await refresh();
 homeOpen = true;
 root.classList.add('open');
 dlg?.close();
};
function hide() {
 homeOpen = false;
 root?.classList.remove('open');
 setTimeout(showTips, 1200); /* first visit to the editor: the 4-step tip card, once */
}
const cont = async () => {
 if (eng?.hasScene()) return hide();
 const last = metas.find(m => m.auto) ?? (await SP.list()).find(m => m.auto);
 if (last) openId(last.id);
};

// ---------- shell ----------
const bindMenu = () => {
 $('mNew').onclick = () => openNew();
 $('mHome').onclick = $('mHomeL').onclick = () => show();
};
bindMenu();
addEventListener('keydown', e => {
 const k = e.key.toLowerCase(),
  c = e.ctrlKey || e.metaKey;
 if (c && k === 'n') (e.preventDefault(), openNew());
 else if (!eng && c && k === 'o') (e.preventDefault(), file.click()); /* main.js binds these two once the engine is loaded */
 else if (!eng && c && e.altKey && k === 's') (e.preventDefault(), show());

});
if (skip) {
 // ?cap=1 / #scene=Name: no home screen, straight into the latest autosave or the named preset
 bg.hold = false;
 root = mk('div');
 engineP.then(async m => {
  const { SCENES } = await import('./scenes.js'),
   name = decodeURIComponent((location.hash.match(/^#scene=(.*)/) || [])[1] || ''),
   last = name ? null : (await SP.list()).find(s => s.auto);
  if (last) await m.openSave(last.id);
  else await m.createScene({ type: 'preset', name: name in SCENES ? name : 'Return Home' });
 });
} else {
 prog = mk('div', { className: 'hprog' }, [mk('i'), mk('span', { textContent: 'Loading the engine…' })]);
 bg.fn = t => (prog.lastChild.textContent = t);
 root = mk('div', { id: 'home', className: 'open' }, [
  mk('div', { className: 'hrail' }, [
   mk('div', { className: 'hlogo' }, [mk('span', { className: 'logo', textContent: 'Fs' }), mk('b', { textContent: 'Forest Studio' })]),
   mk('button', { className: 'prim', id: 'hNew', textContent: 'New…', title: 'Start a new scene (Ctrl Alt N)', onclick: () => openNew() }),
   mk('button', { textContent: 'Open file…', title: 'Open a .forest scene file (Ctrl O)', onclick: () => file.click() }),
   mk('button', { id: 'hCont', textContent: 'Continue last session', onclick: cont }),
   mk('span', { className: 'grow' }),
   prog
  ]),
  mk('div', { className: 'hmain' }, [
   mk('div', { className: 'hhead' }, [
    mk('h2', { textContent: 'Recent' }),
    mk('div', { id: 'hBar' }, [
     mk('input', { type: 'search', placeholder: 'Search saves', oninput: e => ((filter = e.target.value), draw()) }),
     mk(
      'select',
      { title: 'Sort', onchange: e => ((sort = e.target.value), draw()) },
      [['new', 'Newest'], ['name', 'Name'], ['trees', 'Most trees']].map(([v, t]) => mk('option', { value: v, textContent: t }))
     )
    ])
   ]),
   mk('div', { id: 'hRec', className: 'hg' }),
   mk('div', { id: 'hAutoH', className: 'hsec', onclick: () => ((autoOpen = !autoOpen), draw()) }, [mk('span'), mk('em')]),
   mk('div', { id: 'hAuto' })
  ])
 ]);
 document.body.append(root);
 homeOpen = true;
 homeP = refresh().then(() => (T.home = Math.round(performance.now()))).then(paint);
 $('hNew').focus();
}
// the engine loads once home is drawn and painted: home is the page's entry, so the engine's module graph (three.js, the generators, ~250 files) no longer holds back the first paint
homeP.catch(() => {}).then(() => import('./main.js'));
