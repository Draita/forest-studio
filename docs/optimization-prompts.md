# Optimization prompts (slow laptop)

One prompt per session. Each is self-contained: paste it into a fresh session.
Shared rules for all of them:

- Follow AGENTS.md and the repo skill. Verify in **Live** only (Render is too slow on this machine).
- **Measure first, then change.** Record a baseline with `performance.mark/measure` and a Chrome performance trace (or `performance.now()` logs) before touching code, and the same numbers after. Report a before/after table.
- **Same experience.** The image in Live, the saved scene format and the Render output must look and behave the same. Any visible change needs a side-by-side screenshot and my OK.
- Long tasks (> 50 ms on the main thread) are the enemy: the "freeze" is the main thread blocked. Break them up (yield, idle callbacks), move them to workers, cache them, or skip them.
- One commit per fix, each with its measured win in the message.

---

## 1. App boot: 100x faster first paint, or proof why not

> On my slow laptop, opening Forest Studio freezes the browser tab for a long time before the home screen is usable. Make app loading as fast as possible. Target: **100x faster** time-to-interactive home screen. If 100x is not reachable, prove it: give a breakdown of every millisecond of the remaining boot (network, module parse, top-level awaits, GPU/pipeline compile, generation), and for each part show its floor (e.g. bytes / bandwidth, unavoidable shader compiles) so the ceiling is obvious.
>
> Start by tracing boot end to end: `index.html` import map (three.js WebGPU, three-mesh-bvh, ez-tree, oidn-webgpu from CDN), `src/main.js` top-level awaits (`await loadBarkTextures()` ~line 431, `await MeshoptSimplifier.ready` ~434), the empty-field `applyState` at the end of main.js, the home screen (`src/home.js`), and `presetThumbs` (main.js ~7133), which on a cold or stale cache *builds and paints every preset scene* to make thumbnails. Suspects to check: thumbnails built at boot (ship them prebuilt in `assets/` instead, or build only on demand), textures/assets loaded before they are needed, the 7 000-line main.js and its imports evaluated eagerly (lazy `import()` Render/path tracer, OIDN, graph editor, exporters, anim, until used), WebGPU pipeline compiles on first frame (compile async, or show the home screen before the renderer starts), CDN round trips (preload / modulepreload, or bundle). Show the home screen first, warm the engine behind it.

## 2. Live mode: same picture, much faster

> Make **Live** mode run much faster on my slow laptop while the experience stays the same: same look, same responsiveness to edits, same camera feel. Measure frame time (CPU and GPU, `renderer.info`, a trace) on 2-3 representative scenes (a preset forest, Mountain Valley with the macro world/horizon ring, a town) before and after.
>
> Look at the Live pipeline in `src/live/` (`pipe.js`: scene MRT → AO/SSGI → GI with DDGI + screen probes → SSR → TRAA; `froxel.js`/`volfog.js` fog, `gi.js`, `screenprobes.js`, `planar.js`, `sparkle.js`, `camfx.js`) and the LOD/impostor path in main.js (`lodRec`, `applyLOD`, `LQLOD`). Ideas to test: render passes at reduced internal resolution + upscale where the eye can't tell (GI, AO, fog volumes, SSR), skip passes when the camera and scene are still (accumulate instead of recompute), update GI/probes over several frames, cut draw calls (instancing, merging, impostors earlier where they look identical), avoid per-frame JS allocations and full instance-matrix rebuckets in `applyLOD` when the camera barely moved, and stop rendering entirely when nothing changed. Add an automatic quality scaler only if it keeps the image the same at rest (full quality once the camera stops).

## 3. Opening a scene / map: no freeze

> Opening a scene (a preset, a save point, a `.forest` file, or a new random forest) freezes the tab on my slow laptop. Make it fast and never block the main thread for more than ~50 ms at a time; the scene can fill in progressively but the final result must be identical. Measure open time and the longest main-thread task before and after, for a preset, Mountain Valley (macro world + horizon ring) and a large saved scene.
>
> Trace `openState` / `createScene` / `applyState` (main.js ~4344-4530), `addObj` → `builders[kind]`, tree growth (`growGroup`, `treesDone`), BVH workers (~2098), `buildLife` (features registry), terrain (`src/gen/terrain.js`, `Ht` 301² grid), and the macro world (`src/macro/`: chunks, forest worker, horizon ring, shadow). Ideas: cache generated geometry per seed+params (IndexedDB) so reopening is near-instant, move pure generation (terrain fields, scatter, tree geometry, horizon ridges) to workers, build near-camera objects first and far ones after the first frame, avoid rebuilding unchanged objects, and avoid re-running the same `applyState` twice (`aimWorld` path at ~4407 calls it recursively).

## 4. Memory and GPU budget

> My laptop has little RAM/VRAM and the tab gets slow or crashes over time. Measure heap and GPU memory (`renderer.info.memory`, `performance.memory`, Chrome task manager) after opening and switching between 5 scenes. Find leaks (geometries, textures, render targets, BVHs and workers not disposed when a scene is replaced; history snapshots holding whole states; base64 `.txt` GLBs kept as strings after decode) and oversized textures (Poly Haven maps at full res where 1k would look the same in Live). Fix leaks; propose texture size tiers with screenshots.

## 5. Editing responsiveness (sliders, brushes, undo)

> Dragging a slider, painting with a brush or pressing undo stutters. Measure the cost per edit (`commit()`, `history` diff restore, `dirty(k)`, the 300 ms `pt.setScene` debounce, `LIFE` rebuild after ~0.4 s, graph runs in `src/graph/`). Make each edit rebuild only what changed, throttle to one rebuild per frame, and move heavy rebuilds off the main thread. Same results, smoother feel.

## 6. Network and caching

> Make repeat visits near-instant and first visits lighter. Check what loads from the CDN vs locally, cache headers, a service worker for assets/textures/modules (offline repeat loads), compressed textures (KTX2/Basis) where Live looks the same, and the production build (`vite build`, singlefile) size: report bytes per chunk and what can be lazy-loaded or dropped.

## 7. Low-end defaults (laptop profile)

> Add a detection or one setting for "slow device" that picks cheaper defaults without changing how saved scenes look in Render: lower Live internal resolution, fewer GI probes, shorter LOD distances (`LQLOD.k`), capped devicePixelRatio, no rendering while the tab is hidden or idle. Show measured fps before/after on my laptop. Keep it one switch, not a settings maze.
