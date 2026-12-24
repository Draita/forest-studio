# perf-boot: from opening the page to a usable home screen

Branch `claude/perf-boot-477848`, base `main` 6f8aa85. Dev server (the user's `npm run dev`), checked in a private headless Edge (WebGPU adapter: Intel gen-12lp, the Iris Xe) with CPU profiles over CDP. Seven sessions shared one laptop (i7-1185G7, 4 cores / 8 threads, 16 GB), so the absolute times below are inflated 2-5x. Use the counts and the ratios. Old saves and presets open the same way: the save format and preset data are unchanged.

## The problem, measured on main

One boot of main (dev server, headless Edge, CPU profile):

| step | main |
|---|---|
| home drawn (`__fsT.home`) | 9.5 s: home is `main.js`'s first import, so it waits for the whole engine graph (250 requests) to download and parse |
| main-thread freeze | **one 17.3 s task** right after home is drawn, so home can't be used |
| engine ready (`__fsT.engine`) | 28-39 s |
| main-thread busy runs > 50 ms | 22.4 s in total |

What the 17.3 s task was (inclusive time per module evaluation):

| work | ms | where |
|---|---|---|
| procedural snow maps (3 x 2048², 2 x 1024², 4D simplex noise) | 15 752 | `src/snowmat.js` at module evaluation |
| empty field built behind home (terrain, Svelte panels) | 1 879 | `applyState({ s: {} })` at the end of main.js |
| water ripple map (512², 4D noise) + roughness map | 1 295 | `src/water.js` at module evaluation |
| paper texture + sync JPEG encode | 398 | `src/film.js` at module evaluation |

Then, after the engine was ready: the first render of the hidden empty field (3.1 s), its life planting (`buildLife`, 3.5 s), the ground-normal bake hand-off (1.9 s).

And when **New…** was opened with an empty or out-of-date thumbnail cache, `presetThumbs` built and painted all 9 presets in the editor: **531 s** on this laptop, and 8 of 9 thumbnails were lost to `canvasThumb`'s 8 s timeout. So on a slow PC the cache never fills, and every **New…** starts the rebuild again.

## Commits

| commit | what | measured |
|---|---|---|
| 8f4e83c | `index.html` loads `src/home.js` (three-free); home imports `main.js` once it is drawn and painted | home drawn 9 528 -> 879 ms (**10.8x**); requests before home 250 -> 19 |
| f3cb306 | the snow maps are built in a worker started by home at page load (same code, moved to `src/snowgen.js`); `snowmat.js` awaits the pixels | main-thread snow time 15 752 -> 0 ms; longest task 17.3 s -> 5.7 s; output byte-identical (SHA-256 of all 5 canvases) |
| ff92aab | no empty field behind home: nothing is built, drawn or planted until the first scene | applyState / terrain builds / life builds / frames at boot: 1 / 1 / 1 / 1+ -> 0 / 0 / 0 / 0; busy runs > 50 ms 22.4 s -> 3.4 s; longest 5.7 s -> 1.5 s. **Partly reverted by the fix below.** |
| 02e394b | the water ripple heights are built in the same worker file (second job) | main-thread normTex 716 -> 0 ms; byte-identical |
| b85fbee | the paper (1024²) and water roughness (512²) loops yield every 16 k texels / 64 rows; the paper is encoded with `toBlob` | their longest task ~700 ms -> ~40 ms slices; paper JPEG, wind and lake canvases byte-identical |
| 2b91933 | the worker keeps its output in Cache Storage, keyed by a SHA-256 of the code that makes it (job function, util.js helpers, noise URL) | snow job on a repeat boot: 13.6 s CPU (Node, median of 3) -> 0.16-0.4 s to read; ripple 0.73 s -> 33 ms; cache-hit output byte-identical |
| 32aa382 | the New dialog, the forest generator it previews, and `scenes.js` load on the first New…, not before home | before home is drawn (dev): requests 20 -> 14, decoded bytes 1222 -> 663 KB |
| 9cfe1aa | the 9 preset thumbnails are committed (`src/scene-thumbs.json`, 59 KB, same 320 px JPEG q .72); the engine draws only a preset whose definition changed (its JSON length, the existing cache key) | first New…: 9 preset builds (531 s on this laptop, and 8 of 9 then lost to the 8 s capture timeout) -> 0 |
| 65ce730 | fix: the empty field is built again (without it, Fog Grove's first Live frame was off in 2 of 7 boots: thinner fog, far hills showing; cause not isolated), but still not drawn and not planted | Fog Grove Live, 7 fresh boots: 7/7 match main. Costs one ~1.5 s task at about 3 s, while home is open |
| 6a65944 | fix for the production build: Vite 8's bundler (Rolldown) wrapped the now dynamically imported `main.js` in a lazy init, and the 17 modules in main's import cycle awaited that same pending init, so the built page never left home. The build starts at `main.js` again (one `transformIndexHtml` line in `vite.config.js`; main imports home first), home's `import('./main.js')` is dev-only (`import.meta.env.DEV`), and the worker jobs moved to `src/snowjobs.js` so `snowmat.js` / `water.js` no longer import `home.js` | `vite build` + `vite preview`, headless Edge, one boot each: main home 389 ms / engine 7 641 ms; this branch before the fix home ~380 ms / engine never (75 s); after: home 871 ms / engine 4 317 ms. Dev after the change: home 188 ms / engine 5 095 ms |

## Target vs reached

Target: 1000x faster to a usable home. **Reached: about 10x to home drawn, about 100x to home usable. The main thread is never blocked for more than 1.5 s, against 17 s before.** Short of 1000x; the floor is below.

A/B under the shared lock (dev server, fresh headless tabs, same laptop, A = this branch, B = main, interleaved A/B/A/B):

| | A (warm cache) | A (cache cleared, first boot) | B (main) | ratio |
|---|---|---|---|---|
| home drawn | 164, 181 ms | 169 ms | 2 478, 1 298, 1 217 ms | **7-15x** |
| engine ready | 3 426, 3 486 ms | 10 987 ms | 14 709, 13 640, 27 005 ms | **~4x** warm, ~2.5x first boot |
| home usable (drawn, and no freeze after it) | ~0.2 s; longest task later 1.5 s | same | ~27 s (home at 9.5 s + the 17.3 s task, CPU profile) | **~100x** |
| main-thread busy runs > 50 ms, until engine ready (CPU profile) | 3.2 s, longest 1.54 s | | 22.4 s, longest 17.3 s | **7x / 11x** |
| first New… (empty thumbnail cache) | 0 preset builds | | 9 preset builds (531 s here) | |

(The PerformanceObserver long-task counts in these runs miss main's module-evaluation freeze, so the long-task numbers come from CPU profiles.)

Pixel diff in Live (`quick` draft render, 640 px, fixed preset cameras, A against B):

- **Fog Grove:** max 9-16, mean 0.22 /255 in 7 of 7 runs, the same as main against itself (max 10-11, mean 0.20).
- **Mountain Valley:** mean 0.37, max 96 on 0.53 % of pixels. Main against itself: mean 0.33, max 111 on 0.39 %. Same noise.
- **Snowy old town: visible difference, the user's call.** On main, Live comes up broken (2 of 2 runs): the Live GI compute pipeline fails to compile (WGSL `fwidth` in a compute shader, "The path tracer hit a GPU error") and the frame is dark and flat. On this branch it renders cleanly (2 of 2, A against A: mean 0.11), probably because the hidden empty field is no longer drawn before the scene (the comment at `noImp` in main.js says impostors use `fwidth`, which compute can't). So the diff against main is large (mean 26), but this branch's image is the correct one. Worth a separate look at why main fails.
- Two of the six shots ran outside the lock: the 90 s hold limit was too short for a full boot plus a Live render on this loaded laptop. Pixel diffs don't depend on timing.

## Proof of the floor

What is left between opening the page and a usable home (dev server, warm cache), and the lowest each part can go:

| part | now | floor | why not lower |
|---|---|---|---|
| network | HTML 3 KB + Vite client 218 KB (dev only) + 14 home modules, 663 KB decoded | 1 round trip + home's code (~60 KB) | Home is real code (gallery, IndexedDB, file open). It needs its module graph. |
| module parsing | home graph only, ~20-50 ms | ~10 ms | The engine graph (250 modules, 17 MB decoded in dev) now parses after home. |
| top-level awaits | none before home | 0 | The engine's awaits (`renderer.init`, the snow / ripple jobs, bark textures, meshopt) run behind home. |
| GPU / pipeline compiles | none before home | 0 | `renderer.init` and every pipeline come after home. The first pipelines compile when the first scene opens. |
| generation | none before home; snow 13.6 s CPU in a worker on the first boot only | 0 on the main thread | The snow maps are deterministic noise at 2048². Committing them as files is 15-19 MB (see rejected ideas). |
| IndexedDB (saves list) | ~10-100 ms | ~5 ms | One database open and one `getAll` to draw the saves. |

So the floor of home drawn is about 30-100 ms (navigation, one module, one IndexedDB read). Against the ~27 s it took on main, that is ~300-900x, not 1000x, even with home inlined into the HTML. The ~170 ms reached is ~2-3x above that floor. The rest is Vite dev overhead (its client and per-module requests), which a production build doesn't have.

What still costs time after home, while it is open (warm cache, CPU profile): the empty field's `applyState` 1.54 s (terrain 0.9 s; kept for correctness, see the fix), the tracer's blue noise 0.18-0.34 s, the paper/water slices (~40 ms each), the ground-normal bake hand-off 0.24-0.4 s, Svelte panel mounting ~0.25 s. Closing these (next steps 3-5, plus finding the race that needs the empty field) would bring the longest task under ~0.35 s.

Engine-ready floor: on a first boot it is the snow job, 13.6 s of CPU in a worker (it overlaps the engine download). On a warm boot it is the module graph download and parse plus `renderer.init` plus bark textures: ~3.4 s on this loaded laptop.

## Rejected ideas

- **Snow maps as committed images.** Lossless they are 18.6 MB as PNG (snowN alone 11.3 MB) or 14.6 MB as WebP. Downloading that on a slow connection costs more than 13 s of CPU, and lossy files would change the look. Instead: a worker, plus a cache of the worker's output.
- **Lazy-loading the path tracer.** `view.js` (PhysicalCamera is the editor's camera class), `fog.js` (FogVolume materials) and Live GI (`live/gi.js`: ComputeKernel, the WGSL structs, `ensurePT()` when Live turns on) all import `vendor/gpt` statically. A dynamic import would only move its cost (25 modules, 944 KB, the 340 ms blue-noise build in `constants.js`) to the first time Live turns on, the user's main mode. Not worth the diff.
- **Lazy-loading ez-tree (2.97 MB on the CDN, flagged by perf-network).** `treeGeo` creates an ez-tree `Tree` for every tree it builds (broadleaves take their leaf texture from it), and `PRESETS` reads `TreePreset`'s keys at module load. Making it lazy means tree building has to await it: that is scene-opening code, and not a one-line change. Listed under next steps.
- **Splitting the snow job over several workers.** Its stages: heights 5.0 s, wind layer 5.2 s, 2048² height field 5.8 s, normal packing 2.1 s, albedo 1.0 s (Node, loaded laptop). Heights and the wind layer are independent, but a 2-core toaster has no spare core for a second job, and it needs a two-phase worker protocol. The cache removes the cost on every boot after the first.
- **Home-first for the production build.** `vite-plugin-singlefile` inlines everything into one `<script type=module>`, so the CDN imports (`three/webgpu` and so on) are hoisted to the top of that one bundle and home still waits for them. And a dynamically imported `main.js` deadlocks in Rolldown's output (see the last commit), so the build keeps `main.js` as its entry: home there is drawn once the bundle and its CDN imports are in and main's synchronous module code has run (871 ms here, against 389 ms on main's build). Fixing that means either code-splitting the build (this breaks opening `build/index.html` from `file://`, which the vite config keeps on purpose) or a second entry script. That needs the user's OK; see next steps.
- **Deleting the unused 256² `grain` canvas in `film.js`'s paper block.** It is dead code (its random draws come after the paper's, so removing it changes no output). It costs ~10 ms. Left alone: not boot-critical, and film is shared code.

## Cross-area edits

All small and line-local. Nothing moved or reformatted except the snow generator: its body moved unchanged from `snowmat.js` into `snowgen.js`.

- `src/main.js` (shared with every session): top import comment; `applied` flag above `applyState` and its first line; `if (!applied) return;` in `loopFn`; `setLifeSink(() => applied && ...)`; `applied = false` after the empty-field `applyState` at the end; `presetThumbs(onThumb, fresh)`.
- `src/snowmat.js` (memory / network also edit it): the snow IIFE now awaits `snowJob` and only makes the canvases and textures; its imports changed. **Merge note:** perf-network's edits there (`MODELS` line, the bake URL list) are on other lines. If perf-memory resizes the snow maps, it has to edit `src/snowgen.js` now.
- `src/water.js`: the ripple comes from `rippleJob`; the wind loop yields.
- `src/film.js`: the paper loop yields; `toBlob` instead of `toDataURL`.
- `src/lib/util.js`: new `normH` (the height half of `normTex`). `src/lib/tex.js`: `normTex` = `hNorm(normH(...))`, same output. perf-network also edits `tex.js` (asset URLs): different lines.
- `vite.config.js`: one `transformIndexHtml` in the existing `importmap-cdn` plugin, build only: the entry stays `/src/main.js` there (see the build fix).
- `index.html`: the entry script is `/src/home.js` in dev (perf-network adds a service worker registration there: different line).
- `src/home.js`, `src/snowgen.js` (new), `src/snowjobs.js` (new), `src/scene-thumbs.json` (new): my area.

## Unverified for Render

Render (the path tracer) was not run, per the brief. These touch code it shares:

- The snow material's maps (`snowN`, `snowF`, `snowC`, `snowA`, `snowR`) and `waterMat.normalMap` / `roughnessMap`: same pixels (SHA-256 checked), now created after an `await`.
- The paper texture (`compose()` reads the `paper` canvas): same pixels, filled in 64 slices; its CSS background is now a blob URL of the same JPEG bytes.
- `applyState` at boot no longer marks the field as drawn (`applied`), so nothing renders and life plants nothing before the first scene. Render is only reachable from a scene, and every scene goes through `applyState`.
- `presetThumbs` (it renders presets in the editor) skips presets with a committed thumbnail.
- The production build (`build/index.html`, the one the Pages / file:// users get): boots to engine ready in Live, but its Render path was not run.

## Next steps

Each needs a decision or belongs to another area. Rough gains are from this laptop's profiles.

1. **Production build: home before the CDN graph** (user's OK needed, it touches the build). Today the Pages build parses all of its 3 MB inline bundle and fetches three.js and the rest before home runs. Option A: a tiny second inline module in `index.html` that draws home and then `import()`s the bundle. Option B: let Vite split the engine into its own chunk (loses the single-file `file://` build). Gain: home in the build drawn after ~60 KB instead of 3 MB + the CDN graph, the same 10x the dev server got. Cost: build config, about 10 lines.
2. **ez-tree on demand** (scene opening / trees). `await import('@dgreenheck/ez-tree')` once before the first `treeGeo`, plus a hard-coded preset name list for `PRESETS`. Gain: -2.97 MB and its parse on every first visit. Cost: about 15 lines in `gen/trees.js` and the tree build path.
3. **Ground normal bake hand-off** (`gen/terrain.js bakeGroundNormal`, terrain / memory). It structured-clones the 2048² base and three 2k scans into each of K = cores-1 workers (about 200 MB copied on the main thread with 3 workers, 0.3-1.1 s). Transfer them to one worker, or bake it in the boot worker. Gain: the largest long task left after home (0.3-0.4 s). Cost: about 10 lines.
4. **Find why the first scene needs the empty field** (scene opening). Without it, Fog Grove's first Live frame came out with thinner fog in 2 of 7 boots. Some state that the empty field's `applyState` leaves behind is read by the next one. Gain: the last 1.5 s boot task. The fog uniforms (`FB0`, `FTOP`, `FKK`) read back the same in 5 of 5 probes, so the cause is elsewhere.
5. **Main's Live breaks on Snowy old town** (Live, not boot): the GI compute pipeline gets an `fwidth` node (impostors?) on main, every time. This branch avoids it only by accident.
6. **Svelte panels mounted while home is open** (`mount(Shots / Status / Canvas / Timeline / SavePoints)`, about 0.25 s of effects in one task). Mount the graph panel (`Canvas`, xyflow) the first time it is shown. Cost: small, but it is UI code shared with the edit session.
7. **The tracer's blue-noise texture** (`vendor/gpt/webgpu/constants.js`, 0.3 s at module evaluation). Off limits here (tracer code); it could be built once and cached like the snow maps.

timing pending: measured in the merge session
