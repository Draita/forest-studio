/*
 * legacy.js - pure helpers shared by the phase 0 legacy wrapper nodes and their sinks (no three.js, runs in Node).
 *
 * Legacy nodes compute the plan (what to build, with which arguments and seeds); the sinks in src/graph/sinks/ run today's builders
 * (treeGeo, buildFloor, the feature life() functions, lodInst) on that plan through an injected `host` object.
 */
import { sstep } from '../../lib/util.js';
import { SPECIES_PRESETS, SPECIES_REAL, isConifer, isBroadleaf } from './species.js';
import RIME from './rime.json' with { type: 'json' };

/* species handled by gen/trees.js growBroad / growConifer, and the ez-tree only presets */
export const CUSTOM_SP = ['Ash', 'Aspen', 'Birch', 'Oak', 'Pine', 'Alder', 'Beech', 'Hornbeam'];
export const TREE_PRESETS = CUSTOM_SP.flatMap(s => ['Large', 'Medium', 'Small'].map(z => `${s} ${z}`));
/* species added as a template only (lib/species.js) */
TREE_PRESETS.push(...SPECIES_PRESETS.filter(s => !TREE_PRESETS.includes(s)));
export const EZ_PRESETS = ['Bush 1', 'Bush 2', 'Bush 3'];
/* REAL heights (m) of gen/trees.js, copied so nodes stay free of three.js */
export const REAL = { 'Birch Large': 20, 'Birch Medium': 14, 'Birch Small': 6, 'Ash Large': 22, 'Ash Medium': 14, 'Ash Small': 6, 'Aspen Large': 20, 'Aspen Medium': 12, 'Aspen Small': 5, 'Oak Large': 20, 'Oak Medium': 12, 'Oak Small': 6, 'Pine Large': 26, 'Pine Medium': 16, 'Pine Small': 7, 'Alder Large': 20, 'Alder Medium': 12, 'Alder Small': 5, 'Beech Large': 28, 'Beech Medium': 16, 'Beech Small': 6, 'Hornbeam Large': 18, 'Hornbeam Medium': 11, 'Hornbeam Small': 5, 'Bush 1': 2.2, 'Bush 2': 1.8, 'Bush 3': 1.3, Trellis: 2.5 };
for (const [k, h] of Object.entries(SPECIES_REAL)) REAL[k] ??= h;
export const CON = isConifer;
export const KIND_BARK = '#4b4640';

const r1 = v => Math.round(v * 10) / 10;

/*
 * Variant plan of one 'trees' layer: the pure arithmetic at the top of main.js builders.trees (lines ~1682-1721).
 * p = KIND.trees.p fields (preset, count, seed, scale, twigs, snow, branches, bark, pts?, sk?), total = trees in the whole scene (caps the variant count).
 * Each variant is the argument tuple of treeGeo(preset, seed, twigs, snow, base, hh, cls, sk, br); `base` (bark colour or null) is chosen by the sink, which knows the bark textures.
 */
export function treePlan(p, total = 0) {
 const preset = p.preset;
 const hw = (REAL[preset] ?? 12) * p.scale;
 const hq = hw < 3 ? 10 : 2;
 const hh = Math.abs(p.scale - 1) > 0.15 && p.scale > 0 ? Math.max(0.2, Math.round(hw * hq) / hq) : 0;
 const pts = p.pts;
 const N = pts?.length ?? p.count;
 const V = p.sk ? 1 : Math.min(Math.max(N, 1 + (pts?.reduce((m, t) => Math.max(m, t[6] < 100 ? t[6] : -1), -1) ?? -1)), total > 2500 ? 8 : /^Pine/.test(preset) ? 12 : 16);
 const bark = p.bark === KIND_BARK && /^(Aspen|Birch|Beech|Hornbeam)/.test(preset) ? (/^(As|Bi)/.test(preset) ? '#d9d5cc' : '#8c8a84') : p.bark;
 const SGK = !p.sk && /^(Ash|Oak|Aspen|Alder|Beech|Hornbeam|Birch|Pine) /.test(preset);
 const SG0 = Math.max(N > 4 ? 1 + (N > 14) : 0, ...(pts ?? []).map(t => (t[6] >= 100 && t[6] < 200 ? t[6] - 99 : 0)));
 const NSG0 = SGK ? SG0 : 0;
 const NSG = SGK ? Math.max(N > 4 ? 1 + (N > 14) + 2 * (N > 10) : 0, SG0) : 0;
 const NJ = !p.sk && isBroadleaf(preset) && hw > 4.5 && (N > 4 || pts?.some(t => t[6] >= 200)) ? 3 : 0;
 const HJ = [1.9, 2.9, 3.9].map((x, n) => r1(Math.min(x, hw * [0.3, 0.42, 0.55][n])));
 const EC = N > 4 && V > 1 && NJ;
 const variants = [...Array(V + NSG + NJ)].map((_, i) => ({
  seed: p.seed + (i >= V + NSG ? i - NSG + NSG0 : i >= V + 2 ? i + 40 : i) * 17,
  twigs: i < V ? p.twigs : i < V + NSG ? -Math.max(p.twigs, 0.01) : p.twigs,
  hh: p.sk ? p.sk.H : i < V + NSG ? hh : HJ[i - V - NSG],
  cls: i >= V + 2 && i < V + NSG ? i - V + 1 : EC && i < V ? 1 + ((i + 1) % 2) : 0
 }));
 return { preset, N, V, NSG, NJ, hh, hw, bark, branches: p.branches ?? 1, snow: p.snow, sk: p.sk ?? null, variants, HJ, real: REAL[preset] ?? 12 };
}

/* S.nature -> the amounts main.js NAT() returns: tracks, under trees, plants, wind plaster, rime */
export const natAmounts = n => {
 const a = n.amount;
 return { tr: n.tracks ? a * n.trackN : 0, un: n.under ? a * n.underAmt : 0, pl: n.plants ? a * n.plantAmt : 0, wd: n.wind ? a * n.windAmt : 0, ri: a * (n.rime ?? 0.5) };
};

/* wind plaster strengths [snow on wood, snow on twigs / needles, rime] (main.js windK): wd, ri = natAmounts; fogOn, fogDensity from S.fog; sn = layer snow */
export const windK = (wd, ri, fogOn, fogDensity, sn) => {
 const f = fogOn ? sstep(RIME.fog[0], RIME.fog[1], fogDensity) : 0;
 return [wd * Math.min(1, sn * 1.6) * (0.8 + 0.4 * f), wd * (0.25 * Math.min(1, sn * 2) + 0.75 * f), ri * f];
};

/* outputs (Map nodeId -> { socket: value }, the evaluator result.out) of every node of one type: [{ id, node, out }] */
/* fine nodes that took over a legacy.* node (same output contract): a sink asking for the legacy type finds them too */
export const FINE_OF = { 'legacy.forest': 'forest.generate', 'legacy.life': 'foliage.life', 'legacy.plants': 'foliage.plants', 'legacy.windPlaster': 'atmosphere.windPlaster' };
export const pick = (outputs, graph, type) => graph.nodes.filter(n => (n.type === type || n.type === FINE_OF[type]) && outputs.get(n.id)).map(n => ({ id: n.id, node: n, out: outputs.get(n.id) }));

/* feature order of src/features.js buildLife: early ones first */
export const LIFE_ORDER = ['floor', 'tracks', 'plants', 'weather', 'frost'];
