# perf-memory: RAM and VRAM in Live

Branch `claude/perf-memory-e62bcd`, base `6f8aa85`. 6 files, +45/−13. Everything was measured in Live, in headless Edge (WebGPU, `--enable-precise-memory-info`).
Each measurement is a fresh tab running this scene sequence: Fog Grove → Mountain Valley → Snowy old town → Fog Grove (preset) → Highland → Fog Grove. That is 5 scene switches.
Columns:
- **heap**: tab JS heap plus ArrayBuffer backing stores, after a forced GC
- **tex / attr**: `renderer.info.memory` sizes
- **nRT**: live render targets

## Hardware

The laptop is an i7-1185G7 with Intel Iris Xe integrated graphics.
- WebGPU adapter in the measurement browser: `intel` / `gen-12lp`. That's the Iris Xe, not the Parsec virtual adapter.
- `maxBufferSize` is 2048 MB.
- There is no dedicated VRAM. Every "VRAM" number below comes out of the same 16 GB of system RAM as the JS heap, inside a ~2 GB GPU budget. So the ~1.2 GB texture floor on Fog Grove is about 60 % of that budget, and the tracer's ~1 GB is the main reason a scene switch can push the laptop into paging.
- The headless viewport was 1254×762 at DPR 1. At 1920×1080 the screen-sized targets (froxel fog and probes are partly screen-sized, plus the pipeline targets) grow by up to ~2.2×. The fixed-size owners do not: shadow map, atlas, ground bake, snow.

## Commits and measured wins

| commit | fix (one line) | measured |
|---|---|---|
| 90e8bd9 | Scene replace drops the last scene's grown tree shapes and their cached geometry (`shapesFrom`/`shapesPrune` + `trimCaches`) | GPU attributes 396 → 38 MB after the switch; live geometries 547 → 104; `ready` shape cache 756 → 124–199 MB |
| 2f04669 | Screen-probe storage textures skip the mip chain they never sample | probe texture 39.3 → 29.5 MB each (−25 %), ×2 pipelines |
| 874e771 | Macro forest instance buffers are made on first use, not at boot | home-scene heap 172.9 → 158.7 MB (−14 MB) when the world is off |
| a8ecfc9 | `clear()` sends `dispose` to deleted meshes so three releases their render objects | needed for the next two; render objects outside the scene 4189 → (with 54ab79c and a34109a) 161 |
| 54ab79c | Live pipeline `dispose` also frees its pass nodes' render targets | render targets 293 → 96 after 5 switches; textures 1841 → 1561 MB |
| a34109a | Impostor bake meshes are released on scene replace | bake render objects 3904 → 0 (~116 MB of pinned geometry) |

### Whole run, base vs branch (5 switches)

| row | heap base → branch (MB) | tex branch (MB) | attr branch (MB) | nRT base → branch |
|---|---|---|---|---|
| Fog Grove | 878 → 817 | 1219 | 363 | 60 → 60 |
| Mountain Valley | 1675 → 815 | 1244 | 236 | – → 58 |
| Snowy old town | 2957 → 1414 | 1447 | 515 | – → 129 |
| Fog Grove (preset) | 4732 → 2349 | 1610 | 682 | – → 70 |
| Highland | 4114 → 1942 | 1640 | 367 | – → 98 |
| Fog Grove again | 3545 → 1889 | 1561 | 332 | 193 → 96 |

Base rows after the town are unreliable. The base tab was paging hard: the laptop was at 97 % RAM, and three rows came back with identical counts. Even so:
- peak heap is about halved (4732 → 2349 MB)
- heap growth from the first Fog Grove to the last falls from +2667 MB to +1072 MB
- render objects outside the scene fall from 4189 to 161
- history stays at 2 entries, 0.008 MB, so it was never the problem

## Target vs reached

The target was 20× less RAM and VRAM, with zero growth after 5 switches. **It was not reached.**
- Reached: about 2× on peak JS/ArrayBuffer memory, ~1.2× on textures, ~3× fewer render targets.
- Remaining growth after 5 switches: +1072 MB heap and +342 MB textures, explained below.

### Floor proof: what is left, by owner (Fog Grove, Live)

**VRAM, textures (~1220 MB on first load):**

| owner | MB | lowest without a visible change | why |
|---|---|---|---|
| tracer atlas (gpt) | 268 (4 pages × 4096²) | 268 | Page size is set by the biggest scene texture. It is vendor code, and Render is out of scope. |
| VSM shadow map 4096 ×4 | 268 | 268 | A smaller map shows on shadows. |
| froxel fog 25 MB × 3 × 2 pipelines | 150 | ~75 | The still and moving pipelines each own a set. Sharing one set risks temporal-history artifacts; not done. |
| screen probes, 2 pipelines | ~118 | ~59 | Same shared-pipeline story as froxel fog. |
| ground normal bake | 89 | 89 | Halving it is visible on the ground. |
| snow 3 × 22, frost 39 + 22 | 128 | 128 | Used every frame in snow scenes. |
| twig canvases 2048² | 22 each | – | Texture size belongs to perf-network. See the VRAM list in the shared notes `perf-memory-vram-textures.md`. |
| 1k jpgs | 5.6 each | – | Same as twig canvases. |

**VRAM, buffers:**
- tracer storage buffers: 100 + 72 MB. These are vendor code, and Render is out of scope.

**JS heap / ArrayBuffers:**
- tracer CPU BVH: geometryBuffer ~169 MB, BVH nodes ~111 MB, plus tangent attributes added by gpt. This is vendor code.
- `ready` tree shapes for the current scene: 124–199 MB. The scene needs them.
- SNL: 33.6 MB
- coverTex CPU mips and canvas copies: tens of MB

**Remaining growth after switches:**
- (a) **Stale tracer bvhData**, up to ~700 MB, at most one scene's worth. The previous scene's BVH stays pinned by the module-level `contextProxy` in `vendor/gpt` (materialGraph / MaterialGraphBuilder `attributesStruct`).
  - It is bounded: it never holds more than one old scene.
  - The fix is one line in vendor/gpt (drop the proxy's context after a build). That is off-limits here.
- (b) **three render objects for dead render contexts** keep their last geometry: about 9 MB per old terrain, ~45 MB after 5 switches.
  - The fix is in three's RenderObjects (key by context and drop contexts on pipeline dispose), or a per-switch `renderer.dispose`-style sweep.
  - I didn't take either: both change behaviour that Render shares.
- (c) **Tracer atlas pages** grow with the biggest scene seen (4 → 6 pages, 268 → 403 MB) and don't shrink. This is vendor code.

**Closing the gap to 20×** would mean bringing the Fog Grove total (~1.2 GB VRAM, ~0.8 GB heap) under ~60 MB VRAM and ~40 MB heap. That is below the cost of the shadow map alone. It would take all of the following, each visible or out of scope:
- dropping the path tracer's resident data in Live (atlas, BVH, storage buffers): ~1 GB of the total, vendor/gpt
- a single shared Live pipeline: ~135 MB, risky
- smaller shadow, snow and ground maps: visible
- compressed textures: KTX2 is excluded

Realistic next win with the user's OK: the vendor/gpt contextProxy release (a) plus atlas shrink (c). Together they would remove most of the remaining switch growth.

## Pixel diff (A = main 6f8aa85 on :8874, B = this branch on :8774)

Each image is a fresh tab and a fresh scene load, Live, `fs.quick({preset:'draft', w:800})`, 800×533.

| scene | max | mean |
|---|---|---|
| Fog Grove | 12 | 0.22 |
| Mountain Valley | 92 | 0.28 |
| Snowy old town | 6 | 0.99 |
| noise: A vs A, Mountain Valley | 116 | 0.41 |

B vs A is within A-vs-A noise (wind and temporal accumulation), so there is no visible change.

Earlier B shots taken in a tab that had been thrashing came out blank white. A fresh tab renders correctly, so that was the paging tab, not the code.

Repo check: `tools/graph/world-fine-check.mjs` passes alone (247 cases, ok, 328 s). In `claude_pipeline.py local` it showed FAIL only because my 280 s timeout cut it off. None of the files it imports were changed.

## Rejected ideas

- **History string pooling.** A sculpt snapshot is 235 KB, ≤24 MB worst case. Not worth the code.
- **Nulling `texture.image` after upload.** The gpt atlas reads `image`.
- **Sharing froxel/probe targets between the still and moving pipelines.** Saves ~135 MB, but risks temporal-history artifacts.
- **Sizing probe capacity to the canvas.** Small win, more code.
- **Releasing bake render objects after every bake.** Forces pipeline recompiles. It's done once per scene replace instead.
- **Poking pt internals to drop the stale bvhData.** It's the tracer's state, and out of scope.
- **Smaller shadow map or ground bake.** Visible.
- **Worker grid copies** (macro worker 6 MB, forest workers ~18 MB). They only exist while the world is on.
- **Base64 `.txt` GLB strings.** Checked: `loadGLB` doesn't retain them, so there was nothing to fix.

## Cross-area edits

- `src/live/pipe.js`: dispose walks the node graph and frees render targets. This is perf-live's area.
- `src/live/screenprobes.js`: `generateMipmaps = false`. This is perf-live's area.
- `src/macro/forest.js`: lazy instance buffers. This is the macro/world area.
- `src/gen/impostor.js`: `impRelease()`.
- `src/graph/sinks/groupGeo.js`: shape generations and prune.
- `src/main.js`: applyState (prune and release after `treesDone`), `clear()` dispatches `dispose`, `trimCaches(shapes)`.

## Unverified for Render

- Geometry disposal through `trimCaches(shapesPrune(...))`, with caps set to 0 on a scene replace. Render's ptScene may still reference a disposed geometry until its next `setScene`.
- The `dispose` events sent by `clear()` to deleted meshes.
- `impRelease()` after `treesDone`.
- The interplay of tracer BVH and tangent attributes with pruned geometries.

## Next steps

1. vendor/gpt: release `contextProxy`'s context after a build (fixes growth a). Needs a tracer-owner OK.
2. Atlas pages shrink on scene replace (fixes growth c). This is vendor code.
3. three RenderObjects: drop entries for disposed render contexts (fixes growth b).
4. Optionally share froxel fog and probes between the still and moving pipelines (−135 MB). Needs a visual check of temporal history.

timing pending: measured in the merge session
