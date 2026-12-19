/*
 * sinks/layerView.js - the eye / solo / strength of the Layers panel (ui/store.svelte.js st.layers) applied to what the sinks built.
 *
 *   initLayerView({ roots, scene, wake })   roots = { layerKey: () => [Object3D...] } (lazy: the sinks replace their meshes)
 *   applyLayerView()                        hide the roots of a hidden layer (and restore them), scale material opacity by the strength; sky: scene.backgroundIntensity
 * Nothing is lost: the visibility / material values a layer had are kept in userData and put back when the layer is shown at full strength again.
 * A sink that rebuilds its meshes while a layer is hidden is hidden again by the next applyLayerView() (it runs on every store change and shortly after the rebuild).
 * The atmosphere layer (fog and snowfall have no object of their own) is only a UI state for now.
 */
import { subscribe, layerVisible, layerStrength, LAYERS, st, store } from '../ui/store.svelte.js';
import { S } from '../../state.js';

let H = null,
 timer = 0;
const KEY = '_lv';

function setVisible(o, on) {
 const s = o.userData[KEY];
 if (!on) {
  if (!s) o.userData[KEY] = { v: o.visible };
  o.visible = false;
 } else if (s) {
  o.visible = s.v;
  delete o.userData[KEY];
 }
}
function setStrength(o, k) {
 o.traverse(c => {
  const ms = c.material ? (Array.isArray(c.material) ? c.material : [c.material]) : [];
  for (const m of ms) {
   const b = (m.userData._lvm ??= { o: m.opacity, t: m.transparent, w: m.depthWrite });
   if (k >= 0.999) {
    if (m.opacity !== b.o || m.transparent !== b.t) ((m.opacity = b.o), (m.transparent = b.t), (m.depthWrite = b.w), (m.needsUpdate = true));
    continue;
   }
   const op = b.o * k;
   if (m.opacity !== op || !m.transparent) ((m.opacity = op), (m.transparent = true), (m.depthWrite = false), (m.needsUpdate = true));
  }
 });
}

export function applyLayerView() {
 if (!H) return;
 for (const l of LAYERS) {
  const on = layerVisible(l.k),
   k = layerStrength(l.k);
  if (l.k === 'sky') {
   if (H.scene) H.scene.backgroundIntensity = on ? k * (S.sky.intensity ?? 1) : 0; /* sinks/sky.js sets the sky intensity; the strength scales it */
   continue;
  }
  for (const o of H.roots[l.k]?.() ?? []) {
   setVisible(o, on);
   setStrength(o, on ? k : 1);
  }
 }
 H.wake?.();
}

export function initLayerView(hooks) {
 if (H) return;
 H = hooks;
 /* the sinks rebuild about 200 ms after an edit: apply again once they are done */
 let sig = -1;
 subscribe(() => {
  const n = store.layersRev,
   plain = !LAYERS.some(l => !st.layers[l.k].eye || st.layers[l.k].solo || st.layers[l.k].op < 1);
  const changed = n !== sig;
  sig = n;
  if (changed) applyLayerView();
  /* nothing hidden or faded: nothing for a rebuild to undo */
  if (plain) return;
  clearTimeout(timer);
  timer = setTimeout(applyLayerView, 400);
 });
}
