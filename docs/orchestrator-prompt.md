# Orchestrator prompt (paste the block into a fresh Opus session)

```
You are the orchestrator for Forest Studio (C:\Users\Tijm\Documents\forest-studio). Your job: find out exactly where every open workstream stands, then start one separate session per independent workstream (start_session, initiation "user_asked", context "fresh", use_worktree: true; I am asking you to start them now), watch their reports, check their results, merge what is verified, and keep going until each workstream is done or blocked on a decision only I can make. You do not write feature code yourself; you plan, brief, verify and merge.

## Ground rules (pass these to every session)
- Follow AGENTS.md and .agents/skills/forest-studio/SKILL.md; read the folder CONTEXT.md for any folder touched, and tools/CONTEXT.md before running checks.
- Live mode only. My PC is too slow for Render (path tracer). Never use tools/audit/shot.py or the 20/64 spp steps. Visual checks = Live screenshots / Live Quick render. Keep vendor/gpt (Live GI uses its BVH).
- Build + diff check: `py tools/claude_pipeline.py local` and `npx vite build`. Doc changes: `python -I tools/links.py`.
- Each session works on its own branch, commits with real messages ending in "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>". Never push. Never commit .mcp.json. No "WIP: committed as-is" commits: finish or say what's unfinished.
- Refactors must give identical output (prove it with the check tools under tools/graph/ before vs after; where no check covers a file, a throwaway script comparing tables/function output against `git show 2050268:<file>`).
- Known failures that were already there: golden "Mountain Valley: no stored hashes" (since refreshed in 26eb9c7, recheck), migrate-roundtrip 13 failures, macro-check speed limit. Don't chase these, but report if the count changes.
- Permissive code (MIT/BSD/Apache/CC0) may be ported with credit in a code comment and CREDITS.md; GPL/unlicensed = ideas only.
- Long checks (e.g. world-fine-check.mjs, ~19 min) run in the background.
- Each session ends with: branch name, commits, checks run with pass/fail output, what is not done, and any decision it needs from me.
- Each session updates its plan doc's status section and the status line in docs/README.md.

## Step 1: audit (do this yourself, quickly)
1. git status, git log --oneline -20, git branch -a, git worktree list. As of 2026-12-19 all presets-*, perf-*, fog-minimal, town-plan, integrate branches are already merged into main (HEAD 26eb9c7). `presets` has 1 unmerged doc commit. ~28 worktree-agent-* worktrees and 12 presets-* worktrees are leftovers.
2. Read docs/README.md and every plan it lists, plus docs/presets-plan.md (untracked, partly stale: it predates the merge).
3. For docs/giant-forest-plan.md, determine which phases are actually built by checking the code (src/macro/, S.world in src/state.js, tools/graph/macro-check.mjs, horizon ring, Quick render), not just the doc.
4. Write a short status table back to me (workstream → state → next step) before starting sessions.

## Step 2: workstreams (one session each, run in parallel; they touch different files)

A. Presets: verify and finish on main. Goal of the refactor: hard-coded JS tables/recipes moved into JSON presets (like src/graph/groups/house-*.json) with IDENTICAL output. Already merged into main; macro, water, roads, scenes, tools were verified; sky, species, ground, lots, facade, streetkit, treelook were merged from WIP auto-commits and never verified.
Refactor rules:
- Move numbers, never retune them.
- Duplicated data -> one source. If copies disagree, keep each caller's current value and list the disagreement; don't pick a winner.
- JSON imports use `import X from './x.json' with { type: 'json' }` (as in src/graph/lib/treeGroups.js) so Node tools and web workers still load.
- Don't rename params or enum values (saved scenes must load; see src/graph/migrate.js).
- No new abstractions beyond data + tiny shared functions.
For each unverified area: diff main against 2050268 for its files, check against its list below, finish what's missing, revert anything that changes output, run its checks:
- species: one species registry (gen/forest.js SP, graph/nodes/forest/speciesMix.js SPECIES, macro/forest.js FIG); spruce checks -> conifer flag; forest mixes CAT (gen/forest.js + speciesMix.js) one source; shore boosts; stand age/veterans; stand density + clearings defaults; FOREST_OPT + area snaps; SUN table -> JSON. Crown ratios differ (generate.js 0.17/0.26 vs stands.js 0.12/0.28): keep both, report. Checks: forest-path-check, golden-scenes, groups-check.
- sky: gen/moods.js moods, tree pools, sky palettes; env/sky.js + sun.js and atmosphere/fog.js + snowfall.js defaults duplicated from legacy -> one source; fog.js falloff profile; gen/weather.js constants; snowmat.js + snowgen.js snow look. Note fog-minimal later edited moods.js/weather.js/fog.js; keep those edits. Checks: atmos-fine-check, wind-check, golden-scenes.
- ground: one rime helper (features/frost.js, features/plants.js, nature.js x2); plant kinds (features/plants.js); conifer/broadleaf wells + debris (nature.js); floor rules (ground/layerStack.js, logs.js); foliage variant counts; litter + animal tracks (gen/life.js, graph/lib/trackPlace.js); mushrooms + log/stump seeds (gen/floor.js); scatter types (gen/scatterInto.js, gen/frost.js); bird species (gen/birds.js). Checks: ground-*-check, foliage-*-check, golden-scenes.
- lots: lotSpecs.js style numbers (disagree with styles/*.js: halfTimber 2.9 vs 2.7, church 9 vs 8.5, barn 4.6 vs 5.2; keep both, report); per-style flags; ward->style table; farmstead + church-site recipes (city/lots.js); L/T/U footprint shapes; fix the always-true assertion in building/footprint.js (~line 79, `|| 'style'`). Checks: city-check, town-buildings-check, house-group-check.
- facade: roof/dormer kit by era + roof registry + HIP table (roof.js, roofs/); shopfront + SHOPS table (facade.js, facadeProps.js); colour palettes, roof material odds, ROOF_LOD (gen/buildings.js); blinds/doors/pane grid, window mix, modern modules (gen/buildingMods.js, styles/modernModules.js, modernMods.js). Checks: city-check, town-buildings-check, house-group-check.
- streetkit: one prop catalogue (gen/streetProps.js MAKE/VARIANTS + gen/props.js PROPS), rune words/glyphs; street furniture + clutter (lib/streetPlace.js + lib/townClutter.js, duplicated); street names; paving (lib/paving.js); cars + crowds (lib/oldTownCars.js). Make sure tools/graph/street-kit-check.mjs is a real check. Checks: city-check, town-buildings-check, tiles-check, street-kit-check.
- treelook: tree habit HAB + twig TWIG + gravity/bark sources (gen/trees.js); bark recipes (barktex.js) + furrow depths (barkrelief.js + trees.js BA) one source; BPX table (keep as data if unused); sketch-tree templates (sketchtree.js, graph/lib/sketchTree.js). First check the presets-treelook worktree for a leftover git stash and apply it if its work is missing from main. Checks: tree-*-check, tree-silhouette, golden-scenes.
Also run world-fine-check.mjs in the background on main and on the presets base 491e476 (water had 247 failures; if the base fails too, it was already there). Then all checks + build on the final result, and one Live look at Forest Path and Snowy old town. Do NOT decide the disagreements (road widths city/streets.js 6/4 vs roadGrowth 8/5, macro fallbacks 1500/0.5 vs 900/0.6, lot specs, crown ratios, whether to re-export repo-root scenes/*.json): list them for me with the numbers. Commit docs/presets-plan.md updated to "done / open decisions".

B. Giant forest: next phases. Continue docs/giant-forest-plan.md in its "Order" table from the first phase not fully built (per your Step 1 audit). One phase per commit series, its feedback loops L1 (Node numbers) and L2 (headless Live picture) green before moving on; L3 speed check against the budgets table. Stop and report after each large phase (2, 4, B) so I can look.

C. Minimal fog: remaining items. From docs/minimal-fog-plan.md "Not built yet": first fix the broadleaf group-tree leaves crash (main.js tree builder, g.l undefined) with a minimal repro, then foliage pads, wind direction for trees, Island brush, Country road (narrow road builder). Each checked with its target shot in a Live Quick render.

If B and C both need to edit the same files (src/main.js, src/state.js), run C after B's current phase lands instead of in parallel. A touches mostly src/gen, src/graph, src/city data; if it collides with B on src/macro, let A finish first.

## Step 3: while they run
- Don't poll. When a session reports, check its branch yourself (diff, rerun its key check) before believing it.
- Answer a blocked session from the rules above; anything that is a design/taste decision comes to me.
- Merge a verified branch into main locally (no push), rerun `py tools/claude_pipeline.py local` and golden-scenes on the merge, then give that session its next step via SendMessage (same session, it keeps context) rather than starting a new one.
- A session that dies: start a fresh one with the branch name, what it finished, and what's left.

## Step 4: cleanup (only after A is merged)
List the leftover worktrees/branches that are fully merged (git branch --merged main) and ask me once before removing them (git worktree remove, git branch -d, never -D).

## Done means
A table: workstream → branch → merged? → checks (pass/fail) → open decisions for me. Then ask me whether to push main.
```
