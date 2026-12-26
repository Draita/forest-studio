/* Macro world hub (plan 2a-2e, 3a). Runs macroGrid in a dedicated module worker, picks the window (wx, wz, L0), builds the sampler,
   caches the grid in IndexedDB and feeds the height paths through field.js MF. Main thread only (Vite worker import).
   macro = { grid, S: sampler, world: S.world + L0, ver }; onMacro(fn) calls fn(macro) after each rebuild.
   mx = extra grids the chunk material reads: sun shadow and wind exposure (501^2, 1 lit / exposed). */
import MacroW from './worker.js?worker&inline';
import { sampler, pickWindow } from './sample.js';
import { N, HALF, CELL, withAt, plain } from './height.js';
import { MF } from './field.js';
import { ringH } from './horizon.js';
import { windowRiver, windowRivers } from './rivers.js';
import { setAtmos } from './atmos.js';
import { S } from '../state.js';

export const macro = { grid: null, S: null, world: null, ver: 0, hz: null, H: null }; /* hz = horizon grid (2g), H(x, z) = its height in scene space (null without it) */
export const mx = { shadow: null, expo: null, fine: null, fineN: 0, sky: null }; /* fine: the sun shadow at 5 m (Uint8, 255 lit, fineN x fineN), null until the refine after the coarse 501^2 one; sky: the baked sky view (skyview.js) of the published grid, { v: Uint8Array, n, cell } or null until the worker has it */
const subs = new Set();
const shadeSubs = new Set();
const hzSubs = new Set();
export const onHorizon = fn => (hzSubs.add(fn), () => hzSubs.delete(fn));
export const onShade = fn => (shadeSubs.add(fn), () => shadeSubs.delete(fn));
export const onMacro = fn => (subs.add(fn), () => subs.delete(fn));
const skySubs = new Set();
export const onSky = fn => (skySubs.add(fn), () => skySubs.delete(fn));

const CODE = 167; /* bump when height.js output changes: invalidates cached grids */
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
let wk = null;
let wkKey = null; /* gkey of the grid the worker holds (set when the grid / load message is posted: the worker runs messages in order) */
let seq = 0;
const pend = new Map();
const call = msg =>
 new Promise((ok, no) => {
  if (!wk) {
   wk = new MacroW();
   wk.onmessage = ({ data }) => {
    const p = pend.get(data.id);
    pend.delete(data.id);
    data.error ? p?.[1](new Error(data.error)) : p?.[0](data);
   };
   wk.onerror = e => pend.forEach(p => p[1](new Error(e.message || 'macro worker error')));
  }
  const id = ++seq;
  pend.set(id, [ok, no]);
  wk.postMessage({ ...msg, id });
 });

/* world off: the worker and its grid go; the next build makes a new one (pending calls of cancelled builds never settle) */
const stopWk = () => {
 wk?.terminate();
 wk = null;
 wkKey = null;
 pend.clear();
};
/* the worker must march / horizon the grid g: reload it when it holds another one */
const sync = g => {
 if (wkKey === g.key) return null;
 wkKey = g.key;
 return call({ type: 'load', g: plain(g) });
};

/* IndexedDB cache by hash of the grid inputs (own database: the scene store stays untouched) */
const idb = () =>
 new Promise((ok, no) => {
  const r = indexedDB.open('forest-studio-macro', 1);
  r.onupgradeneeded = () => r.result.createObjectStore('grid');
  r.onsuccess = () => ok(r.result);
  r.onerror = () => no(r.error);
 });
const gkey = w => [CODE, w.seed, w.mtnH, w.mtnScale, w.erosion].join('|');
const cget = async k => {
 try {
  const d = await idb();
  return await new Promise(ok => {
   const q = d.transaction('grid').objectStore('grid').get(k);
   q.onsuccess = () => ok(q.result || null);
   q.onerror = () => ok(null);
  });
 } catch {
  return null;
 }
};
const cput = async (k, g) => {
 try {
  const d = await idb();
  const st = d.transaction('grid', 'readwrite').objectStore('grid');
  st.clear(); /* one world is enough */
  st.put(g, k);
 } catch {}
};

/* compass degrees for the marches: the sun vector is (sin azim, cos azim) in x, z, the wind slider is the (cos, sin) angle in x, z */
const sunArgs = () => [(180 - S.sun.azim + 360) % 360, S.sun.elev];
const sunRad = () => +(0.27 + 1.0 * (1 - Math.min(1, Math.max(0, S.sun?.intensity ?? 1)))).toFixed(2); /* the sun disc's half angle: 0.27 deg in a full sun, wider with a weaker (hazy, overcast) one */
let fineTm = 0;
/* the sharp shadow follows the coarse one once the sun has stood still for 350 ms (a drag of the slider shows the coarse result at once) */
const refineShadow = sk => {
 clearTimeout(fineTm);
 fineTm = setTimeout(async () => {
  try {
   const r = await call({ type: 'sunfine', sun: sunArgs(), rad: sunRad() });
   if (shK !== sk) return;
   mx.fine = r.fine;
   mx.fineN = r.n;
   shadeSubs.forEach(f => f());
  } catch {}
 }, 350);
};
const windArgs = () => ((Math.atan2(Math.cos((S.wind.dir * Math.PI) / 180), -Math.sin((S.wind.dir * Math.PI) / 180)) * 180) / Math.PI + 360) % 360;
const bilG = (a, x, z) => {
 const u = clamp((x + HALF) / CELL, 0, N - 1.001);
 const v = clamp((z + HALF) / CELL, 0, N - 1.001);
 const i = u | 0;
 const j = v | 0;
 const fx = u - i;
 const fz = v - j;
 const c = j * N + i;
 return (a[c] * (1 - fx) + a[c + 1] * fx) * (1 - fz) + (a[c + N] * (1 - fx) + a[c + N + 1] * fx) * fz;
};
const setHz = (hz, g, wx, wz, L0) => {
 macro.hz = hz;
 macro.H = hz ? (x, z) => ringH(hz, g, x + wx, z + wz) - L0 : null;
};
const publish = (g, W, wx, wz, L0, hz) => {
 setHz(hz, g, wx, wz, L0);
 macro.grid = g;
 macro.world = { ...W, wx, wz, L0 };
 macro.S = sampler(g, { wx, wz, L0 });
 const M = macro.S.M;
 MF.key = g.hash + '|' + wx + ',' + wz;
 const SS = macro.S;
 MF.lyr = {
  treeline: W.treeline, snowline: W.snowline, cover: W.cover, L0, expo: (x, z) => (mx.expo ? bilG(mx.expo, x + wx, z + wz) : 1),
  scree: SS.scree, /* G15: rubble below cliffs (layerCol) */
  /* G9: windthrow 0..1 at a window xz (floor logs fall downwind there) and the downwind angle, radians in xz (S.wind.dir is where the wind comes from, as in the exposure march) */
  windthrow: (x, z) => { const r = SS.region(x, z); return r.kind === 'windthrow' ? r.disturbance : 0; },
  downwind: () => (S.wind.dir * Math.PI) / 180 + Math.PI
 };
 setAtmos(g, wx, wz, L0, W.snowline, W.lowCloud ?? 0.3, hz); /* phase 5: valley fog base + low cloud band */
 MF.riv = windowRiver(g, wx, wz); MF.rivs = windowRivers(g, wx, wz); /* the other runs and courses in the window (rivers.js windowRivers) */ /* 3b: the macro river the window carves (its riverPath), null when none crosses it */
 MF.M = M; /* last: every height path reads M only once the layers are there */
 macro.ver = ++MF.ver;
 subs.forEach(f => f(macro));
 hzSubs.forEach(f => f());
};
const off = () => {
 macro.S = macro.world = macro.grid = macro.hz = macro.H = null;
 if (!MF.M) return;
 MF.M = MF.lyr = MF.riv = MF.rivs = null;
 setAtmos(null);
 macro.ver = ++MF.ver;
 subs.forEach(f => f(macro));
 hzSubs.forEach(f => f());
};

let busy = 0;
/* (re)build the world from S.world: grid (cache or worker), window pick, shadow + exposure, then publish. A newer call wins */
let fullBusy = false;
let shK = null; /* grid key + sun + wind of the shadow / exposure grids in mx */
let shadeAgain = false;
export async function buildWorld(force, shadeOnly) {
 const W = S.world;
 if (!W.on) {
  ++busy;
  fullBusy = false;
  stopWk();
  return off();
 }
 /* a shade-only request never cancels or downgrades a full build: it reruns after it */
 if (shadeOnly && fullBusy) return void (shadeAgain = true);
 const me = ++busy;
 if (!shadeOnly) fullBusy = true;
 try {
  await run(W, me, force, shadeOnly);
 } finally {
  if (me === busy && !shadeOnly) {
   fullBusy = false;
   if (shadeAgain) ((shadeAgain = false), buildWorld(false, true).catch(e => console.error('macro world', e)));
  }
 }
}
async function run(W, me, force, shadeOnly) {
 const k = gkey(W);
 let g = !force && macro.grid && macro.grid.key === k ? macro.grid : null;
 if (!g) {
  const c = !force && (await cget(k));
  if (me !== busy) return;
  wkKey = k;
  if (c) {
   await call({ type: 'load', g: c });
   g = withAt(c);
  } else {
   g = withAt((await call({ type: 'grid', world: W })).g);
   cput(k, plain(g));
  }
  g.key = k;
 } else await sync(g);
 if (me !== busy) return;
 const sk = [k, ...sunArgs(), windArgs(), sunRad()].join();
 if (sk !== shK) {
  mx.fine = null;
  const sh = await call({ type: 'shade', sun: sunArgs(), wind: windArgs() });
  if (me !== busy) return;
  mx.shadow = sh.shadow;
  mx.expo = sh.expo;
  shK = sk;
  refineShadow(sk);
 }
 /* sun / wind only: new shadow and exposure textures, no publish (no chunk rebuild, no forest reset) */
 if (shadeOnly && MF.M && macro.grid === g) return shadeSubs.forEach(f => f());
 let wx = W.wx;
 let wz = W.wz;
 if (wx == null || wz == null) {
  const p = pickWindow(g);
  wx = W.wx = p.wx;
  wz = W.wz = p.wz;
 }
 /* the sampler's altitude, also after a pick (pickWindow's L0 is bilinear) */
 const L0 = sampler(g, { wx, wz }).alt(0, 0);
 const hz = (await call({ type: 'horizon', world: W, wx, wz })).hz;
 if (me !== busy) return;
 publish(g, W, wx, wz, L0, hz);
 startSky(g, k);
}
/* the sky view of this terrain, on the macro worker after the world is up (terrain only: a new grid key recomputes it, the sun, weather and camera never do) */
let skyKey = null;
function startSky(g, k) {
 if (skyKey === k && mx.sky) return;
 skyKey = k;
 mx.sky = null;
 skySubs.forEach(f => f(null));
 call({ type: 'sky' }).then(r => {
  if (skyKey !== k || macro.grid !== g || !r.sky) return;
  mx.sky = r.sky;
  skySubs.forEach(f => f(r.sky));
 }).catch(e => console.error('macro sky view', e));
}

/* sliders: rebuild 600 ms after the last change. repick: a new grid picks a new window */
let dbT = 0;
let pendingFull = false; /* sticky until the debounce fires: a sun / wind change in the window must not swallow a pending full update */
export const worldChanged = (repick = false, shadeOnly = false) => {
 if (repick) S.world.wx = S.world.wz = null;
 if (!shadeOnly) pendingFull = true;
 clearTimeout(dbT);
 dbT = setTimeout(() => {
  const full = pendingFull;
  pendingFull = false;
  buildWorld(false, !full).catch(e => console.error('macro world', e));
 }, 600);
};
/* Horizon peaks slider (2g): only the horizon grid and its mesh, no chunk rebuild */
let hzT = 0;
export const horizonChanged = () => {
 clearTimeout(hzT);
 hzT = setTimeout(async () => {
  const g0 = macro.grid;
  const w0 = macro.world;
  if (!S.world.on || !g0) return;
  const { wx, wz, L0 } = w0;
  await sync(g0);
  const hz = (await call({ type: 'horizon', world: S.world, wx, wz })).hz;
  if (!S.world.on || macro.grid !== g0 || macro.world !== w0) return;
  setHz(hz, g0, wx, wz, L0);
  hzSubs.forEach(f => f());
 }, 300);
};
/* the sun or the wind moved: only the shadow and exposure grids */
export const reshade = () => (macro.grid && S.world.on ? buildWorld(false, true) : undefined);
