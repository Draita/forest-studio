# perf-live: Live frame cost

Branch `claude/perf-live-f5b664`, base `main` 6f8aa85. Area: `src/live/` and the LOD functions in `main.js`.

**Result.** Measured by counted work, Live does about 1.2–1.5× less per frame. While the camera moves, it does up to 4× less on the passes that don't depend on resolution. 50× is not reachable without changing the look. The floor is the scene pass's triangle count, and the shadow refreshes on top of it (section 3).

**Timing pending: measured in the merge session.**

How this was measured: everything below is load-independent counts. Most come from hooks on `renderer.backend.beginRender / draw / compute` around `fs.frame()` with the editor loop paused; a few are derived from the code.

The shared laptop lost the WebGPU device again and again, also on unmodified `main`, with `E_OUTOFMEMORY`, `DEVICE_HUNG` and `DRIVER_INTERNAL_ERROR`. One msedge process held ~18.5 GB of shared GPU memory and less than 1 GB of RAM was free. Because of that, **the pixel diffs could not run**: Forest Path and later Lone Walker ran out of memory during capture, on my branch and on main alike. See section 6.

## 1. Commits

| Commit | Change | Measured |
|---|---|---|
| 6333478 | `lodRec`: a level whose instance list, matrices, colours and geometry are unchanged skips `setMatrixAt`, the full instance upload and `computeBoundingSphere`. `applyLOD` redraws the shadow map only when a caster level changed. | Forest Path, Live, scripted orbit, per `applyLOD`: at 2°/step, **setMatrixAt 2688 → 427 (6.3×)** and **upload 0.96 → 0.06 MB (16×)**. At 0.3°/step, 2679 → 51 (53×) and 0.96 → 0.01 MB. Shadow redraws 24/24 → 21/24. |
| 380e4d3 | The GI bake signature, `lqMoving` and `shadowTick` compare numbers in place. | About 50 JS allocations per Live frame → 0 on these paths: 12 arrays, 21 `toPrecision` strings and 7 joins in `gi.update`, a ~300-char key in `lqMoving`, 3 arrays + a join in `shadowTick`. |
| 6386aec | Screen probes pass E: the neighbour's meta and weight are computed once per neighbour, not once per texel. | Loads per probe **1730 → ≤ 596 (≥ 2.9×)**. Same sums in the same order. |
| 18dfb39 | Sharpen and fog blur read TRAA's resolve texture. Without camera effects, the composite is evaluated once for bloom and TRAA. | **−1 full-res pass per Live frame** (the copy of TRAA's output). In non-camera Live panes, the bloom bright pass no longer re-runs the ~60–70-tap composite at 0.25 W×H. That costs one cheap full-res copy instead. |
| 952b62b | Moving pipeline: froxel grid and probe capacity × `LQM.scale`. | Froxel per moving frame: **3,110,400 → 783,360 threads (3.97×)**; pass 2: 32,400 → 8,160. GPU memory of the moving pipeline: **−108 MB** (froxel 74.6 → 18.8 MB, probe textures 70 → 17.5 MB). |

Pixel status:
- Commits 1–4 should give the same pixels by construction: the same data and the same sums. The one exception: a neighbour with weight 0 is skipped instead of adding `0 × radiance`, which can differ only when that radiance is NaN or Inf. This was not pixel-checked (section 6).
- Commit 5 changes only the frames drawn while moving. The image you stop on comes from the unchanged full pipeline.
- The commit 4 and 5 shaders compiled and ran in Live on Lone Walker with no console or shader errors. The counts confirm the moving grid is 783,360 / 8,160 threads.

## 2. What one Live frame costs now (1920×1080, P = 2.07 Mpx, camera pane, Forest Path)

| Pass | When | Work |
|---|---|---|
| Sun shadow map (VSM in Live) | On refresh only: caster-level change on re-bucket (3–5 Hz while orbiting), drag, tween, tool, playback, and at least once a second while drawing | **50.3 Mpx**: depth 4096² plus 2 VSM blurs 4096². All L0/L1 casters, ~35M triangles. One refresh is about 24 P. |
| Scene MRT (4 attachments) | Every frame | 1 P. **~19M triangles** (of 38M visible after the LOD cull: trees L0 = 32M from 2043 instances within 60 m, because `LQLOD.k = 2`), ~212 draws. |
| Screen probes (compute) | Every frame | A: 8,160 threads; C: 522k rays × 16 steps; E: 8,160 × ≤ 596 loads. |
| DDGI cache | Until frozen (480 still frames) | 786k trace + 1.97M blend + 6k threads dispatched. A quarter of the probes are due each frame, so blend is ~63M ray-weight ops. |
| SSGI (AO) | Settled pipeline only | 0.25 P × 72 horizon samples. |
| SSR + blur chain | Every frame | ~0.33 P. |
| Composite (probe gather, froxel, contact, SSR blend) | Every frame | 1 P × ~60–70 taps. |
| Camera fx (motion blur, 12 taps) / bloom (~13 small passes) | Every frame | ~1.6 P in total. |
| TRAA input + resolve | Every frame | 2 P (+2 texture copies). |
| Overlay pass + final output (sharpen, fog blur ~30 taps) | Every frame | 2 P. |
| Froxel fog | Every frame | 3.11M threads (resolution-independent) + 32.4k × 96-slice loop. |
| CPU: `applyLOD` | Re-bucket, at most 5 Hz while moving | Now 427 matrix writes / 0.06 MB per call at 2°. |

Screen passes: about **7.2 P before → 6.2 P now** per settled frame. Moving frames run at 0.25 P per screen pass, and their froxel work is now ÷4. A settled Live view already stops drawing after 3 s and 60 frames (`lqIdle`), so its cost is already 0. Scenes with water, birds or people never settle and pay the full frame forever.

## 3. Proof of the floor (same look)

| Pass | Lowest without a look change | Why it can't go lower |
|---|---|---|
| Scene MRT | 1 P and **~19M triangles** on Forest Path | The triangles are set by `LQLOD.k = 2`, which keeps full trees to 60 m and 30% meshes to 120 m. It was chosen because simplified crowns at 110 m+ read as bare skeletons next to Render. At an optimistic 0.3–0.5 Gtri/s for an Iris Xe with alpha-tested needle cards and 4 MRT targets, that is **40–60 ms** for this pass alone. |
| Shadow refresh | 50 Mpx and 35M casters per refresh | VSM depth + 2 blurs at 4096² over a ±60 m box is the look. Fewer refreshes needs knowing which casters touch the box (section 5). |
| Froxel | 3.11M threads per settled frame | The 240×135×96 grid is the shafts' look. Freezing it when still changes the per-frame jitter that TRAA averages (section 5). |
| TRAA + output | 2 P + 2 P | The minimum for a temporally resolved, tone-mapped image with overlay. |
| GI (probes + DDGI) | As now | Fewer rays or slower rounds makes GI respond slower to edits. |

**Bandwidth view (the laptop: Iris Xe 96 EU, shared LPDDR4x, ~50 GB/s usable of ~68 GB/s peak, 1920×1080).** WebGPU ran on the Iris Xe: the `navigator.gpu` adapter reported vendor `intel`, not the Parsec virtual adapter. These are rough bytes per frame, not measurements:
- One full-screen RGBA16F pass at 1080p writes 16.6 MB and reads about 1–2× that, so ~50 MB.
- Settled frame: about 6.2 P of screen passes (~310 MB), plus the 4-target MRT and depth (~75 MB), plus the froxel grid (~100 MB). That is **~0.5 GB, about 10 ms of bandwidth**.
- One VSM shadow refresh: 4096² depth plus 2 blurs over RG targets is **~0.9 GB, about 18 ms**, before the ~35M caster triangles.

Commits 4–5 remove about 50 MB per settled frame and ~75 MB of froxel traffic per moving frame. Even at zero bandwidth, the ~19M-triangle scene pass stays. On top of that, the shadow refreshes while orbiting cost about 3–5 × 18 ms of bandwidth per second.

So 50× (for example ~300 ms → 6 ms on the toaster) would need the scene pass alone to drop below about 1/7 of its triangle floor. Even with every post pass free, the triangles cap the speed-up at roughly **1.5–2×** on Forest Path. The gap can only be closed by changing LOD or by new systems.

## 4. Rejected ideas

- SSGI at 0.25 scale, froxel Z 96 → 64, sun map 4096 → 2048: visible look changes.
- DDGI `ROUND` 4 → 8 or `RAYS` 128 → 64: the converged picture is the same, but GI reacts to edits twice as slowly ("same response to edits").
- "Stop rendering when nothing changed": `lqIdle` already does this (3 s / 60 frames, GI frozen).
- Skipping motion blur on a still camera: it still blurs moving birds and figures, and it would need another pipeline variant.
- Allocation fixes in `macro/forest.js` and `macro/chunks.js`: another session's area, and they run at most once per frame.

## 5. What would close the gap (each needs the user's call)

| Idea | Est. gain | Cost / risk |
|---|---|---|
| `LQLOD.k` 2 → 1 in Live (the knob exists, perf-lowend can set it) | Roughly 2× fewer scene and shadow triangles on Forest Path (L0 range 60 → 30 m) | Look change: far crowns as in the editor, unlike Render. |
| PCF instead of VSM shadows in Live | −33.6 Mpx per shadow refresh (2/3 of it) | Shadow edge softness changes. |
| Shadow refresh only when a caster *inside the sun box* changed | Most of the 3–5 Hz orbit refreshes (~50 Mpx each) | A sun-frustum test per changed instance: small new code in `lodRec`. |
| Freeze froxel + screen probes after ~60 still frames when the loop stays awake (water, birds) | −3.1M froxel threads and all probe work per frame in never-idle scenes | Per-frame noise stops averaging: needs a pixel diff. |
| Drop the 1 s shadow safety refresh in Live | 50 Mpx per second in never-idle scenes | Stale shadows from any change that skips `dirty()`. |
| Compacted or indirect DDGI dispatch (only due probes) | Most of the 2.75M threads launched per frame during the bake | New dispatch code. |
| Half-res probe gather + depth-aware upsample | ~0.75 P × 24 loads from the composite | New upsampler (not allowed in this task). |
| Live GI off on low-end (`S.render.lq.gi = false`) | Skips the path-tracer BVH, the largest GPU memory user. That memory is what kills the device on a 2–4 GB iGPU. | Look change: the SSGI fallback. That is perf-lowend's switch. |

## 6. Not verified

- **Pixel diff (A vs B) on a forest preset, Mountain Valley and a town: not run.** Every capture hit `E_OUTOFMEMORY` on the shared iGPU, main included. Mountain Valley and the town were never loaded. This must run in the merge session. The A-vs-A noise floor matters there, because Live's per-frame dither and TRAA jitter make two runs of the same build differ slightly.
- The moving-frame look (commit 5) was checked only by its thread counts, not by eye.

## 7. Cross-area edits

- `main.js` `shadowTick` / `shadowDirty` call (shadow, shared with the editor): the change test is in place, and `applyLOD` flags the shadow conditionally.
- `main.js` `lqMoving`, `lqPipeNew` (Live): `fxy: LQM.scale` is added for the moving pipeline. No knob is renamed: `LQLOD`, `LQT`, `LQTA`, `LQM` and `S.render.lq.*` are unchanged. `q.fxy` is a new optional key.

## 8. Unverified for Render

- `lodRec` (LOD shared with the tracer build): the skip runs in render mode too. It skips only identical buckets, but it was not run in Render.
- `shadowTick` / `applyLOD` shadow flag: shadow code shared with the editor.
- Untouched: `vendor/gpt`, `ptScene` / `pt.setScene`, materials, geometry, BVHs, state and the save format.

## 9. Next steps

1. Merge session: time A/B on the toaster or alone on this laptop (`tools/live-audit/perf.js`). Pixel-diff Forest Path, Mountain Valley (world on) and Snowy old town, with an A-vs-A noise floor.
2. The user decides on `LQLOD.k = 1` and on PCF vs VSM for low-end. Both are one-line knob settings for perf-lowend.
3. Shadow refresh gated on casters inside the sun box: the next biggest win while orbiting.
