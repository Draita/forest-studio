# perf-open: opening a scene

Branch `claude/perf-open-f68f2c`, from main `6f8aa85`. Scope: `applyState` / `openState` / `createScene`, the builders, `src/gen/`, `src/macro/`, the tree workers, LIFE.
Measured on the shared slow laptop while 6 other sessions ran: absolute times swing 2-5x between runs, so the proof is counts (build calls, terrain builds, world publishes, LIFE runs) and the longest main-thread task (PerformanceObserver `longtask`). The same build was used for before/after where possible (a temporary `localStorage` switch for the open queue); every temporary counter is removed from the commits.

**Timing pending: measured in the merge session.**

## What an open did (main, counted)

| Scene | before | after |
|---|---|---|
| Fog Grove (preset, 10 layers) | one 9.9-11.3 s task: `applyState` built terrain + every layer + a brute-force autofocus raycast (4.3 s) in one go | longest task 1.6-1.8 s; `applyState` 0.8-1.5 s; layers one task each, nearest first |
| Mountain Valley (10 km world, aimWorld) | `buildTerrain` x4, tree layer builds x5, 2 world publishes, longest task 11.8 s, long-task sum 28.1 s | `buildTerrain` x2, tree builds x2 (probe + build), 1 world publish, longest task 2.3 s, long-task sum 9.2 s (3.1x) |
| Random forest seed 7 (16 tree layers) | 273 tree shapes shaded on the main thread (12.7 s), `buildLife` x5 (3.8 s) | shading in the tree workers (1.7 s left on main, 7.4x), `buildLife` x1 |
| forest-path.json (saved, 3 tree layers, trail, 3 people) | one task for everything | longest task = the trail stamp (1.6-4.1 s), the rest 0.3-0.9 s each |

Why Mountain Valley built 4 times: `applyState` built the scene on the old ground; 600 ms later the world published and `wireMacro`'s `rebuild()` built it all again; `reseatScene` turned the scene to the skyline (`aimWorld`) and called `applyState` again, which built it a third time and asked for the world again, whose second publish built it a fourth time.

## Commits

1. `b98e3a7` **open queue**: `build()` during an open adds the layer to `OQ`; `openPump` builds one layer per `setTimeout` task, nearest the camera first. A scene on (or leaving) the 10 km world waits until the world publishes, and the publish's own rebuild builds terrain and layers once. Autofocus runs once, when the queue is empty (it raycast every unbuilt-BVH mesh during `applyCam`: 4.3 s on Fog Grove). `treesDone()` waits for the queue, so `createScene` / `openState` / Render still wait for the whole scene.
   Fog Grove longest task 11.3 s -> 1.6 s (7x); Mountain Valley `buildTerrain` 4 -> 2, tree builds 5 -> 2, longest task 11.8 -> 2.3 s (5x), long-task sum 28.1 -> 9.2 s (3.1x).
2. `8b64b09` **aimWorld keeps the world**: the turned scene's `applyState` neither waits for nor asks for a new world. World publishes 2 -> 1 (grid/shade/horizon worker round, chunk + forest-worker reset, horizon ring, full rebuild).
3. `f0a68b0` **wells in slices during an open**: `wells()` already had the 6 ms sliced path for brush strokes; an open uses it until its trees are grown. Mountain Valley's layer spent 627 ms on wells inside its build task; Fog Grove's 5 layers now spend 8 ms there.
4. `bd29f65` **tree workers shade what they grow**: `groupVariant`'s array half (part split, card shading, snow cover, woodLOD keys) moved to `src/graph/lib/groupShade.js` (no three.js) so `treeWorker.js` runs it after `growGroup` and transfers the parts; `groupShape` wraps them when the shading key still matches, else shades on the main thread as before.
   Node: every array identical to main on 6 species/seeds. Node CPU A/B (7 interleaved runs, median): main-thread 203 -> 64 ms per 6 shapes (3.2x, structuredClone standing in for the receive). Live random forest: 12.7 -> 1.7 s (7.4x).
5. `a67e301` **LIFE once per open**: `lifeQ` waits while a scene opens and runs once after its trees are in. Random forest 5 runs (3.8 s) -> 1.

## Target vs reached

Target: 500x faster, no main-thread task over 16 ms.
Reached: the page no longer freezes for the whole open. The longest task fell 5-7x (Fog Grove 11.3 -> 1.6 s, Mountain Valley 11.8 -> 2.3 s), total main-thread work fell 1.5-3x, and the first frame comes after `applyState` (0.8-1.7 s) instead of after everything. That is far from 500x and from 16 ms.

## The floor: what is left, per part

Each line is one synchronous generator that now runs as its own task. None can get under 16 ms without being sliced from inside or moved to a worker.

| Part | per open (this laptop, loaded) | lowest it could go | why not now |
|---|---|---|---|
| Terrain (`world.terrain`: erosion 301², mesh 90k `H()`, `tCol`, `buildFar`, `carve` normals + 540k bump noise, shore skirt) | 0.4-1.9 s, 1x (2x for random forest and aimWorld) | ~50 ms main (upload + mesh swap) if the 301² mesh, colours and far ring were built in the graph worker that `world.warm` already has | `GT.prep` and the sinks write module state (`GT`, `SINK`) that `H()` reads on the main thread; moving it means two copies of that state |
| Tree layer build (placement, materials, `windG`, deadwood props, `lodInst`) | 0.1-2.5 s per layer | ~20 ms (instancing only) | `windG` (4.5 s / 16 layers) is per-vertex colour work on shared geometry: same worker pattern as commit 4 would move it (est. -4 s on a random forest). Deadwood `propMake` (2-6 s, first open of a session) and bark / twig canvases (`tr:mats`, 2.8 s) are main-thread generators |
| Snags in the tree probe (`treeGeo`, legacy grower, + the 4096x1024 `frostTex` atlas on first use) | 1.4-13 s first open, cached after | 0 on main if grown in the tree worker | legacy `treeGeo` uses ez-tree and canvases; it is not worker-safe without a split like commit 4 |
| Trail stamp (`builders.trail` stamp(): a 2048-wide fine height field per 12 m patch, two canvases) | 1.3-4.1 s per trail | ~30 ms (texture upload) | pure but canvas-based; a worker needs OffscreenCanvas. Its cache lives on the layer, so a reopen stamps again: a module-level cache by its existing key `tk` would make reopening free (not done: first open still pays) |
| Scatter (rocks) | 0.5-0.9 s | ~20 ms | rock geometry generation on main |
| LIFE (`buildLife`) | 0.3-3.8 s, now 1x | ~50 ms | one synchronous graph run + meshes; could be sliced per sink |
| BVH | in workers already (`warmBVH`); tangents in 20 ms slices | - | - |
| Macro world | worker grid / shade / horizon; main: `pickWindow` (~8k candidates), ring 20k `ringH`, chunks at >=1 per frame (50-130 ms each here) | ~10 ms per frame | chunk `buildChunk` + `iceTint` per chunk exceed the 4 ms budget on this laptop ("at least one per frame") |
| GPU upload / pipeline compile | not separable from the counters above | - | - |

Hardware (from the coordinating session): i7-1185G7, 4 cores / 8 threads (throttles under load), Intel Iris Xe (96 EU, ~2 TFLOPS, shared LPDDR4x), 16 GB, 1920x1080. With 8 threads the worker route below is the real lever: the tree workers already run `max(1, min(4, cores - 2))`. Not checked here which adapter WebGPU picked (a Parsec virtual display adapter is also installed); confirm with `navigator.gpu.requestAdapter()` info in the merge session.

What would close the gap: one rule, "every generator yields or runs in a worker", applied to the five generators above. Each is a self-contained change like commit 4 (a three-free array half + a worker message) or a generator function with `yield` every few ms like `wellGen`. Estimated: terrain -1-2 s, `windG` -4 s, snags -2-13 s, trail -1-4 s, deadwood -2-6 s per first open. Cost: 5 more splits of the size of commit 4, each needing its own identical-output check. Even then 500x of an 18-25 s open is 40-50 ms: GPU upload and pipeline compiles of a new scene alone are above that on integrated graphics.

## Rejected

- **Geometry cache across opens**: shapes are already cached (`treeCache`, group `ready`, `propC`); the counts showed the doubled builds, not cache misses, were the bulk.
- **Skipping `buildTerrain` in `applyState` when the terrain inputs match** (growForest builds it twice): the key would have to include the graph (GW.load swaps it), sculpt, lakes and MF; too easy to get wrong for ~1 s.
- **Prebuilt scenes / binary blobs / streaming system**: out of bounds.
- **Making `applyState` async**: callers (history, dev hooks, aimWorld) expect it sync; the queue gives the same effect without changing it.

## Cross-area edits

- `src/graph/sinks/groupGeo.js`, new `src/graph/lib/groupShade.js`, `src/graph/lib/treeWorker.js` (tree graph sink and worker, commit 4).

- `src/nature.js` (LIFE, wells): `wells()` uses the sliced path while opening; `lifeQ` waits while opening. Via a new `CX.opening()` hook passed in `nInit` (main.js).
- `applyCam` (main.js): autofocus skipped while the open queue runs; it runs at the end of the queue.
- `build()` (main.js): first line queues during an open.
- Boot's empty-field `applyState` (perf-boot) goes through the queue too: its single snow field has no layers, so nothing changes there except one `setTimeout`.
- `src/graph/ui/wire.js`: untouched in commits (a temporary counter only).

## Checks

`py tools/claude_pipeline.py local`: everything passed except `world-fine-check`, which hit the pipeline's time limit on the loaded laptop. Run on its own it passes: 247 cases in 546 s, ok. This branch changes none of the files it covers.

## Unverified for Render

- `groupGeo.js` / `groupShade.js` / `treeWorker.js`: tree geometry is shared with the tracer. Output arrays are identical in Node; not checked in Render.
- The open queue: Render waits on `treesDone()`, which now includes the queue; not run here.
- LIFE built after the trees: Render's `pt.setScene` path awaits `wellsIdle` and LIFE as before; not run here.

## Next steps

1. `windG` into the tree worker (same pattern as commit 4; -4 s on a random forest).
2. Snag `treeGeo` into the tree worker (largest first-open cost).
3. A module-level trail stamp cache keyed by its existing `tk` (reopen of a save point stamps nothing).
4. `world.terrain` mesh arrays from the graph worker.
5. Chunk streaming: respect the 4 ms budget even for the first chunk of a frame on slow machines.

## Pixel diff (main vs this branch, under the bench lock)

Editor snapshot (`fs.edSnap`, the camera pane) after each scene had fully built (trees done, world published, LIFE run), each tab in front while it drew (a background tab gets no animation frames, so the streamed 10 km forest never fills in: the first Mountain Valley capture differed for that reason only).

| Scene | size | mean diff | max diff | pixels > 15/255 |
|---|---|---|---|---|
| Fog Grove (preset forest) | 663x828 | 0.002/255 | 6/255 | 0 % |
| Mountain Valley (10 km world) | 792x527 | 0.008/255 | 79/255 | 0.001 % (a few pixels of far impostors) |
| Snowy old town | 663x828 | 0.074/255 | 5/255 | 0 % |

Nothing visible. Mountain Valley's camera sits 0.1 m higher (60.44 vs 60.34 m), so `H(0, 0)` differs by 0.1 m between the two; likely because the turned scene is now built inside the first world publish instead of after a second one. Not traced further; worth a look in the merge session.
