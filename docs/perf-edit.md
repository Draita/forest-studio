# perf-edit: cheaper sliders, brushes and undo

Branch `claude/perf-edit-e2b497`, from main 14c9d19. Scene: Fog Grove in Live (Live GI on, the default).

The main measure is **work counted per edit**: how often each builder and sync runs. Temporary counters went into `commit`, `restore`, `dirty(k)`, `build(o)` by kind, `buildTerrain`, `buildLife`, `applyFog`, `buildPockets`, `buildSnow`, `lqScene`/`ptScene`, the world graph's `pull` re-merge, `run` and the nodes it ran, and `warm`. They were removed before each commit. A and B ran the same scripted edit in the same tab, one build after the other. Counts include whatever the debounces fired within 5–7 s of the edit.

## Commits

| Commit | Edit | Before → after (counted) |
|---|---|---|
| 26b2ff3 | Add, edit, undo or redo an object of a kind LIFE never reads (birds, fence, flight, town, trail, streets) | `buildLife` (~0.4 s) 1 → 0 per edit |
| 967d703 | Elevation map toggled on and off (World › Terrain, also Contour spacing) | `buildTerrain` 2 → 0, tree builds 10 → 0, scatter 8 → 0, `buildLife` 1 → 0, `applyFog` 4 → 0. **Eliminated.** |
| ea549f4 | Any commit within 3 s of the previous one; Ctrl+Z in a split pane | Node A/B, CPU time, median of 7: 52 KB snapshot 1.8 ms → ~0; 1 MB painted scene 46 ms → ~0. Pane undo parsed up to 100 snapshots; it now parses only the steps its walk reaches. |
| f421e50 | Undo or redo of a graph-panel terrain edit | `buildTerrain` 2 → 1, tree builds 10 → 5, scatter 8 → 4, nodes evaluated 70 (cold) → 33, extra echo commit 1 → 0. That is **2×** less rebuilding, and the graph cache stays warm. |
| ef7cb96 | Undo while snow is falling, when no object or terrain changed (fog, sun, art …) | `buildSnow` (full InstancedMesh) 1 → 0. Counted from the code path; Fog Grove has no snowfall. |
| 34f4168 | Fog Visibility release when rime is off, or density is outside 0.003–0.03 | `buildLife` 1 → 0. Counted from the code path; Fog Grove has rime on, so it still rebuilds (correctly). |

**Exact restore was checked in Live.** Each step of undo ×2 then redo ×2 went over the graph-terrain step, a bird add and slider steps. After every step, `commit()` was a no-op: the live snapshot (S, graph JSON, camera and objects) equalled the history entry byte for byte.

## Target and reached, per edit type

The target was 100× and every edit inside one 16 ms frame. Reached:

| Edit | Reached | What is left per edit (counted) | Floor and why |
|---|---|---|---|
| Overlay toggles (Elevation map, contours) | **∞** (full world rebuild → 0) | `commit` only | — |
| Non-LIFE object edit | ~0.4 s LIFE rebuild removed | one `build(o)` of that layer, one `commit`, one Live GI `lqScene` (tracer BVH) | Live GI samples a BVH of the scene. A changed mesh must reach it, or GI lights the old scene. |
| Commit bookkeeping | 1.8–46 ms → ~0 | `snap()`: one `JSON.stringify` of S + every object's params, compared to the last step | Undo needs an exact copy of the state. Ponytail rules out a diff/undo-cache layer. |
| Graph-node undo | 2× | 1 `buildTerrain` = graph run + terrain mesh + **every object re-grounded and rebuilt** + LIFE + `lqScene` | The terrain height changed, so every tree and scatter must be re-placed on it (see “builders” below). |
| Fog Visibility tick | 1× (no change per tick) | per tick: 1 S→graph re-merge (`pull` → `fresh`), 1 graph run, 1 `applyFog`, `buildPockets`. On release: `commit`, `warm`, LIFE if rime on, `lqScene` | Same page, interleaved, under the lock: **22 ms/tick** when S changed vs **1.7 ms** when not. `pull` alone = 9 ms, and the fog node chain plus `applyFog` take the rest. |
| Sun tick | 1× | per tick: 1 re-merge, 1 graph run, sky texture regen, `dirty` env ×2 + lights | same shape as fog |
| Terrain graph slider (release / 180 ms pause) | 1× | 1 `buildTerrain` (all objects), LIFE, `lqScene` | as for graph-node undo |
| Sculpt | 1× (patch prepared, not committed, see below) | per frame: whole 90 k-vertex position + normal upload (2 × 1.09 MB), `gridNormals` on the brush rows. At the end: `carve()` (whole grid) + rebuild of objects within the stroke box + LIFE | — |
| Paint brush | 1× | whole-layer `build(o)` per 120 ms timer | the tree/scatter builder regrows the whole layer (perf-open's builders) |

### Why the 100× target is not reached: the floor

Machine: i7-1185G7 (4 cores / 8 threads, throttles under load), Intel Iris Xe integrated GPU, 16 GB RAM, 1920×1080. Main-thread JS is the limit for edits. The ms figures below were taken while 7 sessions shared this laptop, so they are only good as ratios. The WebGPU adapter (Iris Xe, not the Parsec virtual display adapter) was not confirmed in my tab. None of the floors depend on the GPU: they are main-thread JS plus one BVH build.

For one slider tick or one release, the work that remains is:

1. **The S→graph re-merge per tick: 9 of 22 ms.** `world.pull()` rebuilds the whole wrapper graph from S (`migrateState` + `loadGraph` + merge + sort) whenever any S field changed. It cannot know which section changed. Minimum needed: copy the changed section's values onto its wrapper node's params, about 0.1 ms. A section-aware merge in `graph/world.js` + `migrate.js` would close that gap. That is new mapping code (each wrapper node renames or derives some S fields, for example sky ↔ sun), so per the brief it is **not built**. Estimated: fog/sun tick 22 → ~13 ms on this loaded laptop.
2. **The changed node chain: ~11 ms per fog tick.** The graph's fog node and its downstream really recompute because their input changed. This is the floor unless a second, uniform-only preview path skips the graph during a drag, which the brief rules out.
3. **Builders: every object for a terrain change.** `buildTerrain` re-grounds and rebuilds every layer, because tree and scatter heights come from the terrain. The minimum is re-placing instances (matrices) without regrowing geometry. That is in the builders (perf-open's area).
4. **Live GI BVH (`lqScene` → `pt.setScene`) once per scene edit,** debounced to 300 ms. Live GI is on by default and samples the tracer's BVH. Skipping it leaves GI lighting the previous scene. The brief's “skip tracer sync while Render is closed” already holds: in plain Editor shading and in Live without GI, `dirty` returns after `shadowDirty()`. Render (`ptScene`) never ran in any edit while Render was closed (count 0).
5. **`commit()`'s `snap()`:** one stringify of the state, the cost of exact undo without a diff layer.

So per-tick edits are bounded below by (2), and releases by (3) + (4). This is why sliders stay at roughly 1×–2× and only the redundant cases go to 0. Getting near 16 ms per tick on a toaster needs both the section-aware merge (1) and an instance-only re-place in the builders (3).

## Ideas rejected

- **Coalescing slider `onChange` to once per frame (rAF).** Chrome already dispatches `pointermove` (lil-gui's drag) once per frame, so it would gain ≈1×.
- **Refreshing `fp` when a pinned graph flush ends,** so `warm()` skips its re-merge. Safe only if S and every wrapper param agree after each panel flush, and I couldn't prove that. A wrong guess would let the graph and S drift apart.
- **Letting `world.life` use the ground sink's key instead of `force: true`.** The key covers stands and settings but not the terrain or the camera, so it could skip a needed rebuild.
- **Dropping the second `applyFog()` after `buildTerrain`** (the atmosphere sink already applied it). It is idempotent and cheap (0.6 ms, 361 `Ht` samples). It also remains the only fog lift if a user graph has no fog output.
- **Sending a fog-only change to `frostTints` instead of the whole LIFE rebuild.** It needs a second tint path (frost.js + plants.js).
- **Moving the graph to a worker, an undo cache, or a preview path:** excluded by the brief.

## Prepared, not committed: sculpt partial upload

`perf-edit-sculpt-ranges.patch` is in the shared notes folder. It changes `sculptAt` to upload only the touched rows: `addUpdateRange` on position and normal (2 × 1.09 MB → about 2 × 60 KB per frame for a 20 m brush). It clears the ranges in `sculptEnd` before `carve()`'s full upload. I didn't commit it: this laptop's browser pane drew 0 frames while hidden, and RAM was at 100%, so I couldn't read the GPU buffer back to prove the ranges upload correctly. The check that would prove it: sculpt a stroke mid-way, copy the position buffer to a MAP_READ buffer, and compare it with `p.array`. That snippet is in my session.

## Cross-area edits

- `src/main.js`: a `LIFEK` set and two `lifeQ` guards in `build`/`del` (builders area, two lines), and the terrain folder `onFinishChange` filter.
- `src/graph/world.js`: `setGraph(json, keep)` carries the evaluator cache over (3 lines).
- `src/graph/ui/wire.js` + `store.svelte.js`: `replace` tags its event, and the panel rebases on it.
- `src/nature.js`: `natSync`'s LIFE key uses the rime factor instead of the raw fog values.

## Unverified for Render

- `world.setGraph(…, true)` keeps the evaluator cache on undo. The cache is keyed by node id, version, seed, params and upstream keys, so it is valid for any graph. Render reads the same sink outputs.
- The `restore()` order now sets the graph first, then the terrain and objects. The state each step ends in is identical, as checked by the snapshot equality above.
- LIFE (ground plants and frost, which the tracer also renders) no longer rebuilds for non-LIFE kinds or for fog changes that leave the rime the same.

None of the commits change the tracer, materials, LOD 0 or the save format.

## Pixel diff

Pending. The browser pane rendered 0 draw calls while hidden, and a second headless Edge would not fit in RAM. No commit changes what is drawn: each one only skips a rebuild whose inputs did not change, and exact restore was checked through the state snapshot. The merge session should still take the A/B shots (preset forest, Mountain Valley, a town).

## Repo checks

`tools/claude_pipeline.py local`: the diff checks, undef-check and build passed. graph-check L4 round-trip and the fine-atmosphere check passed. L1 golden failed only for “Mountain Valley: no stored hashes”, which is missing from the goldens on main too. L5 perf and L10 edit-perf failed on absolute timings while the laptop ran 7 sessions: the check itself flagged the machine as slowed (×0.73), and the failing cases include code this branch does not touch (props, street meshes).

## Next steps

1. A section-aware S→graph merge in `world.pull` (copy only the changed section's fields onto its wrapper node). It is the largest per-tick win left (~9 of 22 ms per fog or sun tick). It needs the user's OK because it is new mapping code.
2. Builders (perf-open): after a terrain-only change, re-place instances instead of regrowing every layer.
3. Apply and GPU-check the sculpt ranges patch.
4. A rime-only path that re-tints frost instead of rebuilding LIFE on a fog drag.

Timing pending: measured in the merge session.
