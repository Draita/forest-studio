# Forest Studio: architecture guide for agents

Forest Studio is a browser editor for misty winter forest photographs. The user lays out terrain, trees, figures, trails and a camera. The editor shows a fast raster preview, and Render produces a progressive path-traced frame. It runs on three.js r187 with WebGPU and TSL, in plain JS modules plus a few Svelte 5 components, built with Vite.

## Working style: save tokens
These skills live in the user's `~/.claude/skills`. Invoke them at the start of a session when they are available, and follow their rules even where they are not (cloud sessions):
- **caveman.** Replies are terse: no filler, no pleasantries, fragments are fine, all technical detail kept. Commit messages, PR bodies and security warnings are written normally.
- **compact-code.** Make the smallest change that fully solves the task, reusing the existing helpers. No drive-by refactors, no speculative options, one-liners where they stay readable.
- **tier-router.** Keep decisions, design and final answers on the main model. Hand searching, reading many files, bulk mechanical edits and log triage to cheap subagents (`model: "haiku"` for reading, `"sonnet"` for bounded multi-step work). Ask them for file:line references and a short conclusion, not file dumps, and spot-check their edits. Start each subagent prompt with `/caveman`, and add `/compact-code` for prompts that write code.
- **graphify.** For questions about architecture or how files relate, query the knowledge graph before reading raw files: `/graphify query "<question>"`, `/graphify path "A" "B"`, `/graphify explain "X"`. If `graphify-out/graph.json` doesn't exist yet, build it with `/graphify .`. After big changes, refresh it with `/graphify . --update`. `graphify-out/` is a local cache, so don't commit it. A single targeted lookup ("where is X defined") is still faster with grep.

## Run, build, deploy
- **Dev server:** `npm run dev`, then http://localhost:8766/#dev. `.claude/launch.json` has the entry `forest-studio`. The `#dev` hash exposes `window.fs`: `ecam`, `pcam`, `ctlE`, `ctlC`, `S()`, `AOP()`, `renderer`, `scene`, `addObj`, `applyFog`, `del` and `lod`, for console checks.
- **Build:** `node node_modules/vite/bin/vite.js build` writes one file, `build/index.html` (vite-plugin-singlefile). `forest-studio-build` serves it on port 8767.
- **Deploy:** every push to `main` redeploys GitHub Pages (`.github/workflows/pages.yml`, which copies `assets/` and `vendor/` next to the build). Ask before pushing, every time.
- **No test suite.** Verify by building and loading the dev server: check the console, look at the editor view, and do a short Render. If the browser pane is hidden it does not redraw, so screenshots go stale; check numbers through `window.fs` instead.

## Dependencies: CDN importmap, not node_modules
- three, three-mesh-bvh, ez-tree, lil-gui, simplex-noise and oidn-webgpu load from jsDelivr through the `<script type="importmap">` in `index.html`.
- `vite.config.js` keeps those bare imports external. In dev it rewrites them to the importmap URLs, so Node cannot import modules that use `three`. Test such modules in the browser with a dynamic `import()`.
- `gpt/` maps to `vendor/gpt/`, a vendored and **patched** three-gpu-pathtracer 0.0.30 (credited in CREDITS.md). Its patches add height-falloff fog, summing of fog volumes in the medium stack (4 volumes deep), and a Gaussian pixel filter. Change the tracer there, never on the CDN.
- `assets/` holds scanned textures (Poly Haven, CC0), figure GLBs (stored as base64 `.txt`, because Pages can't serve `.glb` to the page), poses and `manifest.json`. `AS` in `src/lib/tex.js` is the asset base URL; it falls back to jsDelivr under `file:`.

## Code map
| File | Role |
|---|---|
| `src/main.js` (~2.2k very dense lines) | The whole app: settings, renderer and views, terrain, water and shore, LOD, object builders, the nature layer, fog, applying settings, layout, path-tracer sync, selection, GUI, presets, file IO, denoise, keys, undo, viewport tools. Sections start with `// ---------- name ----------`; grep for them. |
| `src/gen/trees.js` | Tree generators. `growBroad` builds broadleaf skeletons (Infinigen-style, plus ez-tree presets); `growConifer` builds spruce and fir (whorls, sagging limbs, flat needle-card shelves). `treeGeo` returns geometry for bark, cards and snow. Also exports `PRESETS`, `REAL` (heights), `TWIG` (twig atlas cells), `needleTex`, scanned barks, and `WIND` (the prevailing wind angle). |
| `src/gen/lod.js` | Distance LOD: meshoptimizer simplification (`lodGeo`), card thinning (`cardLOD`), wood thinning (`woodLOD`), a voxel stand-in for the far level (`voxTree`), and `LODK` level ratios. |
| `src/gen/snow.js` | Snow-shape helpers shared by the generators: caps along curves (`capAlong`), top caps (`capTop`), `pillow`, `bank`, `lump`, and `SNOW` (the snow albedo). |
| `src/gen/props.js` | Prop and plant geometry: `bld()` (tube and rib builder → indexed geometry with vertex colours), grass, reeds, rocks, branches, `PROPS` / `propMake`. |
| `src/gen/life.js` | Nature-layer content: animal print atlas (`PRINT`), litter atlas, ferns, brambles, small spruces. |
| `src/gen/pose.js`, `src/ui/posedlg.js` | Rigged MakeHuman figures: pose library, rig recognition, applying and baking poses, the pose dialog. |
| `src/lib/` | `util.js` (seeded RNG `mul`, `sstep`, vec3 helpers), `tex.js` (normal maps from height, bark, cover textures), `saves.js` (IndexedDB save points). |
| `src/ui/*.svelte`, `bridge.svelte.js` | The Svelte parts (Shots, Status, SavePoints). The rest of the UI is DOM and lil-gui code in main.js. |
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
- **Feature registry (target architecture, being built).** Optional layers (birds, weather, frost, floor, tracks, plants, erosion/streams, Inspire me) are each one file exporting `{ key, defaults, lim, gui, life, pt }`. main.js loops over a list of them, extending the `builders[kind]` pattern. A new optional feature is one new file plus one line in that list, not edits scattered through main.js. The core (state/undo, terrain, renderer, LOD, path-tracer sync) stays as plain modules with explicit imports. No dynamic loading and no plugin API.
- **Don't change preset or slider default values** unless the user asks. Realism comes from the generators, so existing scenes must look right without retuning.
- **Prefer normal maps over displacement.** Use the snow albedo constant `SNOW`, not hand-picked whites.
- **Interactions are Photoshop-like:** tools on the left strip with single-key shortcuts, layers newest on top, click picks a layer, Ctrl-click or double-click digs into a single item.
- **Credit borrowed techniques** in comments and CREDITS.md (Infinigen, BSD-3; Poly Haven, CC0; three-gpu-pathtracer, MIT).
- **Commits:** end messages with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Never commit `.mcp.json`, which holds a local path. Agents work on their own branch and never push or merge unless the user asks.
