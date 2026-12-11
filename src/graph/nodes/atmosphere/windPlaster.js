/* atmosphere.windPlaster - wet snow stuck to the windward side of trunks and limbs, rime on the windward crown tips (main.js windK). Fine replacement of
   legacy.windPlaster with the same output; sinks/wind.js bakes the strengths into the tree geometry's vertex colours. Pure: no three.js.
   Inputs: `life` (legacy.life: the nature amount and the rime strength a.ri), `fog` (the S.fog section: { on, density }; unlinked = fog on at density 0.013, the default).
   Output `layers` = [{ sn, k: [bark, twig, rime] }] per stand (stands input). Output `plaster` = { on, wd, ri, fogOn, fogDensity, k0: [wood, twig, rime] for a layer with snow 1 }; the sink calls windK(wd, ri, fogOn, fogDensity, layerSnow) per tree layer. */
import { defineNode, bool, num } from '../../core/define.js';
import { T } from '../../core/types.js';
import { windK } from '../../lib/legacy.js';

export default defineNode({
 id: 'atmosphere.windPlaster',
 title: 'Wind Plaster',
 domain: 'atmosphere',
 version: 1,
 cost: 'fast',
 inputs: {
  life: T.Any,
  fog: T.Any,
  stands: T.Any,
  wind: bool(true),
  windAmt: num(0.7, { min: 0, max: 1 })
 },
 outputs: { plaster: T.Any, layers: T.Any },
 run(i) {
  const amount = i.life && typeof i.life.amount === 'number' ? i.life.amount : 1;
  const ri = i.life && typeof i.life.a?.ri === 'number' ? i.life.a.ri : 0.5 * amount;
  const fogOn = i.fog && typeof i.fog === 'object' ? !!i.fog.on : true;
  const fogDensity = i.fog && typeof i.fog.density === 'number' ? i.fog.density : 0.013;
  const wd = i.wind ? amount * i.windAmt : 0;
  const stands = Array.isArray(i.stands) ? i.stands : [];
  /* per tree layer: [bark, twig, rime] amounts for the layer's snow (sinks/wind.js windG bakes them with lib/plasterBake.js) */
  const layers = stands.map(s => ({ sn: s.sn ?? 0.5, k: windK(wd, ri, fogOn, fogDensity, s.sn ?? 0.5) }));
  return { plaster: { on: !!i.wind, wd, ri, fogOn, fogDensity, k0: windK(wd, ri, fogOn, fogDensity, 1) }, layers };
 }
});
