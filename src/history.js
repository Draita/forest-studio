import { ui } from './ui/bridge.svelte.js';
import {
 natSync,
 autosave,
 tool,
 curTool,
 endTool,
 cancelStroke,
 del,
 addObj,
 build,
 buildTerrain,
 applySky,
 applySun,
 applyRender,
 applyCam,
 layout,
 dirty,
 world,
 sync,
 outline,
 renderShots,
 select,
 sel,
 setTool,
 swaySync
} from './main.js';
import { worldChanged } from './macro/world.js';
import { flushNow } from './graph/ui/wire.js';
import { applyArt } from './film.js';
import { fogVis2m, AIR, applyFog, buildSnow, applyClouds } from './fog.js';
import { pcam, ctlC, objs } from './view.js';
import { S, clampS } from './state.js';
import { createGraph } from './graph/core/graph.js';
import { sched } from './graph/core/scheduler.js';
import { st, store, replace as replaceGraph, useHistory, isEdited, settle } from './graph/ui/store.svelte.js';

// ---------- undo / redo: JSON snapshots, restored by diff so only changed objects rebuild ----------
// The world graph is part of the snapshot (S.graph = its JSON once it was edited), so sculpt, panel and Node Graph edits share this one history:
// graph/ui/store.svelte.js undo / redo / commit go through useHistory below instead of keeping their own stacks.
const gj = { k: '', g: null, j: '' };
export const graphHook = {
 /* the graph's JSON is kept until the store fires again (st.pv) or the world merged S into it (world.rev): a commit without a graph change does not stringify it */
 get: () => {
  if (!isEdited()) return S.graph;
  const k = st.pv + ':' + world.rev() + ':' + (store.g.nodes.length | 0);
  if (gj.k !== k || gj.g !== store.g) ((gj.k = k), (gj.g = store.g), (gj.j = JSON.stringify(store.g)));
  return gj.j;
 },
 set: j => {
  world.setGraph(j ? JSON.parse(j) : createGraph(1), true);
  replaceGraph(world.graph(), !!j);
 }
};
export let hist = [],
 hi = -1,
 pp = {},
 hovS = null;
addEventListener('pointermove', e => (hovS = e.target.closest?.('.surf')), true);
// split view: Ctrl+Z over a pane undoes only that pane's kind of change (camera pane: camera pose/settings, top pane: everything else), newer changes to the other kind stay.
// Applied as a new history step; pp[p] walks each pane's cursor back so repeated presses keep going instead of toggling
const part = (st, p) => JSON.stringify(p === 'c' ? [st.s.cam, st.cam] : [{ ...st.s, cam: 0 }, st.o]);
// a brush / sculpt / lake stroke still held (Ctrl+Z, the Undo button, pointer released outside the window): finish it as its own step first, so undo takes back exactly that stroke; true if it changed nothing (the press only ends it)
/* a graph edit not committed yet (wire.js's 180 ms flush, the store's 350 ms commit): committed first, so undo takes back that edit, not the one before it */
const settleGraph = () => {
 flushNow();
 settle();
 commit();
};
const midStroke = () => {
 if (!tool?.on) return false;
 const h0 = hi;
 cancelStroke();
 return hi === h0;
};
export function undoPane(p) {
 if (midStroke()) return;
 settleGraph();
 const H = [],
  P = i => (H[i] ??= JSON.parse(hist[i])); /* parsed as the walk reaches them, not all 100 steps */
 let j = Math.min(pp[p] ?? hi, hi);
 while (j > 0 && part(P(j), p) === part(P(j - 1), p)) j--;
 if (j <= 0) return;
 const st = JSON.parse(snap()),
  b = P(j - 1);
 p === 'c' ? Object.assign(st, { cam: b.cam, s: { ...st.s, cam: b.s.cam } }) : Object.assign(st, { o: b.o, s: { ...b.s, cam: st.s.cam } });
 restore(st);
 const k = pp;
 commit();
 pp = { ...k, [p]: j - 1 };
}
const snap = () =>
 JSON.stringify({
  s: S,
  cam: [pcam.position.toArray(), ctlC.target.toArray()],
  o: objs.children.map(o => [o.userData.uid, o.userData.kind, o.userData.p, o.position.toArray(), o.rotation.y, o.scale.x, o.name])
 });
// realism warnings: combinations of individually plausible settings that never occur together in a photo; shown as a chip in the status bar
export function realism() {
 const V = S.fog.on ? fogVis2m(S.fog.density) : AIR,
  f = S.snowfall,
  sn = S.sun,
  w = [];
 if (sn.intensity > 1.2 && V < 80) w.push(`Strong sun through ${Math.round(V)} m fog: fog this thick hides the sun, lower Sun strength`);
 if (sn.elev < 3 && sn.intensity > 1) w.push('Sun on the horizon is dim and warm: lower Sun strength');
 if (f.on && sn.intensity > 1.2 && sn.elev > 8) w.push('Falling snow under bright sun: snow falls from overcast skies');
 if (f.on && f.count > 8000 && V > 300) w.push('Heavy snowfall with clear air: heavy snow brings haze, lower Visibility');
 if (V < 60 && S.art.contrast > 1.3) w.push('High contrast in thick fog: fog flattens contrast, lower Contrast');
 ui.warn = w;
}
let pushT = 0,
 tn = []; /* the tree layer count of each history step, beside hist: the amend check below parsed two whole snapshots per commit */
const noGraph = h => ((h = JSON.parse(h)), delete h.s.graph, JSON.stringify(h));
export function commit() {
 natSync();
 realism();
 S.graph = graphHook.get();
 const s = snap();
 if (s === hist[hi]) return;
 const n = objs.children.filter(o => o.userData.kind === 'trees').length;
 /* the graph's own follow-up to a step that added or removed a tree layer (its group appears a moment later) belongs to that step: amend it, one Ctrl+Z undoes both */
 if (performance.now() - pushT < 3000 && hi > 0 && tn[hi] !== tn[hi - 1] && noGraph(s) === noGraph(hist[hi])) {
  hist[hi] = s;
  autosave();
  return;
 }
 pp = {};
 hist.splice(hi + 1);
 tn.splice(hi + 1);
 hist.push(s);
 tn.push(n);
 if (hist.length > 100) (hist.shift(), tn.shift());
 hi = hist.length - 1;
 pushT = performance.now();
 autosave();
 sched.request('slow', () => world.warm(), 'warm');
}
/* a loaded scene starts a new history. The store's edited flag stays as the load left it (wire.js synced() set the scene's graph): cleared, hist[0] held graph '' and an undo back to it swapped in a blank graph for the scene's saved one */
export function resetHist() {
 hist = [];
 tn = [];
 hi = -1;
}
export function undo(dir) {
 if (midStroke()) return false;
 settleGraph();
 pp = {};
 const j = hi + (dir || -1);
 if (j < 0 || j >= hist.length) return false;
 hi = j;
 restore(JSON.parse(hist[j]));
 autosave();
 return true;
}
export const counts = () => [hi, hist.length - 1 - hi];
useHistory({ commit, undo, counts });
function restore(st) {
 const t0 = tool && curTool;
 endTool();
 const ch = Object.keys(st.s).filter(k => JSON.stringify(S[k]) !== JSON.stringify(st.s[k])),
  terr = ch.includes('terrain');
 for (const k of ch) (Array.isArray(st.s[k]) || typeof st.s[k] !== 'object' ? (S[k] = st.s[k]) : Object.assign(S[k], st.s[k]));
 clampS(...ch);
 /* the graph first: the terrain and object rebuilds below evaluate the restored graph, not the one being replaced */
 if (ch.includes('graph')) graphHook.set(S.graph);
 const have = new Map(objs.children.map(o => [o.userData.uid, o])),
  keep = new Set(st.o.map(r => r[0]));
 let mv = false; /* an object came, went or moved: the falling snow (gen/weather.js reads the crowns) rebuilds */
 have.forEach((o, u) => keep.has(u) || ((mv = true), del(o)));
 for (const [uid, kind, p, pos, rot, sc, name] of st.o) {
  const o = have.get(uid);
  if (!o) {
   mv = true;
   addObj(kind, p, pos, rot, sc, uid).name = name;
   continue;
  }
  o.name = name;
  if (JSON.stringify([o.userData.p, o.position.toArray(), o.rotation.y, o.scale.x]) === JSON.stringify([p, pos, rot, sc])) continue;
  mv = true;
  o.userData.p = p;
  o.position.fromArray(pos);
  o.rotation.y = rot;
  o.scale.setScalar(sc);
  if (!terr) build(o);
 }
 if (terr) {
  buildTerrain();
  applyFog();
 }
 pcam.position.fromArray(st.cam[0]);
 ctlC.target.fromArray(st.cam[1]);
 pcam.lookAt(ctlC.target);
 const fn = {
  sky: applySky,
  sun: applySun,
  fog: applyFog,
  clouds: applyClouds,
  render: applyRender,
  art: applyArt,
  snowfall: buildSnow,
  world: () => worldChanged(),
  wind: swaySync,
  cam: () => {
   applyCam();
   layout();
  }
 };
 ch.forEach(k => fn[k]?.());
 if (!ch.includes('snowfall') && S.snowfall.on && (terr || mv)) buildSnow();
 natSync();
 dirty('cam');
 sync();
 outline();
 renderShots();
 select(objs.children.includes(sel) ? sel : null);
 if (t0 && t0 !== 'focus' && t0 !== 'cam') setTool(t0);
}
