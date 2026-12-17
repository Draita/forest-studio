/*
 * L1 scene golden: every built-in preset (src/scenes.js) and audit scene (tools/audit/scenes.js) x 5 seeds, the whole world graph evaluated,
 * hashes of its geometry, instance lists and field tiles (+ other outputs) compared with the `scenes` part of tools/graph/golden.json.
 *   node tools/graph/golden-scenes.mjs [--update] [--scene=name]
 * --update (also graph-check --update / --bless) rewrites the stored hashes; run it only when a change of output is intended, and say so in the commit.
 */
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { allScenes, evalScene, SEEDS } from './sceneLib.mjs';
import { rootDir } from './loadNodes.mjs';

export const GOLDEN = join(rootDir, 'tools/graph/golden.json');

export function sceneGolden({ fail, update = false, only = '' } = {}) {
 const got = {};
 const t0 = Date.now();
 for (const sc of allScenes()) {
  if (only && !sc.name.includes(only)) continue;
  got[sc.name] = {};
  for (const seed of SEEDS) {
   const e = evalScene(sc, seed);
   if (e.warnings.length) fail(`L1 ${sc.name}: load warnings ${e.warnings.slice(0, 2)}`);
   if (Object.keys(e.r.errors).length) fail(`L1 ${sc.name} seed ${seed}: errors ${JSON.stringify(e.r.errors).slice(0, 200)}`);
   got[sc.name][seed] = e.cat;
  }
 }
 const file = existsSync(GOLDEN) ? JSON.parse(readFileSync(GOLDEN, 'utf8')) : {};
 if (update) return { got, file, wrote: true };
 const want = file.scenes;
 if (!want) fail('L1: tools/graph/golden.json has no `scenes`: run node tools/graph-check.mjs --update');
 else {
  for (const [name, seeds] of Object.entries(got)) {
   if (!want[name]) {
    fail(`L1 ${name}: no stored hashes (new scene?) run --update`);
    continue;
   }
   for (const seed of SEEDS) for (const k of Object.keys(seeds[seed])) if (seeds[seed][k] !== want[name]?.[seed]?.[k]) fail(`L1 ${name} seed ${seed}: ${k} changed (${want[name]?.[seed]?.[k]} -> ${seeds[seed][k]}); intended? run --update and say so in the commit`);
  }
  if (!only) for (const name of Object.keys(want)) if (!got[name]) fail(`L1: stored scene ${name} no longer exists (run --update)`);
 }
 console.log(`L1 scene golden: ${Object.keys(got).length} scenes x ${SEEDS.length} seeds in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
 return { got, file };
}

if (process.argv[1]?.endsWith('golden-scenes.mjs')) {
 const fails = [];
 const update = process.argv.includes('--update');
 const only = (process.argv.find(a => a.startsWith('--scene=')) || '').slice(8);
 const fail = m => (fails.push(m), console.error('FAIL ' + m));
 const { got, file, wrote } = sceneGolden({ fail, update, only });
 if (wrote) {
  writeFileSync(GOLDEN, JSON.stringify({ ...file, scenes: { ...(only ? file.scenes : {}), ...got } }, null, 1) + '\n');
  console.log('wrote scenes to tools/graph/golden.json');
 }
 process.exit(fails.length ? 1 : 0);
}
