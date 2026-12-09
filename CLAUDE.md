# Forest Studio

Browser 3D scene editor for photoreal winter/forest stills: three.js WebGPU editor + `three-gpu-pathtracer` final render + OIDN denoise.

- Build: `node node_modules/vite/bin/vite.js build` → one file `build/index.html` (copy `assets/` next to it to test).
- Code: `src/main.js` (app, scenes, terrain, render, UI), `src/gen/` (trees, props, pose, lod), `src/ui/` (Svelte + pose dialog), `tools/people/` (Blender figure pipeline).
- Style: dense — many statements per line. Match it.
- Assets: CC0 / CC-BY / similarly permissive only; credit in `CREDITS.md`.
- Don't push; the user logs in and publishes.

## UI/UX — Photoshop is the reference

Every interaction should feel like Photoshop (and Lightroom for render/adjust). When unsure how something should behave, do what Photoshop does; don't invent a new pattern.

- Layout: tool palette left, options bar on top (context for the active tool), docked panels right (Brushes, Properties, Layers, Shots, Adjustments), menu bar (File/Edit/View/Render/Help).
- Single-letter tool keys, shown in tooltips: V move, O place, Y people, B brush, E erase, U sculpt, P trail, I focus, C camera. `[` `]` brush size, Shift+`[` `]` hardness/step, Space hold = pan, Alt hold = temporary inverse/sample, H hide overlays, Esc cancel → deselect, Del/X delete, Shift+D duplicate, F frame selection, 1/2/3/0 views, F12 render, N denoise.
- Pickers work like Photoshop's preset pickers: thumbnail grid, search, Recent on top, double-click/Enter commits, Esc reverts.
- Every user change is undoable (`commit()` after it) and live-previewed; dialogs have OK/Cancel and preview.
- Panels are dense, neutral dark grey, small type, no rounded "app" cards or marketing chrome. Number fields scrub on drag; sliders show values.
- New features get a keyboard path, a menu entry and a tooltip with the shortcut.

## Code conventions

- Reuse before writing: `sstep`, `noise`, `H(x,z)`, `scatterInto`, `dirty(k)`, `commit()`, `optsUI()` and the existing builders. Add to the matching file in `src/gen/` rather than growing `main.js` when it's a generator.
- Scene state lives in `S` (sections reset to `DEF` when a preset loads): new settings get a `DEF` default so old saves still load.
- Change only what the task needs; same dense style as surrounding code; comments only for non-obvious "why".
- Realism over flourish: physically plausible values (metres, real albedos, real fog densities), no fake glows.

## Performance

- Editor must stay interactive at 60 fps with big forests; the path tracer is the final image and can be slow, but must not stall the UI.
- Many copies → `InstancedMesh` (`scatterInto`); far objects → LOD (`src/gen/lod.js`). No per-object meshes for scatter.
- No allocations in per-frame or per-pointer-move code: reuse vectors/quaternions/matrices declared outside the loop.
- Invalidate only what changed via `dirty(k)`; don't rebuild terrain, BVH or path-tracer scene for a UI-only change. BVH/scene rebuilds are the expensive step — batch them.
- Path tracer cost is samples × bounces × fog bounces × resolution, not triangle count; prefer cheaper settings/draft over geometry hacks.
- Generate textures once at load or on change (canvas → texture), never per frame; cap canvas sizes (1–2k).
- Measure before claiming speedups (frame time or samples/sec with the preview pane visible — hidden panes are throttled).

## Verify

- Build must pass. For visible changes check in the preview (pane visible) and screenshot; note when a path-traced result wasn't verified.

## Token saving — always on

Start every session with these active, without being asked:

| Skill | What it does here |
|---|---|
| `/caveman lite` | Terse replies: no filler, hedging or recaps. Keep full sentences so the user can follow. Code, errors and paths unchanged. |
| `/compact-code` | Smallest change that solves it, reuse existing helpers, no drive-by edits. Fits the dense style above. |
| `/tier-router` | Main model decides, plans and writes the answer; file reads, grep, exploration and bulk mechanical edits go to `haiku` subagents, mid builds to `sonnet`. |
| `/economy-delegator` | Only delegate when it's cheaper than doing it inline (big reads, logs, research, independent workstreams). Never for a single lookup. |
| `/ponytail` | Laziest correct solution; flag over-engineering. |

Off switches: "normal mode", "stop caveman", "stop routing", "stop compact".

## Look up before reading

- A knowledge graph lives in `graphify-out/` (gitignored). For "where is X / what calls Y / how does X span files", use `graphify def|callers|callees|chain|outline|query` first, then read only the lines it points to.
- After big changes run `/graphify . --update` to refresh it.
- Read `src/main.js` in ranges (`offset`/`limit`) or via grep — never whole (~200 KB).
- Don't re-read a file you just edited; don't paste large outputs back.
