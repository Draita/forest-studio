# Presets refactor: what's left

Goal: move hard-coded tables into JSON presets (like `src/graph/groups/house-*.json`) with **identical output**.
Before = 2050268 (work snapshot); presets base = 491e476. The areas were merged into `main`; this pass verified them.

## Status (2026-12-19, branch `claude/presets-verify-fdf3bf`)

All 12 areas are in `main` (merged before this pass) and verified against 2050268 with throwaway compare scripts (old module from `git show 2050268:` next to the new one, deep-equal with `Object.is`). Golden hashes can't prove it: they were refreshed in 26eb9c7 after the refactor.

| Area | State | Verified |
|---|---|---|
| macro | done | yes: golden compare identical, macro checks pass |
| water | done | yes: world-fine-check fails the same 247 cases on the presets base 491e476 (already there) and passes all 267 on main |
| roads | done | yes: output fingerprint identical, city/town/tiles checks pass |
| scenes | done | yes: SCENES/ART deep-equal |
| tools (inspire, brushes, quality) | done | yes: 2700 cases identical |
| sky (moods, fog, weather, snow) | done | yes: tables deep-equal; the only value changes are fog-minimal's intended ones (2 moods, flake/weather alphaTest + depthWrite) |
| species + mixes | done | yes: 443 forest/speciesMix runs bitwise equal |
| ground + floor + birds | done; `legacy.js` windK now reads `rime.json` | yes: 50768 cases, 0 differences |
| lots + footprints | done | yes: 1256 cases + lots/lotSpecs deep-equal on town-old and town-modern |
| facade (roofs, palettes) | done (e5a5bb5) | yes: facade/roof stages and 584 building meshes bitwise equal |
| streetkit (props, paving, cars) | done; `street-kit-check` now compares 47 stored output hashes | yes: 888 cases bitwise equal |
| treelook (habit, bark, sketch) | ported from the stash onto main (e1636bb) | yes: 84 tables/outputs identical, tree check outputs byte-identical to main |

Final run on the merged branch: every check passes (migrate-roundtrip 14 cases and macro-check now pass too) except three that fail the same on main: golden-scenes "Two Pines: no stored hashes" (scene added after the refresh; needs `--update`), tree-parts-check 3 (Pine cone triangles, dusted cards), tree-spread-check 2 crown radii off by > 15 %.

## Open decisions (kept as-is, each caller keeps its value)

- Road widths: `city/streets.js` main 6 / lane 4 (`roadClasses.json` town) vs roadGrowth + streamlines 8 / 5 (grown).
- Macro world fallbacks: `macro/height.js` mtnH 1500 / erosion 0.5 vs app defaults (`state.js`) 900 / 0.6.
- Lot specs vs house styles (lotSpecs / style file): storey halfTimber 2.9 / 2.7, cottage 2.6 / 2.5, barn 4.6 / 5.2, church 9 / 8.5, concreteBlock 3.3 / 3.4; pitch plasterTown 48 / 36-46; overhang halfTimber 0.45 / 0.5, plasterTown 0.3 / 0.4, cottage 0.5 / 0.35, barn 0.6 / 0.45, church 0.4 / 0.3; jetty halfTimber 0.4 / 0.45; floors cottage 1 / 1-2, concreteBlock 3-6 / 3-7. Only floors, pitch and overhang reach the mesh (specFromLot takes storey heights and jetties from the style).
- Crown ratios: `generate.js` 0.17 / 0.26 vs `stands.js` 0.12 / 0.28 (both in `forestSpecies.json` `crown`).
- Repo-root `scenes/*.json` (export output) no longer match the presets; re-run `export-scenes.mjs` or not.
- Leftover duplicates outside the presets owners' files: `state.js` DEF repeats the sky/sun/fog/snowfall defaults of `WORLD_DEFAULTS` (same values); `macro/forestCore.js:249` still tests `sp === 'spruce'` instead of the conifer flag (same output).

## To do

1. Decide the open decisions above.
2. Golden: `node tools/graph/golden-scenes.mjs --update` for Two Pines once its look is approved.
3. Clean up: the `presets-<area>`, `presets-a-<area>` branches and worktrees, `presets`, `presets-merged`.

## Checks per area

- species: forest-path-check, golden-scenes, groups-check
- sky: atmos-fine-check, wind-check, golden-scenes
- ground: ground-*-check, foliage-*-check, golden-scenes
- lots / facade: city-check, town-buildings-check, house-group-check
- streetkit: city-check, town-buildings-check, tiles-check, street-kit-check
- treelook: tree-*-check, tree-silhouette, golden-scenes
