# Forest Studio

Browser 3D scene editor for photoreal winter/forest stills: three.js WebGPU editor + `three-gpu-pathtracer` final render + OIDN denoise.

- Build: `node node_modules/vite/bin/vite.js build` → one file `build/index.html` (copy `assets/` next to it to test).
- Code: `src/main.js` (app, scenes, terrain, render, UI), `src/gen/` (trees, props, pose, lod), `src/ui/` (Svelte + pose dialog), `tools/people/` (Blender figure pipeline).
- Style: dense — many statements per line. Match it.
- Assets: CC0 / CC-BY / similarly permissive only; credit in `CREDITS.md`.
- Don't push; the user logs in and publishes.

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
