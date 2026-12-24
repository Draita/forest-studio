/* ground.frostPlace - rime tint strength and icicle points, no three.js (lib/frostPlace.js, identical to gen/frost.js iceLife / frostTints, see tools/graph/ground-frost-check.mjs).
   ground.frost stays the settings node (S.nature.rime, collected by legacy.life); this one turns life + fog + the scene into data the sink builds meshes from.
   Inputs: life (legacy.life output: a.ri rime strength), fog ({ on, density }), stands (the layers' snow is averaged: icicles only while sn > .05), seed,
           jobs / cam / ht / wet (the host's `ground` env: props and rocks near the camera as plain arrays, see gen/frost.js iceJobs; without them no icicles).
   Outputs: tint = { k }  grass / reed / fence rime strength 0..1 (min(1, ri x fog factor)),  icicles = { pts, amt }  [[x, y, z, maxLen, seed]] to hang. */
import { defineNode, num } from '../../core/define.js';
import { T } from '../../core/types.js';
import { sstep } from '../../../lib/util.js';
import { icePoints } from '../../lib/frostPlace.js';
import { legacyHost } from '../../lib/legacyHost.js';
import RIME from '../../lib/rime.json' with { type: 'json' };

export default defineNode({
 id: 'ground.frostPlace',
 title: 'Rime Placement',
 domain: 'ground',
 version: 1,
 cost: 'slow',
 inputs: { life: T.Any, fog: T.Any, stands: T.Any, env: T.Any, seed: num(0, { min: 0, max: 1e9 }) },
 outputs: { tint: T.Any, icicles: T.Any },
 run(i) {
  const ri = i.life && typeof i.life.a?.ri === 'number' ? i.life.a.ri : 0;
  const fogOn = i.fog && typeof i.fog === 'object' ? !!i.fog.on : true;
  const fd = i.fog && typeof i.fog.density === 'number' ? i.fog.density : 0.013;
  const k = Math.min(1, ri * (fogOn ? sstep(RIME.fog[0], RIME.fog[1], fd) : 0));
  const st = Array.isArray(i.stands) ? i.stands : [];
  const sn = st.length ? st.reduce((s, l) => s + (l.sn ?? 0.5), 0) / st.length : 0.5;
  const env = i.env ?? legacyHost().ground?.();
  const amt = Math.min(1, ri * sn * 1.6);
  const pts = env?.jobs && ri && sn > 0.05 ? icePoints({ jobs: env.jobs, cam: env.cam, ht: env.ht, wet: env.wet, amt, seed: env.iceSeed ?? i.seed }) : [];
  return { tint: { k }, icicles: { pts, amt } };
 }
});
