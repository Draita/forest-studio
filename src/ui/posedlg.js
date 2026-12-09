// Pose dialog, in the manner of a Photoshop filter dialog: library on the left, a big live preview, options and OK/Cancel
// on the right. Enter = OK, Esc = Cancel, arrows walk the grid, double-click a pose = OK, drag the title bar to move it.
import { mk } from '../lib/dom.js';
import * as THREE from 'three/webgpu';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { poseLib, drawPose } from '../gen/pose.js';

let D = null,
 V = null,
 cur = null; // DOM (built once), 3D view, the open dialog

function dom() {
 if (D) return D;
 const q = s => D.root.querySelector(s);
 const root = mk('div', {
  id: 'pdlg',
  innerHTML: `<div class="pd" role="dialog" aria-modal="true">
  <div class="pdT"><span></span><b title="Cancel (Esc)">✕</b></div>
  <div class="pdB">
   <div class="pdL"><input type="search" placeholder="Search poses" spellcheck="false"><div class="pdC"></div></div>
   <div class="pdG" tabindex="0"></div>
   <div class="pdR">
    <div class="pdBtn"><button class="ok">OK</button><button class="cn">Cancel</button></div>
    <div class="pdV"><canvas></canvas><i>Loading…</i><em>Drag to orbit · scroll to zoom</em></div>
    <div class="pdN"></div>
    <div class="pdO"></div>
   </div>
  </div></div>`
 });
 document.body.append(root);
 D = { root };
 Object.assign(D, {
  title: q('.pdT span'),
  x: q('.pdT b'),
  search: q('input'),
  cats: q('.pdC'),
  grid: q('.pdG'),
  ok: q('.ok'),
  cn: q('.cn'),
  cv: q('canvas'),
  wait: q('.pdV i'),
  name: q('.pdN'),
  opts: q('.pdO'),
  box: q('.pd')
 });
 // move the dialog by its title bar
 q('.pdT').onpointerdown = e => {
  if (e.target === D.x) return;
  const r = D.box.getBoundingClientRect(),
   ox = e.clientX - r.left,
   oy = e.clientY - r.top;
  const mv = ev => {
   D.box.style.left = Math.max(0, Math.min(innerWidth - 80, ev.clientX - ox)) + 'px';
   D.box.style.top = Math.max(0, Math.min(innerHeight - 30, ev.clientY - oy)) + 'px';
   D.box.style.transform = 'none';
  };
  const up = () => {
   removeEventListener('pointermove', mv);
   removeEventListener('pointerup', up);
  };
  addEventListener('pointermove', mv);
  addEventListener('pointerup', up);
 };
 return D;
}

async function view() {
 if (V) return V;
 const renderer = new THREE.WebGPURenderer({ canvas: D.cv, antialias: true });
 await renderer.init();
 renderer.toneMapping = THREE.ACESFilmicToneMapping;
 renderer.setPixelRatio(Math.min(2, devicePixelRatio));
 const scene = new THREE.Scene();
 scene.background = new THREE.Color('#3a3a3a');
 scene.add(new THREE.HemisphereLight('#e6edf5', '#4a443e', 2.2));
 const key = new THREE.DirectionalLight('#fff4e6', 2.6);
 key.position.set(2.5, 4, 3);
 scene.add(key);
 const rim = new THREE.DirectionalLight('#cfe0ff', 1.4);
 rim.position.set(-3, 2.5, -3);
 scene.add(rim);
 const floor = new THREE.Mesh(new THREE.CircleGeometry(1, 48).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: '#4a4a4a', roughness: 1 }));
 scene.add(floor);
 const cam = new THREE.PerspectiveCamera(28, 1, 0.05, 100),
  ctl = new OrbitControls(cam, D.cv);
 ctl.enableDamping = true;
 ctl.enablePan = false;
 const holder = new THREE.Group();
 scene.add(holder);
 return (V = { renderer, scene, cam, ctl, holder, floor, h: 0 });
}

function frame(h) {
 // keep the user's orbit angle; refit the distance when the size changes
 const { cam, ctl, floor } = V,
  d = ((h * 1.15) / Math.tan((cam.fov * Math.PI) / 360)) * 0.55,
  dir = V.h ? cam.position.clone().sub(ctl.target).normalize() : new THREE.Vector3(0.45, 0.12, 1).normalize();
 ctl.target.set(0, h * 0.5, 0);
 cam.position.copy(ctl.target).addScaledVector(dir, d);
 ctl.minDistance = h * 0.6;
 ctl.maxDistance = h * 8;
 floor.scale.setScalar(h * 0.55);
 V.h = h;
 ctl.update();
}

// opts: { title, state: { pose, mirror, who?, tone?, height? }, figures?: [[value, label]], tone?: bool, height?: bool, asModelled?: bool,
//         preview: state => Object3D | null (null while loading), change?: state => void }  → Promise<state | null>
export async function poseDialog(opts) {
 if (cur) return null;
 dom();
 const L = poseLib(),
  st = { ...opts.state },
  start = { ...opts.state };
 const list = [...(opts.asModelled ? [{ id: '', name: 'As modelled', cat: 'Basic' }] : []), ...(L?.poses ?? [])],
  cats = ['All', ...new Set(list.map(p => p.cat))];
 if (!list.some(p => p.id === st.pose)) st.pose = list[0]?.id ?? '';
 let cat = 'All',
  items = [],
  done,
  busy = false;
 const out = new Promise(r => (done = r));
 D.title.textContent = opts.title ?? 'Pose';
 D.search.value = '';
 // categories
 const catUI = () => {
  D.cats.innerHTML = '';
  for (const c of cats) {
   const n = c === 'All' ? list.length : list.filter(p => p.cat === c).length,
    e = mk('div', { className: 'pc' + (c === cat ? ' on' : '') }, [mk('span', { textContent: c }), mk('em', { textContent: n })]);
   e.onclick = () => {
    cat = c;
    catUI();
    gridUI();
   };
   D.cats.append(e);
  }
 };
 // the grid of stick figures
 const gridUI = () => {
  const s = D.search.value.trim().toLowerCase();
  D.grid.innerHTML = '';
  items = list.filter(p => (cat === 'All' || p.cat === cat) && (!s || (p.name + ' ' + p.cat).toLowerCase().includes(s)));
  if (!items.length) D.grid.append(mk('div', { className: 'pdE', textContent: 'No poses match.' }));
  for (const p of items) {
   const cv = mk('canvas', { width: 128, height: 160 });
   try {
    drawPose(cv, p.id, { mirror: st.mirror });
   } catch {}
   const e = mk('div', { className: 'pt' + (p.id === st.pose ? ' on' : ''), title: p.name + (p.src ? ' — ' + p.src : '') }, [
    cv,
    mk('span', { textContent: p.name })
   ]);
   e.dataset.id = p.id;
   e.onclick = () => choose(p.id);
   e.ondblclick = () => {
    choose(p.id);
    finish(true);
   };
   D.grid.append(e);
  }
 };
 const sel = () => D.grid.querySelector(`.pt[data-id="${CSS.escape(st.pose)}"]`);
 const choose = id => {
  st.pose = id;
  D.grid.querySelectorAll('.pt.on').forEach(e => e.classList.remove('on'));
  const e = sel();
  e?.classList.add('on');
  e?.scrollIntoView({ block: 'nearest' });
  show();
 };
 // options column
 const optUI = () => {
  D.opts.innerHTML = '';
  const row = (label, el) => D.opts.append(mk('label', { className: 'po' }, [mk('span', { textContent: label }), el]));
  if (opts.figures) {
   const seg = mk('div', { className: 'seg' });
   for (const [v, l] of opts.figures) {
    const b = mk('button', { textContent: l, className: st.who === v ? 'on' : '' });
    b.onclick = () => {
     st.who = v;
     optUI();
     show();
    };
    seg.append(b);
   }
   row('Figure', seg);
  }
  const mir = mk('input', { type: 'checkbox', checked: !!st.mirror });
  mir.onchange = () => {
   st.mirror = mir.checked;
   gridUI();
   show();
  };
  row('Mirror (swap left and right)', mir);
  if (opts.height) {
   const n = mk('input', { type: 'number', min: 0.1, max: 50, step: 0.01, value: (+st.height).toFixed(2) });
   n.oninput = () => {
    if (+n.value > 0) {
     st.height = +n.value;
     show();
    }
   };
   row('Height (m)', n);
  }
  if (opts.tone) {
   const r = mk('input', { type: 'range', min: 0, max: 1, step: 0.01, value: st.tone ?? 0 });
   r.oninput = () => {
    st.tone = +r.value;
    show();
   };
   row('Clothing darkness', r);
  }
 };
 // live preview: the dialog's own view, and the scene object itself when editing one
 let tries = 0;
 const show = () => {
  const p = list.find(x => x.id === st.pose);
  D.name.innerHTML = p ? `<b>${p.name}</b><span>${p.cat}${p.src ? ' · ' + p.src : ''}</span>` : '';
  opts.change?.({ ...st });
  if (!V) return;
  V.holder.clear();
  const o = opts.preview({ ...st });
  D.wait.style.display = o ? 'none' : '';
  if (!o) {
   clearTimeout(tries);
   tries = setTimeout(show, 300);
   return;
  }
  V.holder.add(o);
  const b = new THREE.Box3().setFromObject(o),
   h = Math.max(0.2, b.max.y - b.min.y, (b.max.x - b.min.x) * 0.8);
  if (Math.abs(h - V.h) > V.h * 0.15 || !V.h) frame(h);
 };
 const finish = ok => {
  if (!cur) return;
  cur = null;
  clearTimeout(tries);
  removeEventListener('keydown', key, true);
  removeEventListener('resize', fit);
  D.root.classList.remove('open');
  V?.renderer.setAnimationLoop(null);
  V?.holder.clear();
  if (!ok) opts.change?.({ ...start });
  done(ok ? { ...st } : null);
 };
 const key = e => {
  if (!cur) return;
  e.stopPropagation();
  const inText = e.target === D.search || e.target.type === 'number';
  if (e.key === 'Escape') {
   e.preventDefault();
   if (inText && D.search.value && e.target === D.search) {
    D.search.value = '';
    gridUI();
   } else finish(false);
   return;
  }
  if (e.key === 'Enter') {
   e.preventDefault();
   return finish(true);
  }
  if (/^Arrow/.test(e.key) && !(inText && /Left|Right/.test(e.key))) {
   e.preventDefault();
   const es = [...D.grid.querySelectorAll('.pt')];
   if (!es.length) return;
   let i = es.findIndex(x => x.dataset.id === st.pose);
   const cols = Math.max(1, es.filter(x => x.offsetTop === es[0].offsetTop).length);
   i = i < 0 ? 0 : Math.max(0, Math.min(es.length - 1, i + { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -cols, ArrowDown: cols }[e.key]));
   choose(es[i].dataset.id);
  }
  if ((e.ctrlKey || e.metaKey) && e.key === 'f') {
   e.preventDefault();
   D.search.focus();
   D.search.select();
  }
 };
 const fit = () => {
  if (!V) return;
  const r = D.cv.parentElement.getBoundingClientRect();
  V.renderer.setSize(r.width, r.height, false);
  V.cam.aspect = r.width / r.height;
  V.cam.updateProjectionMatrix();
 };
 D.search.oninput = () => {
  if (D.search.value && cat !== 'All') {
   cat = 'All';
   catUI();
  }
  gridUI();
 };
 D.ok.onclick = () => finish(true);
 D.cn.onclick = D.x.onclick = () => finish(false);
 D.root.onpointerdown = e => {
  if (e.target === D.root) {
   D.box.classList.remove('nudge');
   void D.box.offsetWidth;
   D.box.classList.add('nudge');
  }
 }; // modal: a click outside just nudges it
 cur = { finish };
 catUI();
 gridUI();
 optUI();
 D.box.style.cssText = '';
 D.root.classList.add('open');
 addEventListener('keydown', key, true);
 addEventListener('resize', fit);
 D.ok.focus();
 requestAnimationFrame(() => sel()?.scrollIntoView({ block: 'center' }));
 if (busy) return out;
 busy = true;
 try {
  await view();
 } catch (e) {
  D.wait.textContent = 'No 3D preview: ' + e.message;
 }
 if (cur && V) {
  fit();
  V.h = 0;
  show();
  V.renderer.setAnimationLoop(() => {
   V.ctl.update();
   V.renderer.render(V.scene, V.cam);
  });
 } else if (cur) show();
 return out;
}
export const poseDialogOpen = () => !!cur;
