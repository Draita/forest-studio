# Giant forest plan (10 km world)

Goal: a 10 x 10 km world with real mountains (peaks to 1500 m), valleys, lakes, rivers and around a million trees, usable on a slow laptop.
All new code is our own: ideas only, nothing copied, so no new license credits.

**Hard constraint: Live mode only.** The PC is too slow for Render mode (the path tracer). Every check, picture and audit in this plan uses Live and the Quick render (phase 1). Path-traced captures (`tools/audit/shot.py`, the 20 / 64 spp steps in `references/browser.md` and `audit.md`) are not used. Phase 6 is optional and parked. The path tracer object is still built in Live, because Live GI (DDGI, `src/live/gi.js`) traces on its BVH and kernels. That is BVH building, not path rendering, so `vendor/gpt` must still be present. On this PC Live GI may also need to stay off (`S.render.lq.gi`); L3 decides.
File:line references are to the code as of 2026-12-17. Revision 3: two independent audits folded in (listed at the end).

## Status (2026-12-20, audit of the code on `claude/giant-forest-next-84737d`)

Built = in the code and covered by a check; partial = some of it; missing = not started.

| Phase | State | What is there / what is not |
|---|---|---|
| 0 run + spikes | built | |
| 1 quick render | built | `quick.js` Draft / Good / Final; see 1+ |
| 2 macro terrain + fog | built | 2a the 9-step `macroGrid`; 2b chunks (240-mesh pool); 2c far planes 90 km, trace far 16 km, top camera, `groundH` march, `fogWorld` / `FOGCAP`; 2d sun-shadow and exposure grids, the window samples them too; 2e `S.world`; 2f `macro-check`; terrain.noise macro toggle |
| 2g horizon ring | built | `horizon.js` + `ring.js`, `macro-horizon-check` (edge step 0 m, peaks, sun shadow). Sun shadows: `ringShadow` marches `ringH` toward the sun in 400 m steps per ring vertex (20160 vertices ~40 ms, again on every sun change via `onShade`); the ring colour takes `LOOK.shadow` like the macro ground. Ring colour (2026-12-20): below the treeline the ring paints the far canopy's own colour (`canopy.js` `canopyCol` at `LOOK.ring.forest` cover 0.65, conifer 0.85, ≈ 0.40 grey-green, the 2.5-5 km tier's tone), and the ring material adds aerial perspective (`LOOK.ring.aerial`: 1 − e^(−d / 30 km), up to 55 % toward a cool haze tint lit by the fog colour), so the ranges get lighter and bluer with distance instead of near black. Deviations: the macro grid's outer 500 m is not lowered (the ring is pinned to the macro edge instead: step 0 m, the 5-7 km band's steepest 100 m is 146 m, printed as info); shadows per ring vertex, not a 400 m extension of the 2d grid; camera far 90 km, not 65; mesh 70 rings × 288 on the main thread. Live L2 (`shots/gf5/ring*`, low sun, old colour): 0.2 % of pixels change by > 8 levels, because the ring's forest tint was near black. With the new colour (`shots/gf6/ring_after` vs `ring_noshadow`, same camera): 0.38 %, and the ring as a whole 16.7 levels lighter than before (`gf5/ring2_after`); the haze still mutes shadows at 20-60 km, as real aerial perspective does |
| 3 landform / water | built | 3a `pickWindow`. 3b `rivers.js` + `riverMesh.js`: frozen ribbons along every macro river outside the window; the widest course crossing the window is handed in as its `riverPath` (field.js `riverT`) and carved once, its ice rising to `M' + 0.25` over 410-450 m (`macro-rivers-check`: edge step ≤ 0.004 m on 8 seeds). 3c lake vertices lifted to the lake level and tinted ice; every lake is frozen (no open water below `snowline − 300`). 3d `rocks.js` + `rockMesh.js`: instanced rock blocks on ground over 40° within 400 m of the camera, plus clusters on knolls flagged `outcrop` (`macro-rocks-check`). Each block is a unit-box `rockGeo` (detail 3, about 660 triangles with its snow) whose flat base sits slope × half its depth below the ground, so it steps out of the hill. Live check (seed 1, Forest Path, headless Edge): the river ribbon meets the window's own ice at the edge; 324 blocks = 215k triangles, 76 draw calls, frame median 17.9 ms with and without them (vsync-capped), terrain 124k triangles (≤ 350k). Rocks and ribbons take the macro ground's light (`chunks.js` `macroLit`: sun-shadow grid, steep shade, `macroBright`); the ribbons face up (`macro-rivers-check`). The macro ground fades the shadow grid out within 70-130 m of the camera like the window does, and cuts the window out with a mask, not alphaTest (Live read alphaTest as a thin foliage card): Live macro / window brightness at the edge 0.885 → 1.016 |
| 4 forests | mostly built | 4a `trees.js`: Matérn II thinning on a 2 m grid, veterans, birch groups, snags, burn, windthrow, avalanche, aspect, krummholz, meadows, clumps, G4 size gradient (k × 0.6-1 where p × density is low; `macro-trees-check`: sparse stands 0.59 vs dense 0.97). 4b mid tier: per-chunk CPU culling, instance writes only when the chunk set changes, LRU 512, never in `objs`. The window freeze (6000 cap, `p.gen`) regenerates its unedited layers by itself after a seed, cover, treeline or snowline change (`main.js` `onMacro`; Live: cover 0.6 → 0.45 replaced all 38 layers, 4170 → 3086 trees). 4b far tier: `canopy.js` `canopyAt` (pure) gives the expected trees/m², crown cover, conifer and snag share from the same density rules, with Matérn II and birch groups in expectation (`macro-forest-check`: within ±15 % of `chunkTrees` per 200 m block). `chunks.js` bakes it per vertex (every other vertex, bilinear between) into a `cf` colour factor on chunks ≥ 600 m, faded in over 2.2-2.6 km from the camera: 0 extra draws, 0.6 ms per chunk on top of a 1.2 ms build. Live (cover 0.6, seed 1): 12k impostor quads (budget 150k), 1336 window trees (cap 6000), 75-80 draw calls, frame median 17.9 ms (vsync-capped, as before). 4b mid-tier impostors (2026-12-20): each of the 17 shapes takes the 16-view bake (`gen/impostor.js`) of a window tree of its family (Pine = spruce, Beech, Hornbeam, Birch, Alder; snags from the window's snags; else any window tree of its kind), copies the two atlases (~1 MB a shape, so a scene switch keeps the forest), and the vertex shader picks the view nearest the camera per instance and turns the quad to it (`impostor.js` `bill` on the GPU); instances stay 16 B, one draw per shape. Coverage is hashed per screen pixel (interleaved gradient noise) against the baked alpha with a mip lift, so leafless crowns read as twig haze; the 150-300 m fade-in is kept. A kind the window has no tree of keeps the old shader silhouette; `fs.noMacroImp = true` shows them for comparison. Live (`shots/gf6/imp4_*`, Forest Path after Generate world, 150-600 m, fog off): the impostors match the window's own winter broadleaves in tone and form, where the silhouettes were dark blobs; probe 15-16 ms/frame both ways, same draws. Far canopy from the bakes (2026-12-20): each bake's mean albedo (coverage-weighted over its 16 views, read back once) sets the crown colours per kind (conifer, broadleaf + birch, snag; `canopy.js` `setCrowns`, `FAR.color` with snow where a kind has no bake), and the macro chunks store cover / conifer / snag shares per vertex so the colour is a uniform (no chunk rebuild); the ring follows (`fw` weight). The mid tier fades out per pixel over the canopy's own fade-in (`lod.json` `fade` 2.2-2.6 km), and its coverage noise is Live's (white hash + golden-ratio step per frame, `live/pipe.js` LQN), so TRAA and the quick render's frame average resolve it into soft twig haze instead of a fixed stipple strip. The dark mass behind `imp4` was not the canopy (white crowns changed 0.1 % of it) but a steep east-facing slope: bare rock (G9-G15) in the mountains' sun shade, whose albedo factors `LOOK.shadow` 0.45 and `steepShade` 0.62 were tuned for a full sun; they now scale with the sun's intensity (`ring.js` `shadowK`, `chunks.js` `steepK`: unchanged at ≥ 1, ~0.89 / 0.8 under Forest Path's 0.2), as the window's shadow map does. Live (`shots/gf7/imp4_*`, `*_strip_cmp`): 36 % of pixels change, the band 9 levels lighter and the strip soft; sunny copy (`sunny_*`, intensity 1.4): 12 % change, mostly the far trees' stipple gone, the full-sun shaded rock face stays dark as it should. **Not done**: the far tier bakes colour only, no canopy normal; no 15 m dithered tier fade (the mid tier fades in at 150-300 m by distance); unedited frozen layers still save their `pts`; the contrast edges ramp over 1.5-3.5 m (plan: 3-6 m) with no 6 m feather band; the chunk workers are capped at 3 (plan: cores − 2). The seam past 5 km (the ring's near-black forest) is closed: see 2g |
| G1-G8 | built | G1 `regions.json` + `regionAt` (warped 300 m, 200 m blend, grain field, parity bands). G1 clumps (26 / 150 / 600 m, mean 1; feathered by the per-candidate threshold, meadow edge ~6 m), G2 zones and aspect, G3 veterans (all wider, `FLAG.WIDE`), birch groups (≥ 1.5 m from survivors and from each other, decided per group so chunks agree), crest snags, G4 edges + size gradient in `trees.js`. G5 ridges, G7 flats, G8 knolls (on flat floors and lake shores, never on channels or water) in `height.js`. G6 in `layerCol`: lee snowline −220 m and cover × 1.3, crests above the treeline bare. `macro-check`: per-layer determinism (8 grids, 5 lists, 2000 region lookups), knolls per region, range spacing across the grain (median 2350 m), trees/ha per region (80/84 neighbour pairs differ ≥ 20 %), `--map` by region, species zone and disturbance. Deviations kept: the size gradient runs k × 0.6-1, not 0.6-0.85 (`species.json`), on purpose (decided 2026-12-20: dense, good stands reach full height); rock and avalanche edges follow the 20 m grid masks; crest rock also needs slope > ~17° |
| G9-G15 | built | G9 avalanche strips, burns (70 % birch, 15 % snags), windthrow gaps in `trees.js`; inside the window the floor logs of a windthrow patch lie downwind ±15° (`floorPlace.js` via `MF.lyr.windthrow` / `downwind`; `ground-floor-check`: other placements unchanged). G10 parity bands (`macro-check` trees/ha). G11 peaks: horn / dome / block, dominant horns, 3 km apart. G12 cirque basins and the peak-upstream keep rule (`macro-check`: 7/7 kept lakes have a peak upstream). G14 sharpness by roughness; crest cells (top 3 % curvature) hold a talus +0.1 steeper, peak cells 45°. G15 scree spread is drawn: `layerCol` rubble tint from `masks.scree`, and horizontal rock bands (16 m period, wobbled) on faces over ~40°, on the window and the macro chunks alike. Deviations kept: thermal does not skip crests and steep peak cells outright (that made 9 % cliff-curtain cells, limit 1 %), they relax to a steeper angle instead; the sharpness power runs 1.7-2.5 (1.5-2.5 tripped the flat-plain check); avalanche strips are 20 m grid cells plus a half-strength shoulder, not 15-30 m. Live L2 (2026-12-20, Forest Path, snowline lowered to 700 m, same camera): the lee-snow factor and the G15 bands/scree change the frame by a mean of 0.2 / 0.4 levels, because every current scene's ground is snow below the snowline too; they only show in a snow-free scene. Bare rock in winter (2026-12-20): faces over ~40° (`layerCol` slope 0.75-0.9) and windward crests from 200 m below the treeline up shed their snow even above the snowline, and rock and scree are darker (0.27 / 0.42); on the macro chunks, where the tint is rock-dark, the snow's sheen, clearcoat and subsurface glow go (`chunks.js`), so rock reads as rock, not grey snow. `macro-check` "bare rock in winter" (45° face above the snowline 0.29, 15° snowfield 1.02). Live L2 (`shots/gf6/rock4_*`, fog off): 18 % of pixels darker by > 8 levels, the steep faces show as banded rock |
| 5 atmosphere | built | `atmos.js`. Valley fog: `lowPass(g)` averages the macro land to 128² (78 m texels) plus three radius-3 box passes; the height-fog base and top (`FB0` / `FTOP`) are offset by that low-pass at each point minus its value at the camera target, in the editor haze (`fog.js` `fogOD`), the Live froxel sigma (`froxel.js`) and Live's analytic fog past the grid (`pipe.js` `fogAt`). Low cloud: a band `snowline` −250..+250 m (bump profile, so its density fades over ~200 m at the top and bottom instead of cutting the ridge in a line) × a tiling 12 km cover noise (~33 %) × `S.world.lowCloud` (0-1, default 0.3, 0.0025/m at 1); in the froxel sigma and, past the grid and on sky pixels, as an exact band integral in `fogAt`. Not a 4th tracer volume (Render is parked). All of it is 0 with the world off (`macro-check` phase 5: valleys 100 % under a 66 m layer, ridges > 100 m above the low-pass 0 %). Live L2 (`shots/gf5/a_*`): 29 % of pixels change; the far ridge's top goes into the cloud deck, the valleys between hold fog. Retuned 2026-12-20 (`shots/gf6/cloud_before` / `cloud_after`, same view): the ridge no longer ends in a hard white line |
| 1+ Final preset | built | `quick.js` `stillScale`: Final is capped by `finalMax` 2560x1440, the device's `maxTextureDimension2D` and a GPU-memory estimate (`finalBpp` 192 B/pixel of Live targets ≤ `finalMemMB` 2048: 2560x1440 ≈ 675 MB); explicit sizes too. The screen-probe grid is already sized from the drawing buffer when the Final pipeline is built. Final stays disabled in the preset menu and refused by `quick()` until a Good run finished in under 60 s (before, a missing Good run let it through). `quick-final-check`. Live L3: from a 525x656 canvas, Good 1.4 s, Final 1050x1312 in 1.8 s; Final before any Good is refused. The 192 B/pixel is an estimate: WebGPU reports no memory use |
| B movable window | missing | Window X / Z sliders exist (`wire.js`); no `src/world.js`, no "Edit here" |
| 6 path tracer | parked | |
| Feedback loops | partial | golden seeds fixed in `tools/graph/golden-seeds.json` (used by the river and rock checks); no `--stats` / `--seeds` in `macro-check`, no `docs/loop-log.md`; `--map` exists |

## Core decision: macro world + detail window

Today everything assumes one 900 m square: a 301² grid of 3 m cells over ±450. Examples:
- `src/terrainField.js:13-22`
- `src/graph/lib/heightField.js:17`, where `GRID` is fixed at 301² over ±451.5
- `src/water.js` (36 hits)
- about 99 `450` and 32 `301` literals in 25 files

A 3 m grid over 10 km would be 3333² = 11M vertices, and erosion, lakes and sculpt all walk the full grid. That does not scale. So the world gets two layers:

| Layer | Extent | Resolution | Built by | Editable |
|---|---|---|---|---|
| **Macro** (new) | ±5000 m | 20 m height grid (501²); chunk meshes 8 m to 312 m cells | new `src/macro/`, dedicated worker | world settings only |
| **Detail window** (existing) | ±450 m | 3 m grid, all current features | existing pipeline | sculpt, lakes, rivers, streets, towns, tree layers |

### How the heights combine (exact)

- `M(x, z)` is a plain main-thread function. It samples the 501² macro grid bicubically and adds 2 analytic octaves below 20 m.
  - It is **not** a graph node that crosses the worker pool. After a worker transfer a HeightField keeps only its 301² window grid (`heightField.js:12,17`), so the macro data would be lost.
  - The grid lives in a module cache keyed by `world.seed|mtnH|mtnScale|erosion`, like `erodeGrid` (`src/graph/lib/erode.js:26-29,160`).
- **There are two height paths, and both get M:**
  1. `makeTerrain` in `src/graph/lib/terrainH.js`, used by `H`, `Ht`, `Hg`, `tCol` and `snDepth` (`terrainField.js:46-57`).
  2. The graph stage stack, `src/graph/lib/terrainStages.js`.
  `tools/graph/world-fine-check.mjs` is extended to prove that both paths agree.
- **The window is blended as the last step, not the first:** `H = M + w · (Hdetail − M)` with `w = 1 − sstep(400, 450, max(|x|, |z|))`.
  - `Hdetail` is the existing stack computed on top of a local base `M`.
  - The existing `sstep(360, 450)` fades only the shape (`terrainH.js:57`). Base noise, drifts, sculpt, river cut and erosion are not faded today, so this new final blend is needed.
- **Height datum: y = 0 stays the window's water level.** The window code is full of absolute water heights:
  - the lake bed `lp = -1 + …` and the `max(h, 0.4)` bank clamp (`terrainH.js:100-107`)
  - the tCol lake tint `sstep(-0.8, -0.95, h)` (`terrainH.js:151`)
  - `bumpN` at `h < -0.7` (`terrainField.js:132`)
  - the lake-bed material split `< -0.8` (`nodes/terrain/mesh.js:81`, `nodes/legacy/terrain.js:73`)
  - `lakePaint.js:83` `g0 < -0.8`
  - `wet < -0.65` (`plantFit.js:37`, `nature.js:519`)
  - the reed band −1.03..−0.95 (`water.js:693`)
  - the shore at y 0.23 (`water.js:697`)
  - the painted-lake fallback `: 0` (`water.js:874`)

  Rather than touch them, the macro field is shifted: **`M' = M − L0`**, where `L0` is the macro height at the window's chosen water level (the valley floor at the window centre, or the lake at `lakeX, lakeZ` when on). Everything the window sees is relative to 0, exactly as today. M is flattened to `L0` under a window lake disc plus a 30 m margin. Rules that need true altitude (species bands, `treeline`, `snowline`) read `M' + L0`. A grep test in `macro-check.mjs` lists any remaining absolute water literals.
- **Window erosion follows the macro slope.** `erodeGrid` builds its input `hv` from local noise only (`erode.js:36-38`), and the window's auto-streams come from it. With `world.on`:
  - `hv` includes `M'`, and the macro cache hash joins the erosion cache key (`erode.js:26`).
  - The window's own auto-streams are off. Only the river handed in from the macro rivers (3b) runs.
- **Meshes don't overlap.** The macro material discards fragments where `max(|x|, |z|) < 450`, and the window mesh gets a 10 m skirt. Chunk borders therefore never need to line up with ±450, and there is no z-fighting and no hole.

**Window offset, from phase 2.** The macro grid is generated once, in its own coordinates. The window centre `(wx, wz)` picks the spot by sampling: `M(x, z) = grid(x + wx, z + wz)`. Shifting the noise domain instead would mean regenerating (erosion isn't translation-invariant). The window itself still sits at the scene origin, so nothing in the window code moves. Phase B only adds moving `wx, wz` later.

## Budgets (slow laptop, Live)

| Item | Budget | Basis |
|---|---|---|
| Macro terrain | ≤ 350k vertices drawn | ~300 pooled chunks of 33² |
| Chunk churn | fixed mesh pool, shared index buffer, vertex buffers rewritten in place | creating render objects is the cost, not the ~35 KB upload |
| Real tree meshes | the window's frozen Matérn trees, capped at 6000 (4a) | `lodRec`, `src/main.js:429-483`; shapes already drop above 2500 trees (`main.js:975`) |
| Impostors | ≤ 150k quads | Matérn density (4a), mid tier to 2.5 km, thinned to 50 % beyond 1.5 km |
| Impostor shapes | 2-3 per species + 2 snag shapes, 12-17 total | each grown shape is ~15 s and ~25 MB with its LOD sets (`main.js:975`); bake, then dispose the geometry |
| Far canopy | 0 extra draws | baked into the macro material from the analytic density, not tree lists |
| Main-thread work from streaming | ≤ 4 ms per frame | everything else in workers |
| Workers | one dedicated macro worker + chunk workers | the graph `WorkerPool` is `min(2, cores−1)`, only 1 on a 2-core laptop (`graph/world.js:152`), so it is not shared |

Log depth is already on (`src/view.js:13`, `pipe.js:55`), so 16 km is fine for precision. Its cost is lost early-Z, so impostor overdraw needs watching (alpha-tested quads).

## Phase 0: run and spike

- `npm install`; copy `vendor/gpt` back from the original download (`index.html:14` maps `gpt/` there). Check `py tools/claude_pipeline.py local` and `/#dev` on port 8768.
- Three short spikes in `/#dev`, each answering one unknown before any phase depends on it:
  1. Does `readRenderTargetPixelsAsync` read a HalfFloat target (it returns Uint16)?
  2. Does the r187 velocity pass remove projection jitter (`setViewOffset`)?
  3. How big is a WebGPU canvas or render target before `maxTextureDimension2D` or memory fails on the laptop?

## Phase 1: Quick render in Live

What exists today:
- Live accumulates only through TRAA (`src/live/pipe.js:162-164`), froxel history (0.9) and GI hysteresis.
- `lqIdle` stops drawing 3 s after the last change (`main.js:6814-6823`).
- `compose` saves at the canvas size outside Render mode (`src/film.js:265-268`).
- TRAA in r187 calls `camera.setViewOffset` itself on every render and then `clearViewOffset()`, so any app jitter or tile offset is overwritten.

New `src/live/quick.js`, `fs.quick({ preset })` in `/#dev`. The steps:

1. **Button**: in the lens bar, plus File › Export › "Quick render". It does not go in the render bar, which only shows in Render mode (`index.html:56` `data-when="rendering"`, `main.js:2666`).
2. **Pipeline variant `q.traa = false`**: add a flag to `lqPipe` (`pipe.js:30`). Cache it under its own key next to the existing per-camera cache (`main.js:6657-6668`). With TRAA off, our jitter survives.
3. **Freeze**:
   - Block `lqIdle`. (`lqMoving` needs no change: jitter only touches projection [8] and [9], and it reads [0] and [5], `main.js:6649`.)
   - Hide the overlay while accumulating: the `lin` output already mixes it in (`pipe.js` `OUT[1]`).
   - Set `S.cam.shutter` to 0 for the still, so camFx motion blur ignores jitter velocity (`pipe.js:149-153`). Restore it afterwards.
   - Use the full effect set: `scale: 1`; SSGI and SSR at full resolution instead of `q.scale * 0.5` (`pipe.js:91,98`); more screen-probe rays.
4. **Warm-up**: render 20 frames at the final camera with no jitter, so froxel history (`froxel.js:146,211`), screen-probe history (`screenprobes.js:81,120`) and DDGI settle. Then start accumulating.
5. **Accumulate in linear**: per frame, apply a Halton(2,3) sub-pixel `setViewOffset`. Read the linear output from the existing `lin` path (`main.js:6781-6785`, `pipe.js:176-182`), not the tone-mapped and dithered `OUT[0]`. Add it into a float `RenderTarget`. At the end, run the average once through the normal output transform (AgX and the overlay mix), then `compose(canvas, true)` → `saveFile` (`main.js:4447`). The average also removes the per-frame card alpha noise (`pipe.js:21-26`) and the IGN noise in contact shadows and DOF.
6. **Presets**:

| Preset | Size | Warm-up + frames |
|---|---|---|
| Draft | 0.5x canvas | 10 + 8 |
| Good | 1x canvas | 20 + 32 |
| Final | larger drawing buffer like Render mode (`main.js:2293-2312`), capped at 2560x1440 by the screen-probe grid (`screenprobes.js:27`, `CH = 180`) unless that grid is raised | 20 + 64 |

   Progress goes on the HUD; Esc cancels.
7. **Tiles: deferred.** SSR marches up to 400 m (`pipe.js:99`), and bloom, DOF and fogblur are wide. A 64 px guard band is not enough, and 25 % overlaps cost more than they give. Revisit only if sizes above 2560 are needed. If they are, run bloom once on the assembled linear image.
8. **Memory at Final**: `compose` makes 4-5 full-size canvases (`film.js:269-314`). That is fine at 2560x1440 (~75 MB), not at 8192².
9. **Check**: `tools/live-audit/run.py --quick` times all three presets on Hill Line and Fog Grove, and saves the PNGs next to a plain Live screenshot of the same camera. No Render-mode reference, because Render is too slow on this PC.
10. **Slow-PC defaults**: every preset first runs a 3-frame timing probe. If one Live frame takes over 250 ms, it drops GI and froxel (falling back to `volFog`, `pipe.js:138`) and SSGI for the still, and says so in the HUD. Final is only offered when Good finishes in under 60 s.

## Phase 2: macro terrain (ships with its fog fix)

### 2a. Height grid: `src/macro/height.js` (pure, Node and worker)

- `macroGrid(world)` → `Float32Array(501²)`, 20 m cells over ±5000. **One fixed order** (G item numbers in brackets):
  1. Regions table (G1) and the grain vector field.
  2. Ridged multifractal with domain warp, stretched along grain (G5), sharpness by region (G14).
  3. Peaks added (G11). This needs each region's 90th percentile from step 2.
  4. Priority-flood pit fill. `erodeGrid` has none: pits keep −1 (`erode.js:57`).
  5. Stream-power incision (100-200 iterations) plus 4 thermal passes. Crest cells and peak cells steeper than 45° are skipped by thermal (G14, G11). This is a **new** function. `erodeGrid` normalises to std 8 and tanh-limits the result to 0.15-0.75 m (`erode.js:46,140-142`), so it is a detail pass, not a landform pass.
  6. Flow accumulation.
  7. Valley-floor flattening (G7) and cirque basins (G12).
  8. Final pit fill, then flow again.
  9. Derived layers: lakes (3c, G12), rivers (3b), avalanche gullies (G9), scree spread (G15), sun-shadow grid (2d).
- Knolls (G8) and other features smaller than a 20 m cell are **vector lists** with a spatial index, not grid edits. `M` and the chunk workers evaluate them analytically. They are placed off channels and lakes, so they never dam a river.
- **Shipped once to every chunk worker:** the height grid, flow, masks (about 1 MB each), the region table and the river polylines.
- Cost on a slow laptop: noise ~0.2 s, fills ~0.1 s, stream power 1-3 s, total a few seconds. It runs in the dedicated macro worker. The result is stored in IndexedDB (`lib/saves.js`) by key, never in the scene file or undo history.
- Slider changes to `S.world` are debounced by 600 ms and rebuild in the background. The old grid stays live until the new one is ready.
- Graph: `terrain.noise` is a source node with no height input (`nodes/terrain/noise.js:18-30`). It gets an optional `macro` toggle and a version bump. When the toggle is on, it uses `M` as its base through the main-thread function. Old graphs migrate with the toggle off (`migrate.js:56-65`).

### 2b. Chunk meshes: `src/macro/chunks.js`

- Quadtree with a 10 km root and 312 m root cells. Leaves are 256-312 m with 8-10 m cells (33² grid).
- A node splits while `distance < 2.5 · size`. Neighbours differ by at most one level. 10 m skirts hide cracks.
- A fixed pool of ~320 meshes shares one index buffer. A chunk's positions and normals are built in the worker and copied into a free pool slot.
- **The window gets the same colour layers.** The window's `tCol` has no altitude, scree, treeline or rock layers today. With `world.on`, `tCol` calls the same layer functions as `macroMat`. Otherwise any window not on a low valley floor shows a square colour seam.
- The macro material is derived from `snowMat` (`src/snowmat.js`), with the same snow, `tCol`-like tint rules and normal tiling, so colour matches across the 400-450 blend band. On top of that:
  - altitude and slope layers: forest floor below the treeline, meadow, scree, `rock_08` on slopes over 35°, snow above the snowline with wind-scoured gaps
  - far canopy (4c)
  - the snow normal tiling switches to a 4x coarser scale beyond 300 m, to avoid moiré (`snowmat.js:322`)

### 2c. World-size fixes (all of them, with the actual numbers)

| What | Now | Change |
|---|---|---|
| Edit / path camera far | 3000 (`view.js:41,43`) | 16000 |
| Trace culling far | `tcW.far` 6000 (`main.js:539`) | 16000 |
| Top camera | far 1500, y 600 (`view.js:49-51`), ±60·zoom (`main.js:2343`), minZoom 0.05 (±1.2 km) | y = mtnH + 200, far = y + 200, minZoom 0.006 (±10 km) |
| Fog | solid fog colour past 3.1 km (`fog.js:61-62`), AIR 1200 (`:257`), 440 caps (`:78`, `pipe.js:115,125`) | aerial perspective on optical depth to 16 km; **must ship with 2b**, or the mountains are invisible |
| Froxel far | 1500 (`froxel.js:34`) | keep; the analytic law continues past it |
| `hitGround` | marches to 1500 m (`main.js:5225-5245`) | march on `M` to 16 km with a coarse step, refine on `Ht` inside the window |
| Editor grid | `GridHelper(900, 90)` (`main.js:4950`) | unchanged (window only) |
| Sun shadow | ±60 m, far 600 (`view.js:35-36`) | unchanged; the horizon term covers the far terrain (2d) |

### 2d. Mountain shadows

- On each sun change (debounced), the macro worker marches a **sun-shadow grid** at 501² toward the sun, taking about 0.5-1 s. The result is one texture over ±5000, so its edges are clean (no 8-direction interpolation).
- **The window material samples it too.** Otherwise window ground beyond the ±60 m sun shadow stays lit while the macro valley next to it is in shadow.
- G6 reuses the same march, with the wind direction instead of the sun, as an upwind-exposure grid.

### 2g. Horizon ring (10 → 60 km)

A 10 km world holds one or two 500-1500 m peaks, but not whole ranges: a big massif is 5-15 km across at its base. Classic "range behind range in haze" views see mountains 20-60 km away. At that distance only the silhouette matters, so a third, very cheap layer adds them.

| | Value |
|---|---|
| Extent | ring from 5 km (the macro edge) to 60 km |
| Grid | `horizonGrid(world)` → `Float32Array(301²)` over ±60 km, 400 m cells; the inner ±5 km is ignored |
| Shape | ridged noise at 3-4x the macro wavelength, peaks 2000-3500 m (`S.world.horizonH`), ranges as 2-4 concentric bands with valleys between them, so they layer in depth |
| Join | in a 2 km blend band from 5 to 7 km, height = `mix(macro edge, horizon)`, so there is no wall at the macro edge; the macro grid's outer 500 m is lowered toward the band |
| Erosion | none: only a 3x3 smooth and a ridge-sharpening power |
| Mesh | one static ring mesh, about 150 × 150 cells with denser rings near 5 km, about 40k triangles, built once in the macro worker (~0.3 s) |
| Material | `macroMat` without forest and without detail textures: snow above `snowline` (raised by distance for the colder high peaks), rock on steep slopes, a dark forest tint below the treeline, all from vertex colour |
| Shadows | the sun-shadow grid (2d) is extended over the ring at 400 m |
| Fog | aerial perspective to 60 km: the fog far plane and `FOGCAP` go to 60000 when `world.on`; the optical-depth law gives the fading layers by itself |
| Camera | far plane 65 km; log depth is already on (`view.js:13`), so precision holds |
| Trees and tracer | none; `noTrace` |
| Placement | horizon peaks are biased to the view directions that `pickWindow` scores as open, so the window sees ranges down its valleys |

Budget: +40k triangles, +0.36 MB grid, +0.3 s build. L2 adds a target: at least 3 depth layers in the distance band, from valley views.

### 2e. State: `S.world`, in `DEF()` and `LIM` in `src/state.js`

| Key | Default | LIM |
|---|---|---|
| `on` | `false` | |
| `size` | 10000 | 2000-10000 |
| `seed` | 1 | |
| `mtnH` | 900 | 0-1500 |
| `mtnScale` | 1 | 0.5-2 |
| `erosion` | 0.6 | 0-1 |
| `treeline` | 1150 | 600-1600 |
| `snowline` | 1300 | 400-1600 |
| `cover` | 0.6 | 0-1 |
| `horizonH` | 2800 | 0-3500 (0 = no horizon ring, 2g) |
| `wx`, `wz` | 0, 0 | window centre in macro coordinates; set by 3a in phase 2, moved by phase B |

Wind is **not** a new key. `S.wind.dir` already exists (`state.js:68`, default 30°), and drifts, `bumpN` and the snow ripple lattice (`snowmat.js:41-57`) are built for it. G6 and G9 read `S.wind.dir`, meaning the direction the wind blows from.

With `on: false`, old scenes and presets behave exactly as before. A save holds only these numbers.

### 2f. Check: `tools/graph/macro-check.mjs`

1. The same seed gives the same grid hash.
2. With `on: false`, `H` matches today's at 1000 random points.
3. No height jump over 0.05 m across chunk edges, and none over 0.05 m across the 400-450 blend band. This is tested on the **chunk mesh vertices** (8-10 m cells) against the window mesh edge, not only on `H`.
4. Both height paths agree (via `world-fine-check.mjs`).
5. The grep test for absolute water literals (Core: height datum).

## Phase 3: landform, water, window placement

- **3a. Window placement** (moved into phase 2). After the one full macro run, candidate spots are scored: valley floor, slope under 15°, open view to peaks, water within 1 km. The best spot becomes `wx, wz`, applied as a sampling offset. Nothing is regenerated.
- **3b. Rivers.** Flow lines of the 20 m grid above a flow threshold become macro river polylines and water ribbons. Where a river crosses the window, it is handed over so it is carved once and has no gap:
  - The macro channel is **not** carved into the `M'` the window builds on. Inside the window, only the window's `riverCarve` cuts.
  - With `world.on`, the window path clamp becomes ±450 instead of ±440 (`erode.js:253`), and macro water is discarded only inside ±450. So the ribbons meet at the edge.
  - The window's `riverPath` is resampled from the final macro polyline (meandered if G13 is ever done) to ≤ 200 points (`main.js:5791`).
- **3c. Lakes.** Basins from the pit fill larger than 2 ha become flat water planes, frozen above `snowline − 300`. The window keeps its own lake code.
- **3d. Cliffs and outcrops.** Placed on slopes over 40° within 400 m of the camera. They reuse the boulder and outcrop geometry, but **instanced**, not as per-object `prop` builders (`forest.js:428`), and kept out of saves.

## Phase 4: forests at scale

### 4a. One placement rule for the whole world: `src/macro/trees.js` (pure)

- **Matérn type II thinning on a global 2 m candidate grid.** Each cell holds one candidate (position, priority, species roll) from `mul(world.seed ^ hash(i, j))`.
  - **Every candidate blocks, whether or not it passed the density test.** A candidate survives if it passes the density test and no candidate within its species spacing has a higher priority.
  - Survivors are then about `p · ρmax`, linear in the density `p`. The blocking test only needs neighbours' hashes, not their density, so it stays cheap. If only passed candidates blocked, the output would saturate: spruce would be about 505/ha at p = 1 and still about 390/ha at p = 0.3, and the clumps would vanish.
  - The rule is local. A chunk needs a margin of one spacing plus the birch group radius, about 13 m (G3). Chunks agree with no shared state.
  - Cost: about 24k candidates per 312 m chunk, roughly 20-40 ms in a worker.
- **Density `p`**:
  - `cover` × the combined noise of G1. That noise is **normalised to mean 1**, so `cover` still means cover.
  - Cut by slope over 38°, by altitude above `treeline` (sparse 1-3 m krummholz in a 150 m band), by water, by rock, and by avalanche gullies (G9).
  - The clump and clearing noise of `gen/forest.js:138-145`, in world coordinates.
- **Realistic counts:**
  - The ceiling is about 1/(πr²): roughly 200-500 trees/ha for spruce (d 2.5-4) and 65-200/ha for beech (d 4-7) (`forest.js:23-27`).
  - At 60 % cover that is about 0.7-2 million trees over 100 km², depending on the species mix.
- **Species**:
  - < 500 m: beech and hornbeam, with alder by water.
  - 500-900 m: mixed.
  - 900 m up to the treeline: spruce.
  - Birch in clearings.
  - These use the `SP` presets (`forest.js:22-29`).
- **The window uses the same rule.** With `world.on`, the trees inside ±450 are the Matérn trees of those chunks, frozen into ordinary `trees` layers. They are grouped by species and 300 m tile, with the same `pts` row format, `[x, z, k, lean, yaw, bend, shape, sx, sy, sz]` (`forest.js:351-391`).
  - Density and species therefore continue across the window edge, with no square and no duplicates.
  - Macro impostors are masked inside ±450.
  - `forest()` stays for `world.on = false`.
  - **Count cap**: at cover 0.6 the window would get 15-25k real trees, against a default of 1.5k (`FOREST_OPT`). The window is capped at 6000. The rest of the density inside the window is thinned by priority, so the biggest gaps open far from the camera spot. `lodRec`'s level-0 rules and save size stay as today.
  - **Edits survive regeneration.** Frozen layers carry `p.gen = { worldHash, tile }`. Their `pts` are left out of saves unless the user edited the layer. On a seed or cover change, only unedited layers regenerate.

### 4b. Tiers

| Tier | Where | Drawn as |
|---|---|---|
| Near | inside the window | existing layers, LOD and impostors (`lodRec`; impostors from ~120 m in Live: `impD` 60 × `LQLOD.k` 2) |
| Mid | outside the window, to 2.5 km (thinned to 50 % beyond 1.5 km) | macro impostors: one InstancedMesh per shape (12-17 total), fed by all loaded chunks |
| Far | beyond 2.5 km | canopy colour and normal baked per chunk from the **analytic density field** (crown cover, snow load, gaps, zone colours), not from tree lists; no draws |

- **Culling: CPU, per chunk.** A chunk's instance range is in or out by bounding box. Instances are written to the shape's InstancedMesh only when the chunk set changes, not every 200 ms like `lodRec` does (`main.js:465-481`).
- **The impostor view (1 of 16) is picked in the vertex shader** from the camera direction, instead of on the CPU (`I.bill`, `main.js:473`). There is no GPU compute culling: 150k quads is a small vertex load, and overdraw is the real cost.
- **Instances**: 16 bytes each (x, y, z as float, packed yaw, scale and shape). Each chunk owns a fixed slot range in its shape's buffer, filled from the worker's array with `TypedArray.set`.
- **Shapes**: 2-3 per species, plus 2 snag shapes for burns and crests (G3, G9). Where possible they reuse shapes the window layers have already grown. Bake them through the existing budget (20 ms per 150 ms, `impostor.js:44-45`), then dispose the grown geometry: about 1 MB of atlas each, instead of ~25 MB of geometry.
- **Tier fade**: dithered over 15 m using the stochastic alpha of `pipe.js:21-26`. TRAA averages it in Live; accumulation averages it in Quick render.

### 4c. Streaming

- Chunks are ordered by distance, weighted to the view direction. Chunk workers: `max(1, cores − 2)`, separate from the graph pool.
- Tree arrays are kept in an LRU of 512 chunks. At 16 B per tree that is about 48 KB per chunk, ~25 MB in all. The mid tier alone needs about 300 chunks, so a smaller LRU would thrash.
- Macro trees never enter `objs`, saves or undo.

## Phase G: generation for composition (inside phases 2-4)

Goal: the world itself is built to be interesting wherever you stand, with no camera scoring. All rules are pure and seeded (`mul`) and run in `src/macro/`, so they are testable in Node. The items are ranked by impact for the effort. Each says where it hooks in.

### G1. Regions (the base for 5, 10 and 11)

- A 1.5 km jittered grid of region centres. The region lookup is **domain-warped** (about 300 m), so borders wander instead of running as straight Voronoi lines.
- Continuous traits (`density`, `roughness`) blend over 200 m. Discrete traits are never blended:
  - `peak` belongs to one region centre.
  - `disturbance` is a patch mask, so it can't be blended.
- `grain` (ridge direction) is a **smooth vector field** interpolated over the region centres. Blending two stretched ridge fields would crosshatch.
- **Neighbour contrast is chunk-local** (G10): the grid parity `(i + j)` even gives the dense band (`density` 0.7-1), odd gives the sparse band (0.3-0.6), plus jitter. There is no greedy pass and no global order.
- Optional later: vegetation character per watershed, so borders follow ridges.
- The region table is built in macro step 1. It is shipped to chunk workers and never saved.

### Ranked items (revision 3)

| # | Item | Phase | Hook and rule |
|---|---|---|---|
| 1 | Clumps, not carpets | 4a | `p` = `cover` × the product of three world-space fbm scales (26 m, the clump noise of `forest.js:138-145`; 150 m stands; 600 m patches), **normalised to mean 1**. Feathered edges come from a jittered threshold over a 6 m band. |
| 2 | Altitude and aspect zones | 4a | Species bands at true altitude (`M' + L0`): 500 / 900 m / `treeline`. Borders wobble ±40 m by noise with a sharp 20 m transition. North-facing slopes shift the bands 100 m lower, south-facing 100 m higher. |
| 3 | Accents | 4a | Veteran trees ×1.2-1.35 in height with wider `sx/sz` (×1.4-1.8 would hit the `k` clamp of 1.6, `forest.js:358`, and make 50 m beech), about one per 2 ha of meadow. Birch groups: a survivor in a burn or clearing spawns 2 or 4 birches 1.5-6 m from it, at least 1.5 m from any other survivor. Snags on high-curvature crests within 150 m of the treeline (snag shapes, 4b). |
| 4 | Edges of contrast | 4a | Water, rock (slope > 38°) and meadow masks cut `p` to 0 over 3-6 m. Plus a **size gradient**: where `p` is low, trees are younger and smaller (k × 0.6-0.85), so edges don't stand like walls. **Deliberate deviation (2026-12-20):** the code keeps k × 0.6-1, so dense, good stands reach full height. |
| 5 | Layered ridges | 2a | Ridged noise stretched **1.5-2:1** along the grain field, plus domain warp. Ranges sit 1.5-3 km apart. Erosion makes the spurs. |
| 6 | Snow by wind and slope | 2b, 2d, window `tCol` | Uses `S.wind.dir` (the direction the wind blows from). Exposure comes from the **upwind-exposure grid** (2d march with the wind direction), not the pixel normal, and is neutral (×1) on flat open ground. Sheltered lee slopes ×1.3 snow; exposed crests above the treeline become bare rock. Applied in the window's `tCol` vertex colour, where `snowMat` (a plain `MeshPhysicalMaterial`, `snowmat.js:275`, with no mask) and the tracer both see it, and in `macroMat`. |
| 7 | Flat areas as rest | 2a step 7 | Valley floors (low slope, high flow) and a 3 km plateau mask are flattened toward a 150 m low-pass `L`: `L + (h − L) · k`, k = 0.25-0.5. No terraces, which read as stepped contours. A final pit fill and flow run come after this. |
| 8 | Knolls and outcrops | 2a vector list + 3d | 3-8 per region, as **asymmetric drumlin / roche moutonnée shapes** (2:1, warped, steep end facing the old ice flow = grain), 10-30 m long, 3-8 m high, on flat floors and lake shores, never on channels or lakes. About 30 % carry an instanced outcrop. |
| 9 | Disturbances | 2a step 9, 4a | Avalanche paths: gullies (slope > 30°, high flow) get 15-30 m strips of no trees down to the floor. This is the only avalanche rule (4a refers to it). Burns: a 100-400 m patch per `burn` region, 70 % birch, 15 % snags. Windthrow: outside the window, gaps plus snag-free openings aligned to the wind. Inside, floor logs get a direction override to `S.wind.dir` ±15°, instead of falling away from the stand centre (`floorPlace.js:203`, at most 8 per stand, LIFE only). |
| 10 | Contrast between neighbours | G1 | Grid parity bands plus jitter (G1). Checked by L1. |
| 11 | Dominant peaks | 2a step 3 | A ~25 % chance per region, at least 3 km apart, plus 1-2 world-dominant peaks by rank. Shapes: horn (3 faces), dome or tilted block, 1.3-1.6 × the region's 90th percentile, clamped so the world max stays ≤ `mtnH`. Thermal erosion skips peak cells steeper than 45°, so horns don't slump. |
| 12 | Lakes at valley heads | 2a steps 7-9 | Carve a few deliberate **cirque basins** below peaks (ridged noise plus stream power leaves few lakes). Keep basins over 2 ha that have a peak **upstream** (opposite the outflow), tested with a line-of-sight march. Each basin's random roll is keyed by its outlet cell. Others are kept with 25 % chance. |
| 14 | Strong silhouettes | 2a steps 2, 5 | Ridged sharpness power 1.5-2.5 by region `roughness`. Thermal skips crest cells (high positive curvature). |
| 15 | Rock bands and scree fans | 2a step 9, 2b | `macroMat` strata: horizontal bands by height noise on slopes over 40°. Scree: **multiple-flow-direction spread** from cliff cells (slope > 45°), fading with distance, until the slope drops below 35°. A single D8 path would make streaks. |

Moved to optional (audit: high cost, low certainty):
- **13** Meandering rivers: offset by noise along the river length (not a sine), clamped to the valley-floor width.
- **16** Trails: `gen/streets.js` only makes paved surfaces with kerbs (`streetPlan.js:112-117`), so trails need a new snow-path profile on the ribbon frame and snow cover. Plus A* on the 20 m grid (cost 1 + 25·slope²), smoothing and switchbacks, and a decision on whether trails are derived or saved.

### Optional later (not scheduled)

- **13** Meandering rivers (above).
- **16** Trails (above).
- **17** Frozen lake with an open dark channel (the window's river-ice code, ported to macro lakes).
- **18** Lone cabins, a chapel or barns on knolls and meadow edges (the existing building generators).
- **19** Mixed valley profiles: glacial U, gorge, wide floor.
- **20** Islands and spits in lake basins.
- **21** Waterfalls where rivers cross cliff bands.
- **22** Rare special features: an arch, a tower, a frozen waterfall.
- **23** Fences and stone walls (after farms and trails).

### Check: `tools/graph/macro-check.mjs` gains

1. Determinism of the region assignment (G1) and of every mask.
2. A 1024² top-down PNG (`--map`) coloured by region, zone, water, trail and disturbance, for checking by eye.
3. Counts per region (trees per ha, meadow %), so 10 can be verified: neighbours differ.

## Phase 5: atmosphere

- **Valley fog**: the height-fog base follows a low-pass of `M`. Low cloud: one more volume above `snowline` (the tracer stacks 4).
- Built (2026-12-20): see the status table. Low cloud is a fog-density band in Live (froxel + analytic), not a tracer volume, since Render is parked.
- **LIFE** (plants within 60 m, tracks within ±200 m, floor) is camera-relative and stays inside the window. Birds are unchanged.

## Phase 6: path tracer (optional, parked: Render is too slow on this PC)

Only for a faster machine later. Until then, nothing in phases 0-G may depend on Render mode. The one rule that still applies now: macro chunks and macro impostors must not reach `pt.setScene`. Mark them with `userData.noTrace` and skip them in the tracer's scene walk, so Live GI's BVH stays as small as today.

**Built so far (terrain only):** `src/macro/tracer.js` puts the mountains in a real render as two plain meshes (1.9M triangles) with their ground colour baked top-down into two 4096 px maps, plus the horizon ring. The raster meshes stay `noTrace`, and Live GI's BVH is unchanged. Never compile `groundNodes` into the tracer: it took minutes and ran the GPU out of memory. Still missing: macro trees and rock blocks.

- **Window**: as today. `lodRec` render rules give level 0 within 30 m, in view, or for shadow casters up to 100 m (`main.js:520-565`).
- **Macro terrain**: chunks at the current split, merged and capped at 300k triangles.
- **Macro trees**: never impostors (`impostor.js:3`).
  - Within 1 km: LOD2 proxies (`lodGeo` 0.08).
  - Beyond 1 km: a canopy shell, which is the terrain lifted by the canopy height with the canopy albedo.
- **`tooLarge`** (`main.js:2400`): halve the proxy radius and retry once, then fail as today.
- **Check** (only on a faster machine): path trace the camera of a Good quick render and compare.

## Phase B: movable window

- Replace the literals with `W` from a new `src/world.js` (`W.cx`, `W.cz`, `W.half`, `W.n`, `W.cell`), one subsystem at a time:
  - terrain core: `terrainField.js`, `graph/lib/terrainH.js`, `terrainStages.js`, `heightField.js`, `erode.js`, `nodes/terrain/mesh.js`, `legacy/terrain.js`, `gen/terrain.js`
  - water: `water.js` (36 hits), `lakePaint.js` (15), ice, `legacy/water.js`, `nature.js:519`
  - the UV `1/900` uses in 11 files
  - the ±450 node parameter ranges
  - the editor grid
- "Edit here" moves the window to the camera. The window rebuilds (seconds), and the macro trees there are frozen into layers (the same code path as 4a).
- A saved scene stores `wx, wz` plus its window edits.

## Feedback loops

Every phase is tuned by a loop: generate, measure, compare with targets, change **one** parameter, repeat. The loops use fixed **golden seeds** (8 seeds chosen once in phase 2 and never changed), so the results stay comparable between iterations. Each loop appends one line per iteration to `docs/loop-log.md`: date, phase, seed set, the parameter changed, the metrics, pass or fail.

### L1. Numbers loop (seconds, Node only)

- Run: `node tools/graph/macro-check.mjs --seeds golden --stats`.
- Checks:
  - determinism (grid and mask hashes)
  - seams (chunk edges and window band < 0.05 m)
  - per-region statistics against target ranges:

| Metric | Target |
|---|---|
| Spruce density | 200-500 trees/ha |
| Beech density | 65-200 trees/ha |
| Meadow and open share per region | 10-35 % |
| Neighbour contrast (G10) | every pair differs (density ≥ 0.35 or one roughness step) |
| Peak prominence (G11) | ≥ 1.3 × the region's 90th percentile |
| Lakes per world (G12) | 3-12, ≥ 60 % with a peak in view |
| Tree count per world | 0.7-2 M |

- Stop: all targets met on all golden seeds, or 10 iterations. After 10, rethink the rule, not the number (SKILL.md: change the approach after repeated identical failures).

### L2. Picture loop (minutes, headless Live)

- **Cameras**: each golden seed gets 3 cameras placed by rule, not by hand:
  - valley floor looking up the valley axis
  - lake shore facing the nearest peak
  - an overlook on the highest knoll or ridge saddle
- Run `tools/live-audit/run.py --quick draft` (phase 1) on the 24 views, plus a `--map` PNG per seed. These go into a **contact sheet** (one PNG grid).
- **Measured from each image**:
  - **depth layers**: the number of distinct luminance plateaus along the vertical centre-line in the distance band. Target ≥ 3, meaning fog separates the ridges.
  - **horizon height**: target outside 45-55 % of the frame height
  - **open area**: share of near-uniform pixels (sky, fog, snowfield). Target 15-45 %, so there is rest but it isn't empty.
  - **edge clutter**: high-frequency energy in the outer 10 % border. Should not exceed the centre.
- A person (or the reviewing agent) looks at the contact sheet. Each rejected view gets one reason from a fixed list:
  - flat
  - no focal point
  - cluttered
  - seam
  - artificial shape
  - wrong scale

  That reason maps to the G rule to adjust.
- Stop: at least 18 of 24 views pass the measured targets and no view is rejected for "seam" or "artificial shape".

### L3. Speed loop (per phase, on the slow laptop)

- Run `tools/live-audit/perf.js` (per-pass Live ms via `fs.frame()`) and `renderer.info` for triangles and draw calls in Live. Add a worker timer around `macroGrid` and the chunk builds. Not `tools/audit/shot.py`, which path-traces.
- Effects that miss the budget on this PC get a default-off flag for macro scenes, not a removal: GI, froxel, SSR and SSGI are the first candidates.
- Pass when inside the **Budgets** table (terrain vertices, impostors, main-thread ≤ 4 ms per frame, memory). Fail: cut the most expensive item first, then re-run L2 to check the picture survived.

### L4. Realism loop (slow, at the end of phases 2, 4 and G)

- Good quick renders (Live) of the golden views, then the existing blind real-or-fake audit (`tools/audit/batch.py`, see `references/audit.md`). Feed it the Quick render PNGs instead of its own path-traced shots. Check first that `batch.py` accepts external images; if it doesn't, add an input folder flag.
- The findings feed the next L2 round as rejection reasons.

### Where they run

| Phase | Loops |
|---|---|
| 1 quick render | L3 only (time and memory per preset) |
| 2, 3 | L1, then L2, then L3 |
| 4, G | L1, L2, L3, then L4 at the end |
| B movable window | L1 and L2 as regression: the golden seeds must still pass |

## Order

| Phase | Needs | Size | Main risk |
|---|---|---|---|
| 0 run + spikes | | small | none |
| 1 quick render (Draft, Good) | 0 | medium | warm-up time on the slow GPU |
| 2 macro terrain + fog | 0 | large | window blend, two height paths, lake levels |
| 3 landform / water | 2 | medium | river handover into the window |
| 4 forests | 2 | large | impostor memory, the window freeze |
| G1-G8 composition (cheap) | 2a, 4a | medium | tuning by eye: use the `--map` PNG and Draft renders |
| G9-G15 composition | 2a, 3, 4a | large | peak shapes vs erosion, cirque lakes |
| 2g horizon ring | 2, after the visual fixes | small | the blend band at the macro edge; fog tuning to 60 km |
| 5 atmosphere | 2 | small | |
| 1+ Final preset | 1 | small | GPU texture limit |
| B movable window | 2-4 | large, mechanical | regressions across 25 files |
| 6 path tracer (parked) | 2, 4, a faster PC | medium | buffer limits |

## Open questions

- Should "Random forest" always make a 10 km world, or keep the 150-900 m sizes as options?
- Camera walk and fly speed for 10 km.

## References and textures (read for ideas only; no code copied)

All repos were opened and checked on 2026-12-17. Because MIT credits are being removed, every repo is **reading material only**. GPL and unlicensed repos are read-only anyway. Textures are CC0 (no credit needed).

| Plan part | Repo / source | License | What to learn |
|---|---|---|---|
| 2b chunks | github.com/fstrugar/CDLOD | MIT | quadtree selection by distance range, geomorph |
| 2b chunks | github.com/felixpalmer/lod-terrain | MIT | three.js nested-grid LOD, edge morph |
| 2b, 4c | github.com/simondevyoutube/ProceduralTerrain_Part10 | MIT | quadtree chunks built in workers, streaming |
| 2a erosion | github.com/dandrino/terrain-erosion-3-ways | MIT | the "river network" stream-power approach |
| 2a, G14 | github.com/SebLague/Hydraulic-Erosion | MIT | droplet erosion, brush deposit |
| 2a | github.com/r-barnes/richdem | GPL-3.0 | priority-flood, flow accumulation (algorithm only) |
| 2a | github.com/fastscape-lem/fastscapelib docs | GPL-3.0 | implicit O(n) stream-power solver (Braun-Willett) |
| 2d shadows | rreusser.github.io/notebooks/line-sweep-terrain-lighting | MIT | line-sweep horizon / sun shadow on a height grid |
| 5 fog | github.com/sebh/UnrealEngineSkyAtmosphere | MIT | transmittance and aerial-perspective LUTs |
| 5 fog | github.com/takram-design-engineering/three-geospatial | MIT | aerial perspective in three.js |
| 4b | github.com/agargaro/octahedral-impostor | MIT | impostor atlas bake, frame blend |
| 4b, 4c | github.com/agargaro/instanced-mesh | MIT | per-instance LOD and culling ideas |
| 4a | redblobgames.com/x/1830-jittered-grid | article | jittered grids for region centres |
| G1, 3b | github.com/redblobgames/mapgen4 | Apache-2.0 | elevation, flow-based rivers, fast JS |
| G12 | github.com/weigert/SimpleHydrology | none | lakes and rivers from particle hydrology |
| G15 | github.com/weigert/SoilMachine | none | rock strata, sediment |
| 13 (opt.) | github.com/zsylvester/meanderpy | Apache-2.0 | meander migration |
| 1 | three.js examples webgpu_postprocessing_ssaa / traa | MIT | jittered accumulation in r187 |

CC0 textures to add to `assets/textures/` (Poly Haven `_1k` / `_2k` naming as now, listed in `assets/manifest.json`):

| Asset | Res | Maps | For |
|---|---|---|---|
| polyhaven.com/a/marble_cliff_03 | 2k | diff, nor_gl, arm | G15 rock strata, cliff faces in `macroMat` |
| polyhaven.com/a/rocks_ground_02 | 1k | diff, nor_gl, arm | G15 scree fans |
| polyhaven.com/a/forrest_ground_03 | 1k | diff, nor_gl, arm | conifer forest floor below the snow |
| polyhaven.com/a/grass_ground | 1k | diff, nor_gl, arm | meadows (G3, G4) |
| polyhaven.com/a/snow_04 | 2k | diff, nor_gl, rough | wind-exposed snow (G6) |
| ambientcg.com/view?id=Snow008A | 2K | Color, NormalGL | lee drifts and sastrugi (G6) |
| ambientcg.com/view?id=Ice002 | 1K | Color, NormalGL, Roughness | macro lakes (3c), item 17 |
| polyhaven.com/a/snowy_forest (HDRI) | 1k | .hdr | overcast reference for L2 colour checks |

No CC0 aerial canopy texture exists, so the far canopy is baked (4b).

## Audit log (revisions 2 and 3)

| Finding | Severity | Fix |
|---|---|---|
| M as a slow graph node would come back as the 301² window grid | blocker | main-thread `M` + worker grid cache |
| The fade claim was wrong: `sstep(360,450)` fades only the shape | blocker | final blend `H = M + w(Hdetail − M)`, discard macro inside the window, skirt |
| Absolute water levels | blocker | relative to `L0 = M(lake)`, M flattened under the lake |
| Two height paths | major | M in both, plus a check |
| TRAA overwrites view offsets; histories break | major | `traa: false` variant, warm-up, shutter 0, accumulate linear |
| 64 px tile guard band too small | major | tiles deferred |
| Button in the Render-only bar | major | lens bar + File › Export |
| 40 shapes ≈ 1 GB and 10 min | major | 2-3 per species, reuse, dispose |
| Window-edge density and species seam | major | one Matérn rule; window trees frozen from it |
| Chunk cost misread | major | mesh pool, in-place updates |
| Shadow and colour seams at the edge | major | horizon term on both; macro material from `snowMat` |

Minor findings also folded in: log depth is already on; the top-camera numbers; the root cell size; the `erodeGrid` semantics; `tcW.far` and froxel FAR; the realistic tree counts; compose memory; slider debounce; moiré; the `riverPath` cap.

Revision 3 (second audit):

| Finding | Severity | Fix |
|---|---|---|
| More absolute water thresholds than listed | blocker | datum shift `M' = M − L0`, grep test |
| Window erosion and auto-streams ignore M | blocker | `hv` includes `M'`, cache key, auto-streams off |
| River carved twice, gap at the window edge | major | macro channel not carved under the window, clamp ±450, resample |
| Matérn rule ambiguous, clumps vanish | major | every candidate blocks, noise normalised to mean 1 |
| 15-25k real trees in the window | major | cap 6000, `p.gen`, regenerate only unedited layers |
| Streaming LRU 64 vs 300 chunks; far canopy needs all trees | major | LRU 512, 16 B instances, canopy from analytic density |
| New `windDir` contradicts `S.wind.dir`; formula wrong; no snow mask | major | reuse `S.wind.dir`, upwind-exposure grid, put it in `tCol` |
| Window `tCol` lacks altitude layers | major | shared layer functions |
| Horizon bake doesn't depend on the sun | major | per-sun shadow grid march |
| Window placement regenerates the world | major | sampling offset `wx, wz` from phase 2 |
| No single generation order | major | one fixed 9-step order in 2a |
| Sub-grid features on a 20 m grid | major | vector lists, analytic evaluation |
| Regions look artificial | major | warped lookup, grain field, parity contrast |
| Peaks repetitive, unbounded | major | 25 %, 3 km apart, clamp to `mtnH` |
| Lake test faced downhill | major | upstream line of sight, cirques |
| No snag impostors; veterans hit the k clamp | major | 2 snag shapes, veterans ×1.2-1.35 |
