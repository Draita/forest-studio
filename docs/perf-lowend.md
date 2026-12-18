# perf-lowend: the slow-device switch

Task: with a "slow device" switch on, Live should get 20x the fps it gets now on the user's laptop (Intel Iris Xe, i7-1185G7, WebGPU adapter `intel / gen-12lp`, DPR 1.25).

**Result: 18.3x fewer pixels shaded per frame and no GI compute. Draw calls and triangles drop only 6% and 19%, and they are now the floor.**
Timing pending: measured in the merge session.

## The switch

- UI: Adjustments → Live quality → **Slow device (this computer only)**. It is a single checkbox.
- It is stored in `localStorage['fs.low']`. It is not in `S`, the saved scene, history or Render settings.
- Code: the `LOW` object, plus `lqQ()` and `dprC()`, next to `LQLOD` in `src/main.js`. `lowApply()` sits next to `lqReset()`.
- Console: `fs.LOW`, `fs.lowApply()`.
- It sets only knobs that already exist:

| knob (existing) | off (unchanged) | on |
|---|---|---|
| Live pass toggles (`S.render.lq` keys, read through `lqQ()`) | the scene's own | gi, ssgi, ssr, planar, froxel, contact, fogblur, dof, bloom, sharpen and sparkle off. **vol stays on**: the volFog fallback with Live's own haze law, as quick.js `SLOW` does (the user approved "Yes, keep the fog"). TRAA stays on: it resolves the alpha-dithered needles. |
| Live internal resolution (pixel ratio in `pass()`) | ×1 | ×0.5 (×0.25 while moving, through the existing `LQM.scale`) |
| devicePixelRatio | `devicePixelRatio` | `min(devicePixelRatio, 1)` (in `layout()` and `pass()`) |
| `LQLOD.k` | 2 | 1 (the editor's LOD distances) |
| `sun.shadow.mapSize` (view.js sets 4096) | 4096 | 1024 |
| hidden tab | a Worker ticks the loop at 60 Hz | no ticks, except in Render mode |
| idle | stops only once GI is frozen and nothing moves (birds, people, water, wind) | stops after 3 s without input; wind sway no longer keeps the loop awake |
| frame cap | none (rAF) | 30 fps |

Because GI is off, Live never builds the path tracer's scene/BVH for the DDGI cache (`lqScene` → `pt.setScene`). On a 4 GB machine this saves both memory and boot time.

One new knob, measured as a big win: `sun.shadow.mapSize`. In Live the VSM shadow map (4096² depth plus 2 blur passes at 4096²) was **55 of the 60 Mpx shaded per frame**. It redraws every frame while you drag or move, and at least once a second otherwise.

## Commit

- `b7fbfa4` Slow-device switch. Fog Grove Live, 1280×800 window at DPR 1.25, per frame, off → on:

| measure (exact counts) | off | on | ratio |
|---|---|---|---|
| canvas | 558×697 | 223×279 (111×139 while moving) | 6.25x fewer px |
| pixels shaded (Σ render-target px over all render calls) | 59.97 Mpx | 3.27 Mpx | **18.3x** |
| render calls (scene + post passes) | 59.3 | 8 | 7.4x |
| compute dispatches (GI, screen probes, froxel) | 12 (64.7k workgroups) | 0 | ∞ |
| draw calls | 767 | 724 | 1.06x |
| triangles | 4.47 M | 3.62 M | 1.24x |

Wall clock during these counts was 461 ms per frame with the switch off and 85 ms with it on (5.4x). Seven sessions were loading the laptop at the time, and the same 'on' frame later read 1320 ms, so these timings are not evidence.

- `vol` on in the switch (commit after `396234e`). Its cost, counted with the switch on, per frame, vol off → on:

| scene | render calls | pixels shaded | compute | draws | tris |
|---|---|---|---|---|---|
| Fog Grove | 9 → 12 | 3.246 → 3.289 Mpx (+1.3%) | 0 → 0 | 659 → 732 | 3.29 → 3.62 M |
| Mountain Valley | 9.7 → 14 | 3.339 → 3.460 Mpx (+3.6%) | 0 → 0 | 171 → 155 | 1.81 → 1.53 M |

The fog pass itself is 3-4 render calls at quarter resolution plus a blur. The draw and triangle differences are LOD/streaming noise between the two counts, not the fog: vol draws one box. Against the switch off, Fog Grove still sheds 18.2x of its pixels (59.97 → 3.29 Mpx).

## Target vs reached, and the floor

20x fps is not proven. The pixel work fell 18x, but the frame is now bound by geometry and draw calls.

What is left with the switch on (Fog Grove, per frame):

| pass | draws | tris | px shaded | lowest it can go | why not lower here |
|---|---|---|---|---|---|
| sun shadow map 1024² + 2 VSM blurs | 409 | 1.95 M | 3.15 M | 0 (shadows off) | Turning shadows off is a different look (no sun shadows at all). The knob exists (`renderer.shadowMap.enabled` / `sun.castShadow`), but it was left for the user to decide. It only redraws while moving, or once a second. |
| scene MRT pass (4 targets) | 315 | 1.67 M | 0.06 M ×4 | ~same | Every visible instanced mesh is one draw. Fewer draws needs merging tree layers and InstancedMeshes, which is a new subsystem. |
| TRAA + output + overlay | 3 quads | – | 0.19 M | 0.06 M (drop TRAA) | Without TRAA the needle alpha dither shows as raw noise. |
| GI / probes / froxel / SSGI / SSR / bloom / DOF | 0 | 0 | 0 | 0 | already off |

Pixels shaded are now 3.27 M per frame, and 96% of that is the shadow map, so fill rate is no longer the limit. The floor is about 724 draws and 3.6 M triangles. The CPU encodes every draw in three's WebGPU backend, and on a 4-core laptop CPU that is shared with the browser, that work alone is likely the frame budget. The merge session should time it.

Measured levers beyond the switch (counts, same frame):

| option | draws | tris | px | cost |
|---|---|---|---|---|
| switch as committed | 724 | 3.62 M | 3.26 M | – |
| + shadows off | 315 (-56%) | 1.67 M (-54%) | 0.12 M (-96%) | one line; no sun shadows in Live (look change, needs the user's OK) |
| + `LQLOD.k` 0.5 | 650 (-10%) | 2.18 M (-40%) | 3.26 M | one value; trees go coarse from 15 m (the editor uses 30 m) |

Closing the gap to 20x would take one of these:
1. Shadows off on the switch: about a 2x cut in geometry work. One line, but a visible change.
2. Merge per-layer InstancedMeshes into fewer draws, or move impostors closer (`fs.impD`, currently 60 m × k). A real gain, but it is a new LOD/merge subsystem or a look change; estimated 2-3x fewer draws.
3. A static-frame cache (Live already stops when idle). This doesn't raise fps while moving.

## Ideas rejected

- **Fewer DDGI / screen probes**: the grid sizes are module constants in `gi.js` / `screenprobes.js`, so changing them would add knobs inside perf-live's area. Turning GI off is cheaper still (0 dispatches, no BVH build), so the switch does that.
- **`LQT` / `LQTA`**: I read them all. They are strengths and thresholds (bloom, glare, sharpen, fog blur radius, TRAA subpixel/velocity), and none of them changes the work done. The passes they tune are off when the switch is on, so the switch leaves them alone.
- **`S.render.lq.scale` / `S.render.res`**: these are scene settings that get saved. The switch scales the pixel ratio instead.
- **Auto-detection or a quality ladder**: out of scope per the task.
- **The frame cap as an fps win**: it isn't one. It is there for heat and battery, and it caps at 30.

## Cross-area edits (all in `src/main.js`, surgical)

- `S.render.lq` reads in `lqMats`, `lqOn`, `lqFog`, `lqSync`, `lqPipeNew`, `lqReset`, `pass()` (gOn) and `lqIdle` now go through `lqQ()`, which returns `S.render.lq` itself when the switch is off.
- The `layout()` and `pass()` pixel ratio use `dprC()`. `pass()` also multiplies by `LOW.res` when the switch is on.
- `loopFn`: one frame-cap line, and the wind wake is skipped when the switch is on.
- The hidden-tab Worker does not start when the switch is on, except in Render mode.
- GUI: one checkbox in "Live quality". `fs` gets `LOW` and `lowApply`.

## Unverified for Render

- None of the tracer's code is touched. `sun.shadow.mapSize` only changes when the switch is on, and the tracer does not use the raster shadow map.
- Quick render (a Live still) uses the switch's Live values when it is on.
- The save format is unchanged.

## Switch off = identical: pixel diff

**Not proven by an A/B pixel diff.** On this shared laptop the quick-render drafts kept coming out blank. That happened for main (served from a scratch worktree on 8877) every time, and for heavier scenes on both builds. Main and this branch never produced a pair of valid shots of the same view. The merge session must run this diff.

- Noise floor (this branch, switch off, Fog Grove, two separate runs): max 5, mean 0.136, 0.00% of pixels > 8. Live drafts are close to deterministic, so a real A/B diff will be meaningful.
- Proof from the code: with `LOW.on` false, each edited expression reduces to the original one. `lqQ()` returns the same `S.render.lq` object. `dprC()` returns `devicePixelRatio`. The pass pixel ratio gets a `× 1`. `LQLOD.k` is 2. `sun.shadow.mapSize` is set to 4096, the same as view.js. `lqIdle` uses `(false || X)` = X. The frame cap, hidden-tab and wind guards are all `LOW.on && …` / `!LOW.on && …`.

## Screenshots (switch off vs on)

Fog Grove and Mountain Valley, Live draft, the scene's preset camera (the same view as `fog_B_off2` / `mv_B_off2`). The files are in the session scratchpad under `shots/`:
- `*_B_off2.png`: switch off
- `*_B_on.png`: switch on, editor haze only
- `*_B_onvol.png`: switch on with vol, as committed

The switch-on shots are 256 px wide because the draft is 0.5 × the now-smaller canvas.

Difference from switch off. The off shot is downscaled to the on shot's size, and luma is the 0-255 mean:

| scene | on, haze only: mean diff / mean luma | on with vol: mean diff / mean luma | off: mean luma |
|---|---|---|---|
| Fog Grove | 15.4 / 194.8 | 14.8 / 194.2 | 179.4 |
| Mountain Valley | 26.2 / 182.3 | 24.5 / 180.5 | 156.5 |

Look notes:
- **Fog Grove:** with vol, the near spruces read darker and clearer than with haze only. Close to the off shot in layout; overall still about 15 luma brighter.
- **Mountain Valley:** vol helps only a little. The ridges are still washed out and about 24 luma brighter than the off shot. What's left is the fallback's fog law (`mix(FC, c, T)` plus shafts): unlike the froxel fog, it doesn't dim the fog light below the layer. Matching it needs the froxel fog back (a 240×135×96 compute grid per frame; its cost was not counted separately), or a new knob. Neither was done; it needs the user's call.
- Also with the switch on: no bounce light (GI), and the image is soft from the 0.5 internal resolution.
- The town (Snowy old town) loaded blank in headless Edge with both builds, so it has no shots.

## Checks

- `node --check` passes.
- `py tools/claude_pipeline.py local`: the diff checks and the build ran. Edit-perf (L10) and the graph-check timing gates failed at "x1.87 machine", because the laptop CPU was at 100% with seven sessions running. The switch does not touch graph code.

## Next steps

1. The user judges the switch-on look in the screenshots, and decides on shadows off and `LQLOD.k` 0.5 for the switch.
2. The merge session times off vs on alone on the laptop (fps, longtasks).
3. If 20x is still wanted after that: draw-call merging, as a separate task.
