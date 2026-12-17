/*
 * tiles-check - dirty tiles, budgets and the scheduler (plain Node, no browser). Run alone or from graph-check.mjs.
 *   - a sculpt (the stroke of a paint mask) inside one tile re-runs the tiled scatter node, and what sits downstream of it, in only that tile
 *   - an edit outside every tile that was cached changes nothing; a node that is not tiled runs once for all tiles
 *   - results carry budgetShare; Budget recursion depth defaults to 2
 *   - scheduler: cost-tier delays, debounce by key, view jobs wait for camSettled
 */
import { pathToFileURL } from 'node:url';
import { join } from 'node:path';
import { loadNodes, rootDir } from './loadNodes.mjs';

const imp = p => import(pathToFileURL(join(rootDir, p)).href);
const registry = await loadNodes();
const G = await imp('src/graph/core/graph.js');
const { Evaluator } = await imp('src/graph/core/eval.js');
const { Budget } = await imp('src/graph/core/budget.js');
const { createScheduler, DELAYS } = await imp('src/graph/core/scheduler.js');
let bad = 0;
const ok = (c, m) => c || (bad++, console.error('FAIL ' + m));

const g = G.createGraph(5);
G.add(g, 'field.paintMask', { id: 'mask', params: { size: 256, res: 128, radius: 6, hardness: 0.5, stroke: { pts: [[0, 0, 0], [30, 0, 0]] } }, pos: [0, 0] }, registry);
G.add(g, 'scatter.scatterOnField', { id: 'scat', params: { count: 300, thin: false }, pos: [200, 0] }, registry);
G.add(g, 'scatter.jitter', { id: 'jit', params: {}, pos: [400, 0] }, registry);
G.add(g, 'field.paintMask', { id: 'mask2', params: { radius: 6, hardness: 0.5 }, pos: [100, 0] }, registry);
G.link(g, 'mask', 'mask', 'mask2', 'base', registry);
G.link(g, 'mask2', 'mask', 'scat', 'density', registry);
G.link(g, 'scat', 'points', 'jit', 'points', registry);

const rect = { x0: -128, z0: -128, x1: 128, z1: 128 };
const ev = new Evaluator(g, { reg: registry });
const first = ev.evaluateTiles({ rect, size: 64, seed: 3 });
ok(first.tiles.length === 16, `16 tiles, got ${first.tiles.length}`);
ok(first.ranIn.mask === 1 && first.ranIn.mask2 === 1, `mask is not tiled: runs once for all tiles (ran in ${first.ranIn.mask})`);
ok(first.ranIn.scat === 16 && first.ranIn.jit === 16, `scatter and jitter run in every tile (${first.ranIn.scat}, ${first.ranIn.jit})`);
const n0 = first.tiles.reduce((a, t) => a + t.result.out.get('scat').points.n, 0);
ok(n0 > 0, 'tiled scatter emitted points');

const again = ev.evaluateTiles({ rect, size: 64, seed: 3 });
ok(!again.ran.size, `unchanged graph: nothing runs (ran ${[...again.ran]})`);

/* sculpt a small blob in the tile x -128..-64, z -128..-64 (its centre, away from the 2 m halo of the neighbours) */
G.setParam(g, 'mask2', 'stroke', { pts: [[-100, 0, -100], [-96, 0, -96]] }, registry);
const sculpt = ev.evaluateTiles({ rect, size: 64, seed: 3 });
ok(sculpt.ran.has('mask2') && !sculpt.ran.has('mask'), 'only the edited mask re-ran after the sculpt');
ok(sculpt.ranIn.scat === 1, `scatter re-ran in ${sculpt.ranIn.scat} tiles, want 1`);
ok(sculpt.ranIn.jit === 1, `downstream jitter re-ran in ${sculpt.ranIn.jit} tiles, want 1`);
const hit = sculpt.tiles.find(t => t.result.ran.includes('scat'));
ok(hit && hit.tile.x0 === -128 && hit.tile.z0 === -128, 'the re-run tile is the sculpted one');
const n1 = sculpt.tiles.reduce((a, t) => a + t.result.out.get('scat').points.n, 0);
ok(n1 > n0, 'the sculpted tile got points');

/* a tile result equals a fresh evaluation of that tile (the cache does not change values) */
const fresh = new Evaluator(g, { reg: registry }).evaluate({ seed: 3, tile: hit.tile });
ok(fresh.out.get('scat').points.n === hit.result.out.get('scat').points.n, 'tile result == fresh evaluation of the tile');

/* budgets: every node's share is in the result, depth defaults to 2 */
const b = new Budget();
ok(b.depth === 2, `Budget depth default is ${b.depth}, want 2`);
const nb = b.forNode('x');
ok(nb.enter() && nb.enter() && !nb.enter(), 'recursion allows 2 levels, the third is refused');
const e2 = new Evaluator(g, { reg: registry, budget: { total: 1000 } });
const r2 = e2.evaluate({ seed: 3 });
ok(r2.budgetShare && r2.budgetShare.scat > 0 && r2.budgetShare.scat <= 1, `budgetShare.scat = ${r2.budgetShare?.scat}`);
ok(r2.budgetShare.mask === undefined, 'a node that emits no instances has no share');

/* scheduler: tier delays, debounce, view jobs */
{
 const timers = [];
 const s = createScheduler({ setTimer: (f, ms) => timers.push({ f, ms, live: true }) - 1, clearTimer: h => (timers[h].live = false) });
 ok(DELAYS.textures === 150 && DELAYS.tracer === 300 && DELAYS.life === 400, 'tier delays 150 / 300 / 400');
 let n = 0;
 s.request('life', () => n++, 'k');
 s.request('life', () => (n += 10), 'k');
 ok(timers[1].ms === 400 && !timers[0].live, 'a newer request with the same key replaces the pending one');
 timers[1].f();
 ok(n === 10, 'only the newest job ran');
 s.request('view', () => n++, 'v');
 ok(s.pending().includes('v') && timers.length === 2, 'a view job sets no timer');
 s.camSettled();
 ok(n === 11 && !s.pending().length, 'camSettled runs the view jobs');
}

if (bad) process.exit(1);
console.log('tiles-check: ok');
