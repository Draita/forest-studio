import { sstep } from '../lib/util.js';
import { frostTints, iceLife, icicleMesh, frostPT } from '../gen/frost.js';
import { S, LIM } from '../state.js';
import { pcam, objs } from '../view.js';
import { Ht } from '../terrainField.js';
import { NAT, wet, LIFE } from '../main.js';

// rime on grass / reed tips and fence faces, icicles (frost.js); icicles only while there is snow, scaled by the nature amount
export function frostLife() {
 const a = NAT(),
  f = S.fog.on ? sstep(0.003, 0.03, S.fog.density) : 0;
 frostTints(objs, Math.min(1, a.ri * f));
 let sn = 0,
  n = 0;
 objs.traverse(o => {
  const p = o.userData.wp;
  p && ((sn += p.snow ?? 0.5), n++);
 });
 sn = n ? sn / n : 0.5;
 if (a.ri && sn > 0.05) {
  const m = iceLife({ objs, cam: pcam.position, Ht, wet, amt: Math.min(1, a.ri * sn * 1.6), seed: S.terrain.seed * 53 + (S.nature.reroll | 0) });
  m && LIFE.add(m);
 }
}
// rime tint and icicles from ground.frostPlace outputs (tint { k }, icicles { pts }); the sink calls this
export function frostPlaced({ tint, icicles }) {
 frostTints(objs, tint.k);
 const m = icicleMesh(icicles.pts);
 m && LIFE.add(m);
}
// registry entry (src/features.js): defaults, limits and GUI rows per state section, the LIFE builder, the path-tracer switch
export default {
 key: 'frost',
 defaults: { nature: { rime: 0.5 } },
 lim: { nature: { rime: [0, 1] } },
 gui: {
  nature: (f, n) => {
   f.add(n, 'rime', ...LIM.nature.rime, 0.01).name('Rime and icicles');
  }
 },
 life: frostLife,
 pt: frostPT
};
