/*
 * output/scene - collects the domain outputs of the world (terrain, water, sky, atmosphere, snow, trees, ground, foliage, wind) in one place: the one node a sink / exporter / tracer bridge
 * can read the whole scene from. Pure pass-through: it only gathers what is linked (unlinked domains stay out), nothing is copied or changed.
 *   scene    { terrain?, water?, sky?, atmosphere?, snow?, trees?, ground?, foliage?, wind? }   the linked values as they came in
 *   domains  the names that are present (a stable order)
 */
import { defineNode } from '../../core/define.js';
import { T } from '../../core/types.js';

export const DOMAINS = ['terrain', 'water', 'sky', 'atmosphere', 'snow', 'trees', 'ground', 'foliage', 'wind'];

export default defineNode({
 id: 'output.scene',
 title: 'Scene Output',
 domain: 'output',
 version: 1,
 cost: 'fast',
 inputs: Object.fromEntries(DOMAINS.map(d => [d, T.Any])),
 outputs: { scene: T.Any, domains: T.Any },
 run(i) {
  const scene = {};
  for (const d of DOMAINS) if (i[d] !== undefined && i[d] !== null) scene[d] = i[d];
  return { scene, domains: Object.keys(scene) };
 }
});
