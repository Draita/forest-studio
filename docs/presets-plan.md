# Presets refactor: what's left

Goal: move hard-coded tables into JSON presets (like `src/graph/groups/house-*.json`) with **identical output**.
Base branch `presets` = your uncommitted work snapshot (2050268) + impostor.js fix (491e476). `main` untouched.
Each area has a branch `presets-<area>` and a worktree in `.claude/worktrees/presets-<area>`.

## Status

| Area | Branch state | Verified? |
|---|---|---|
| macro | done, 5bf05b1 | yes: golden compare identical, macro checks pass |
| water | done, 6bf9cab | partly: build passes; world-fine-check failed 247 cases, not yet confirmed pre-existing |
| roads | done, e1c1f15 | yes: output fingerprint identical, city/town/tiles checks pass |
| scenes | done, 67c1758 | yes: SCENES/ART deep-equal, golden-scenes pass |
| tools (inspire, brushes, quality) | done, 77217d6 | yes: 2700-case identical output, tables deep-equal |
| sky (moods, fog, weather, snow) | committed c34cecf, agent never reported | **no** |
| species + mixes | WIP auto-commit 4e34eb7 (agent died, network error) | **no** |
| ground + floor + birds | WIP auto-commit 080be8f (session ended) | **no** |
| lots + footprints | WIP auto-commit 4abab2f (session ended) | **no** |
| facade (roofs, palettes) | WIP auto-commit e5a5bb5 (agent stopped) | **no** |
| streetkit (props, paving, cars) | WIP auto-commit 4c669d9 (agent stopped) | **no** |
| treelook (habit, bark, sketch) | **work is in a git stash**, branch has no commits | **no** |

## To do

1. **treelook:** `git stash pop` in its worktree, commit.
2. **Finish + verify the 7 unverified branches** (sky, species, ground, lots, facade, streetkit, treelook). For each: read the diff against the original items, finish anything half-done, run its checks (see table below), `npx vite build`, commit with a real message. Resume the original agents where possible (they keep their context).
3. **Confirm world-fine-check:** run `node tools/graph/world-fine-check.mjs` on `presets` base (~19 min). If it fails there too, water is fine.
4. **Merge** all 12 `presets-<area>` into `presets`. Expected conflicts: only `src/gen/impostor.js` (identical in all, take any) and maybe `README.md`.
5. **Check merged result:** golden-scenes, groups-check, city/town/macro/ground/foliage checks, `npx vite build`. Then one look in **Live** (per your slow-PC rule) at Forest Path and Snowy old town.
6. **Decide the disagreements** (kept as-is for now, your call):
   - Road widths: `city/streets.js` main 6 / lane 4 vs roadGrowth + streamlines 8 / 5.
   - Macro world fallbacks: mountain height 1500 / erosion 0.5 vs app defaults 900 / 0.6.
   - Lot specs vs house styles: halfTimber storey 2.9 vs 2.7, church 9 vs 8.5, barn 4.6 vs 5.2 (lots agent's report pending).
   - Crown ratios: generate.js 0.17/0.26 vs stands.js 0.12/0.28 (species agent's report pending).
   - Repo-root `scenes/*.json` (export output) no longer match the presets; re-run `export-scenes.mjs` or not.
7. **Clean up:** remove the 12 worktrees and `presets-<area>` branches once merged. Later: merge `presets` into `main` when you're happy.

## Checks per area

- species: forest-path-check, golden-scenes, groups-check
- sky: atmos-fine-check, wind-check, golden-scenes
- ground: ground-*-check, foliage-*-check, golden-scenes
- lots / facade: city-check, town-buildings-check, house-group-check
- streetkit: city-check, town-buildings-check, tiles-check, street-kit-check (new)
- treelook: tree-*-check, tree-silhouette, golden-scenes
