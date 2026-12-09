# Forest Studio: architecture guide for agents

Forest Studio is a browser editor for misty winter forest photographs. The user lays out terrain, trees, figures, trails and a camera. The editor shows a fast raster preview, and Render produces a progressive path-traced frame. It runs on three.js r187 with WebGPU and TSL, in plain JS modules plus a few Svelte 5 components, built with Vite.

## Working style: save tokens
These skills live in the user's `~/.claude/skills`. Invoke them at the start of a session when they are available, and follow their rules even where they are not (cloud sessions):
- **caveman.** Replies are terse: no filler, no pleasantries, fragments are fine, all technical detail kept. Commit messages, PR bodies and security warnings are written normally.
- **compact-code.** Make the smallest change that fully solves the task, reusing the existing helpers. No drive-by refactors, no speculative options, one-liners where they stay readable.
- **tier-router.** Keep decisions, design and final answers on the main model. Hand searching, reading many files, bulk mechanical edits and log triage to cheap subagents (`model: "haiku"` for reading, `"sonnet"` for bounded multi-step work). Ask them for file:line references and a short conclusion, not file dumps, and spot-check their edits. Start each subagent prompt with `/caveman`, and add `/compact-code` for prompts that write code.
- **graphify.** For questions about architecture or how files relate, query the knowledge graph before reading raw files: `/graphify query "<question>"`, `/graphify path "A" "B"`, `/graphify explain "X"`. If `graphify-out/graph.json` doesn't exist yet, build it with `/graphify .`. After big changes, refresh it with `/graphify . --update`. `graphify-out/` is a local cache, so don't commit it. A single targeted lookup ("where is X defined") is still faster with grep.

## Delegate to subagents (save tokens)
The main agent plans, decides, reviews and writes the answer. Everything else goes to subagents.
- **Reading and searching** (finding code, reading more than 2 files, tracing how something works): an Explore subagent on a cheap model (`haiku`, or `sonnet` when it needs reasoning across files). Ask for file:line refs and a short conclusion, never file dumps.
- **Implementing** a planned change: a `sonnet` subagent in its own worktree. Give it the plan, the files it owns and how to verify; ask for a report of 10 lines or less (commit hash, what changed, what was checked).
- **Browser checks** (load, console, captures, render timings) and **log triage**: a subagent that returns numbers and image paths.
- **Parallel work**: independent pieces go to several subagents in one message, never two on the same files.
- **Main agent only**: design, root-cause reasoning, reviewing results (spot-check the diff), merging, commit messages, talking to the user.
- Don't spawn a subagent for one grep or one small edit.

## Photorealism loop (required for every visual feature)
Every new feature, and every feature being worked on, must end up photoreal. "It renders" is not done. Run this loop until a harsh audit finds no visible flaw:
1. **Capture.** Take screenshots in the path-traced Render (Render mode, ≥20 spp after the OIDN denoise for working rounds; the final capture per view at ≥64 spp, because at low counts the denoiser smears fine detail such as snow dusting and feathers), 1200×900, not only the editor view. Cover close (2–8 m), mid (10–20 m) and wide (40+ m), plus the relevant settings (shutter, fog on and off, snow amount). Save to the scratchpad and keep the before shots.
2. **Audit.** Write a harsh critique (`rN_notes.md`) against what real photographs of the subject look like: shape and silhouette, scale variety, colour and value (too bright, too grey, too uniform), edges (square, hard, flat), floating or intersecting parts, repetition, how it holds up at distance and LOD. List the flaws worst first.
3. **Fix** the worst flaws in the generators, not by retuning presets or slider defaults.
4. **Repeat** from step 1. At least 3 rounds; stop only when the audit finds nothing visible. Separate causes before fixing (for example, render once with fog off to tell a material problem from fog).
5. **Report** with the best final captures per view and the remaining flaws, honestly. Check the cost too: triangle count and frame time against main.
Browser agents use their own dev-server port and tab, never port 8766 (the user's autosave origin). Keep the Browser pane visible during Render captures: a hidden pane stops requestAnimationFrame and the sample count stalls.
**One browser at a time.** Only one agent may have a browser tab or a localhost dev server open, because several WebGPU tabs at once choke the user's GPU. The lock is `C:\Users\Thijmen\Documents\forest-studio\agent_log.md` (always this absolute path in the main checkout, also from a worktree; it is gitignored):
- Before opening any tab or starting a dev server, read it. `browser_used [x]` means taken: open nothing, do other work (code, builds) and check again every few minutes. `browser_used [o]` means free: set it to `[x]` with `owner:` (your task name) and `since:` (the time), then read it back to make sure you got it.
- Hold it as briefly as possible, for example one capture round, then release it. When done, close your tab, stop your server and set it back to `[o]`, `owner: -`, `since: -`. Release it too if you stop early or fail.
- A lock older than 90 minutes with no tab of its owner open is stale: ask the main agent before taking it over.
- The user's own dev server on port 8766 doesn't count.

**Close your page when finished.** Every open tab keeps its WebGPU device, path tracer and render loop alive and eats GPU time from the user and the other agents. When your work is done (or you stop early), close your own tab, stop your dev server and any capture receiver, and confirm nothing of yours still listens on your ports. Also close a tab you no longer need mid-task (for example after a capture round), and reopen it later.

## Run, build, deploy
- **Dev server:** `npm run dev`, then http://localhost:8766/#dev. `.claude/launch.json` has the entry `forest-studio`. The `#dev` hash exposes `window.fs`: `ecam`, `pcam`, `ctlE`, `ctlC`, `S()`, `AOP()`, `renderer`, `scene`, `addObj`, `applyFog`, `del` and `lod`, for console checks.
- **Build:** `node node_modules/vite/bin/vite.js build` writes one file, `build/index.html` (vite-plugin-singlefile). `forest-studio-build` serves it on port 8767.
- **Deploy:** every push to `main` redeploys GitHub Pages (`.github/workflows/pages.yml`, which copies `assets/` and `vendor/` next to the build). Ask before pushing, every time.
- **No test suite.** Verify by building and loading the dev server: check the console, look at the editor view, and do a short Render. If the browser pane is hidden it does not redraw, so screenshots go stale; check numbers through `window.fs` instead.

## Dependencies: CDN importmap, not node_modules
- three, three-mesh-bvh, ez-tree, lil-gui, simplex-noise and oidn-webgpu load from jsDelivr through the `<script type="importmap">` in `index.html`.
- `vite.config.js` keeps those bare imports external. In dev it rewrites them to the importmap URLs, so Node cannot import modules that use `three`. Test such modules in the browser with a dynamic `import()`.
- `gpt/` maps to `vendor/gpt/`, a vendored and **patched** three-gpu-pathtracer 0.0.30 (credited in CREDITS.md). Its patches add height-falloff fog, summing of fog volumes in the medium stack (4 volumes deep), and a snow subsurface wrap term in the shading model. Change the tracer there, never on the CDN. The Gaussian pixel filter is not a vendor patch: it is a `PhysicalCamera.prototype.getCameraRayFn` monkeypatch near the top of `src/main.js`.
- `assets/` holds scanned textures (Poly Haven, CC0), figure GLBs (stored as base64 `.txt`, because Pages can't serve `.glb` to the page), poses and `manifest.json`. `AS` in `src/lib/tex.js` is the asset base URL; it falls back to jsDelivr under `file:`.

## Code map
| File | Role |
|---|---|
| `src/main.js` (~6.6k lines) | The app core that is still together: terrain building and the far hills, LOD, object builders (trees, people, props, scatter, trails, birds), the nature layer (LIFE, wells, wind plastering), applying settings (sky, sun, render, camera, autofocus), layout, path-tracer sync (`dirty`, `setMode`, `cardMats`), view and selection, GUI, scene presets, file IO, render controls, keys, the pose-dialog glue, viewport tools, brushes, the animation timeline, the loop, autosave. Sections start with `// ---------- name ----------`; grep for them. |
| `src/state.js` | `S` (the state), `DEF()`, `LIM`, `OLIM`, `ART`, clamping (`clampS`, `clampTo`, `tameP`). Feature defaults and limits are merged in from the registry. |
| `src/history.js` | Undo and redo: `commit()`, `undo()`, `restore()` (diff-based), `resetHist()`, the history pane. |
| `src/view.js` | Canvas, WebGPU renderer, scene, overlay, `objs`, sky and sun lights, the edit/path cameras, orbit and transform controls. |
| `src/terrainField.js` | The terrain as numbers: analytic `H`, rendered `Ht` / `Hg`, `tCol`, `carve`, the sculpt grid, `bil` (bilinear 301² grid sampler), `snDepth`. Setters (`setBank`, `setSink`, `setHF`, `setNoise`, `setScKey`, `setLakeH`) because importers can't assign its bindings. |
| `src/water.js` | Water materials, the round lake's shore (bank skirt, reeds, rocks, ice), painted lakes and ice (`LK`, masks, basins, ice sheets) and the lake brush. |
| `src/fog.js` | Height-falloff fog: the editor TSL fog and sky haze, traced fog volumes, valley pockets, visibility (`fogK`), `applyFog`, falling snow (`buildSnow`, `snowAt`). |
| `src/film.js` | The art grade over the canvas (tone curve, lift, toning, halation, vignette, paper, grain), the OIDN denoiser hookup, grain refresh, `compose` (saved frame with the look baked in). |
| `src/features.js`, `src/features/*.js` | The feature registry (see Conventions): tracks, under (tree wells), plants, floor, wind, weather, frost. |
| `src/gen/propmats.js` | Prop materials: scanned Poly Haven sets, end grain, carrot and rune textures, the `PM` registry, `propMesh`. |
| `src/ui/toolbar.js` | Toolbar, options bar and brushes panel: scrubby fields, prop palette icons and thumbnails, brush presets, `optsUI`, lake options. |
| `src/ui/boot.js` | `$`, the boot overlay, error box (`fail`), busy indicator. |
| `src/gen/trees.js` | Tree generators. `growBroad` builds broadleaf skeletons (Infinigen-style, plus ez-tree presets); `growConifer` builds spruce and fir (whorls, sagging limbs, flat needle-card shelves). `treeGeo` returns geometry for bark, cards and snow. Also exports `PRESETS`, `REAL` (heights), `TWIG` (twig atlas cells), `needleTex`, scanned barks, and `WIND` (the prevailing wind angle). |
| `src/gen/lod.js` | Distance LOD: meshoptimizer simplification (`lodGeo`), card thinning (`cardLOD`), wood thinning (`woodLOD`), a voxel stand-in for the far level (`voxTree`), and `LODK` level ratios. |
| `src/gen/snow.js` | Snow-shape helpers shared by the generators: caps along curves (`capAlong`), top caps (`capTop`), `pillow`, `bank`, `lump`, and `SNOW` (the snow albedo). |
| `src/gen/props.js` | Prop and plant geometry: `bld()` (tube and rib builder → indexed geometry with vertex colours), grass, reeds, rocks, branches, `PROPS` / `propMake`. |
| `src/gen/life.js` | Nature-layer content: animal print atlas (`PRINT`), litter atlas, ferns, brambles, small spruces. |
| `src/gen/pose.js`, `src/ui/posedlg.js` | Rigged MakeHuman figures: pose library, rig recognition, applying and baking poses, the pose dialog. |
| `src/lib/` | `util.js` (seeded RNG `mul`, `sstep`, vec3 helpers), `tex.js` (normal maps from height, bark, cover textures), `saves.js` (IndexedDB save points), `dom.js` (`mk` element builder, `cvs` blank canvas, `lsArr`). |
| `src/ui/*.svelte`, `bridge.svelte.js` | The Svelte parts (Shots, Status, SavePoints). The rest of the UI is DOM and lil-gui code in main.js and `ui/toolbar.js`. |
| `tools/` | Offline Python pipelines: `people/` (build, bake and pose figures), `convert.py`, a Fab bulk-download userscript. Not part of the app. |

## Core data flow
1. **State `S`.** One plain JSON object; `DEF()` gives the defaults (terrain, sky, sun, fog, snowfall, cam, render, art, nature, shots). `LIM` holds the slider ranges; old saves and presets are clamped into them on load. Scene objects live in `objs`, each with `userData { kind, p, uid }`, where `p` holds that object's parameters.
2. **Builders.** `builders[kind](o, p)`, for trees, person, group, model, prop, scatter and trail, fill a group from `p`. `addObj(kind, p, pos, rot, scale)` creates the object and builds it. Generation is deterministic from `p.seed` via `mul()`, so never use `Math.random` in generators. When the user edits single trees, the random layout is frozen into `p.pts`.
3. **Commit, undo and dirty.** Each edit calls `commit()`, which records a JSON snapshot. Undo restores by diff, so only the changed objects rebuild. `dirty(k)` tells the path tracer what changed (`scene`, `cam`, `env`, `lights`, `mat`, `reset`); a `scene` change is debounced 300 ms before `pt.setScene`.
4. **Nature layer (`LIFE`).** Derived from what the scene already holds (seed, trees, wind, snow, terrain), outside `objs`, never saved, and rebuilt about 0.4 s after a change. It includes animal tracks, plants poking through the snow, tree wells, ground debris (`wellGeo`) and wind plastering (`windG`).
5. **Terrain.** `H(x, z)` is the analytic height: hills, drifts, lake basin, spit and sculpt offsets. `Ht(x, z)` is the height *as rendered*, on a 301×301 grid with 3 m cells plus the lake-bank skirt. Use `Ht` to place things on the ground. Picking uses `hitGround`, which marches along the height field.
6. **Two render paths that must agree.**
   - **Editor:** raster WebGPU with TSL, LOD (3 levels plus voxels, re-bucketed from the view camera), GTAO, and analytic fog using the same height falloff.
   - **Render:** `WebGPUPathTracer`, followed by an OIDN denoise.
   - The tracer reads only plain material maps, not TSL nodes. Bake effects into textures (water, ice, snow).
   - `cardMats()` switches the cards to stochastic alpha for rendering.
   - The tracer always gets LOD level 0.
   - Mesh BVHs are built in workers and are shared by picking, autofocus and the tracer.
7. **Look pipeline.** Exposure and tone mapping (AgX), then the art grade (`ART` presets: contrast curve, lift, toning, grain, halation, vignette, lens) as CSS and SVG filters over the canvas.

## Conventions and traps
- **One statement per line** (decided 2026-12-09, replacing the old dense one-line style). One statement per line and one GUI control per line, so diffs stay readable and parallel merges don't collide on one long line. Older code is still dense until the refactor reformats it.
- **Swallowed-comment trap.** On the old dense lines, never put code after a `//` on the same line; use `/* */` for notes in the middle of a line. A swallowed statement throws no error and only produces a wrong picture. This has caused several bugs, including missing limbs, fog slabs stuck at y=0, missing limb snow, and lost render GUI controls. When something visibly "isn't there", check for this first.
- **Compact logic.** Use the existing helpers (`mul`, `sstep`, `bld`, `capAlong`, `Ht`, `noise`), and don't add files or abstractions for one use.
- **Feature registry.** Optional layers are each one file in `src/features/` exporting `{ key, defaults, lim, gui, life, pt, early }`, listed in `FEATURES` (`src/features.js`). `defaults` / `lim` / `gui` are keyed by state section (`nature`, `snowfall`): state.js merges them into `DEF()` and `LIM` in list order (list order = saved key order and GUI row order), `buildLife` calls `life({ a, st })` (`early` ones first), `cardMats` calls `pt(on)`. Registered: tracks, under, plants, floor, wind, weather, frost. Not yet moved: birds (an object kind in `builders`), erosion/streams (`gen/terrain.js`, its keys sit mid-`S.terrain`), Inspire me. A new optional feature is one new file plus one line in that list, not edits scattered through main.js. Feature files import main.js only for call-time use; never read a main.js binding at module top level (circular import, TDZ). The core (state/undo, terrain, renderer, LOD, path-tracer sync) stays as plain modules with explicit imports. No dynamic loading and no plugin API.
- **Don't change preset or slider default values** unless the user asks. Realism comes from the generators, so existing scenes must look right without retuning.
- **Prefer normal maps over displacement.** Use the snow albedo constant `SNOW`, not hand-picked whites.
- **Interactions are Photoshop-like:** tools on the left strip with single-key shortcuts, layers newest on top, click picks a layer, Ctrl-click or double-click digs into a single item.
- **Credit borrowed techniques** in comments and CREDITS.md (Infinigen, BSD-3; Poly Haven, CC0; three-gpu-pathtracer, MIT).
- **Commits:** end messages with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Never commit `.mcp.json`, which holds a local path. Agents work on their own branch and never push or merge unless the user asks.
