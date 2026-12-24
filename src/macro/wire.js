/* Macro world wiring for main.js (plan 2c, 2e): the GUI folder, the camera / fog / far-hill switches that follow the world on or off, and the ground march.
   Everything here is a no-op while S.world.on is false, so the scene behaves exactly as before. */
import { S, LIM } from '../state.js';
import { ecam, pcam, tcam, ctlT } from '../view.js';
import { fogWorld } from '../fog.js';
import { MF } from './field.js';
import { macro, onMacro, buildWorld, worldChanged, horizonChanged } from './world.js';
import { initMacro } from './chunks.js';
import { initRing } from './ring.js';
import { initRiverPaint } from './riverPaint.js';
import { initRocks } from './rockMesh.js';
import { initFloor } from './floor.js';
import { setCloud } from './atmos.js';

/* top camera height: 200 m over the highest macro or horizon peak in scene y (altitude - L0) with the world, else the usual 600 */
export const topY = () => (MF.M ? Math.max(S.world.mtnH, 250 + (S.world.horizonH ?? 2800)) - (macro.world?.L0 ?? 0) + 200 : 600);

/* height for the ground march: the window's rendered Ht inside it, the macro M' beyond; 90 km reach with the world (the ring corners sit at ~84.9 km) */
export const groundH = Ht => (MF.M ? (x, z) => (Math.max(Math.abs(x), Math.abs(z)) < 450 ? Ht(x, z) : macro.H && Math.max(Math.abs(x + macro.world.wx), Math.abs(z + macro.world.wz)) > 5000 ? macro.H(x, z) : (macro.S?.top ?? MF.M)(x, z)) : Ht);
export const groundFar = () => (MF.M ? 90000 : 1500);
export const traceFar = () => (MF.M ? 16000 : 6000);

/* called once from main.js after the terrain exists. rebuild = buildTerrain, refog = applyFog */
let redraw = () => {};
export function wireMacro({ scene, Ht, tCol, farHills, rebuild, refog, dirty }) {
 redraw = () => dirty('scene');
 initMacro({ scene, Ht, tCol });
 initRing(scene);
 initRiverPaint();
 initRocks(scene);
 initFloor(scene);
 onMacro(() => {
  const on = !!MF.M;
  farHills.visible = !on;
  ecam.far = pcam.far = on ? 90000 : 3000; /* past the square horizon ring's corners (~84.9 km) */
  ecam.updateProjectionMatrix();
  pcam.updateProjectionMatrix();
  tcam.far = on ? topY() - (150 - macro.world.L0) + 200 : 1500; /* down to 200 m under the macro floor (altitude 150) */
  tcam.position.y = on ? topY() : 600;
  tcam.updateProjectionMatrix();
  ctlT.minZoom = on ? 0.006 : 0.05;
  fogWorld(on);
  refog();
  rebuild();
  dirty('scene');
 });
 if (S.world.on) buildWorld().catch(e => console.error('macro world', e));
}

/* GUI: the World folder rows (2e) */
export function worldGui(parent, freeze) {
 const f = parent.addFolder('World (10 km)');
 const W = S.world;
 const L = LIM.world;
 const ch = (repick = false) => () => worldChanged(repick);
 f.add(W, 'on')
  .name('10 km world')
  .onChange(() => worldChanged());
 f.add(W, 'size', ...L.size, 100).name('Size (m)').onChange(ch(true));
 f.add(W, 'seed', 0, 9999, 1).name('World seed').onChange(ch(true));
 f.add(W, 'mtnH', ...L.mtnH, 10).name('Mountain height (m)').onChange(ch(true));
 f.add(W, 'mtnScale', ...L.mtnScale, 0.05).name('Mountain scale').onChange(ch(true));
 f.add(W, 'erosion', ...L.erosion, 0.01).name('Erosion').onChange(ch(true));
 f.add(W, 'treeline', ...L.treeline, 10).name('Treeline (m)').onChange(ch());
 f.add(W, 'snowline', ...L.snowline, 10).name('Snowline (m)').onChange(ch());
 f.add(W, 'horizonH', ...L.horizonH, 50).name('Horizon peaks (m)').onChange(horizonChanged);
 f.add(W, 'cover', ...L.cover, 0.01).name('Forest cover').onChange(ch());
 f.add(W, 'lowCloud', ...L.lowCloud, 0.01).name('Low cloud').onChange(v => (setCloud(v), redraw())); /* phase 5: the band above the snowline */
 /* wx, wz are null until the window placement picks them: the sliders show 0 then */
 const win = { get wx() { return W.wx ?? 0; }, set wx(v) { W.wx = v; }, get wz() { return W.wz ?? 0; }, set wz(v) { W.wz = v; } };
 f.add(win, 'wx', -4000, 4000, 20).name('Window X (m)').onChange(ch());
 f.add(win, 'wz', -4000, 4000, 20).name('Window Z (m)').onChange(ch());
 /* plan 4a: after the build, the window trees come from the macro rule */
 f.add({ go: () => buildWorld(true).then(() => macro.S && freeze?.()) }, 'go').name('Generate world');
 f.close();
 return f;
}
export { macro };
