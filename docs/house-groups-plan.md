# House groups plan: buildings as node groups, like trees

Status: phases 1-2 done (`node tools/graph/house-group-check.mjs`), checked in Live (Hill Line: a plain cottage and one with church walls + roof, no console warnings). Phase 2: a swap sets the `style` param of the part's stage nodes; the mesh reads `spec.looks` for swapped walls and roof materials. Deviation: no `building.output` node; `building.assemble` is the group's `out` and main.js still meshes the spec. A `building.ground` node hands the terrain to `mass`. Phase 3: a building's "Draw outline" button uses the path pen (house corners, straight closed preview); p.fp feeds `building.drawnFootprint`. Node checks pass; drawn, saved and stamped in Live (world.js now replaces an owned node whose type changed, so the canvas shows the drawn footprint). Phase 4: "Save as brush" on a building stores the whole design (outline, parts, node edits) as a custom place brush (localStorage, under "Yours"); no file export or style-picker entry yet. Corner snap: drawnFootprint squares walls within 12 deg of the main axis (snapRing), and Draw outline turns the house to its longest wall; the thin bare tile along hips that remains is the existing hipped-roof snow mesh (the style L cottage shows it too).

## Where it stands

- The building node chain already exists: `building.footprint -> mass -> facade -> roof -> assemble` (`src/graph/nodes/building/`), plus `setbacks` and `modernMods`. Towns use it through `specFromLot`.
- The scene's `building` layer (`KIND.building` in `main.js`, brushes "Old house", "Half-timber", "Church") does not use the graph. It calls `makeBuildingSpec` (`lib/buildingPipeline.js`), which runs the same stage functions as plain calls. Its panel has 7 flat sliders.
- A style is a data file (`nodes/building/styles/*.js`). It is not a group, so nothing can be opened, edited per node or swapped.
- Trees already have what houses lack. Each layer is one `tree.layer` node wired to a species group JSON. The group has nested part groups (crown, foliage, bark), edits are stored in `p.gp`, parts are swapped with `p.parts` and `swapPart`, and a drawn variant (`tree.sketchSkeleton`) can replace the generated skeleton.

The plan copies the tree design one to one. No new graph features are needed.

## Phase 1: style groups (same output, now a graph)

1. Add `tools/graph/buildingGroups.mjs`, the counterpart of `treeGroups.mjs`. For each style it writes `src/graph/groups/house-<style>.json` with a `"house"` block (name, style id) and the chain `footprint -> mass -> facade -> roof -> assemble -> out`. Node params come from today's `makeBuildingSpec` defaults, so the result is the same building.
2. Add one sink node, `building.output`. It takes the spec in and gives `buildingMesh(spec, snow)` geometry out, like `tree.treeOutput`. The mesh code stays in `gen/buildings.js`.
3. Add `src/graph/lib/houseGroups.js`, a copy of `treeGroups.js` with the tree-specific scaling cut out: `kindOf`, `groupParts`, `growHouse(p, ground)`, `editHouse`, `swapPart`. A file finder works like `lib/species.js`, so dropping in a JSON adds a style.
4. Change `main.js` `KIND.building` build to call `growHouse` instead of `makeBuildingSpec`. Keep the `bc` cache key, and add `p.gp` and `p.parts` to it.
5. Add a `building.layer` node and migrate it like `tree.layer` (`migrate.js`: `houseN` plus `houseN.out -> houseN.building`). Old saves load unchanged because `p.gp` and `p.parts` are empty.

Check: a `tools/graph/house-group-check.mjs` that compares, for each style and 5 seeds, the `growHouse` spec against `makeBuildingSpec` (same footprint, floors and roof type). Once it passes, `makeBuildingSpec` is only a fallback for tools.

## Phase 2: parts and swapping (the "designer")

Part groups nested in `houseN`, using the same `groups[id].parent` mechanism as trees:

| slot | node types | swap means |
|---|---|---|
| shape | footprint, mass, setbacks | another style's plan and storeys |
| walls | facade, modernMods | another style's windows, doors, shutters |
| roof | roof | another style's roof type, pitch, dormers, chimneys |

- `p.parts = { shape, walls, roof }` works exactly like `swapPart` for trees. One example is a church roof on a cottage.
- The species dropdown on the part card on the canvas (`wire.js @part`) works for houses as is, once `editHouse` handles `@part`.
- The Properties panel gets a "House group" section with a style picker, swap dropdowns and the group's exposed sliders. The edits go to `p.gp`. This replaces the 7 flat sliders, and their keys stay as the layer's exposed sliders.
- Material and colour overrides become params on `building.output`: wall colour, roof colour, trim and wall material. `buildingMesh` already takes a palette, so it only needs to read the overrides.

## Phase 3: drawn houses (designing by placing)

This mirrors drawn trees (`p.sk`, `ui/treeDraw.js`):

1. Add a `building.drawnFootprint` node that replaces `footprint`. It reads `p.fp`, the outline the player clicked on the ground in house-local metres. `specFromLot` already handles any polygon, so mass, facade and roof work on it unchanged.
2. Add a "Draw house" brush (`brushes.js`, kind `place`). The player clicks the corners on the terrain and closes the outline with Enter, and the result is a building layer with `p.fp`. A toolbar point editor that drags corners can reuse the existing polygon editing in `ui/shapeEdit.js` or the trail and fence path tools.
3. Optional wall clicks: clicking a wall toggles party, which writes `p.party` (already a bit mask). Clicking a module would need per-module edits (`p.gp.facade.mods`). Skip this until a player asks for it.

## Phase 4: saving your own designs

- "Save group" in the Node Graph already writes a group JSON for trees. For houses it writes `house-<name>.json` with the `"house"` block, so a player's design becomes a new style in every picker and brush.
- A "Save as brush" button on a house layer adds `{ kind: 'place', obj: 'building', p }` to the user brushes, so a design can be stamped many times. Each copy gets its own seed, so the copies vary.

## Out of scope for now

- Interiors, and editing single windows by hand.
- Towns using the groups: the city sink keeps `specFromLot`. A later step can let a ward pick a house group.
- Moving `buildingMesh` into graph nodes per part. One output node is enough until per-part geometry is needed.

## Order and size

| phase | files | rough size |
|---|---|---|
| 1 | buildingGroups.mjs, houseGroups.js, output node, layer node, main.js, migrate.js, check | medium, the bulk of the work |
| 2 | houseGroups.js, main.js panel, wire.js, output params | small |
| 3 | drawnFootprint node, brushes.js, draw tool | medium |
| 4 | group save path, brush save | small |

Verify each phase in Live mode only. Check that the default houses look identical after phase 1 and that old saves load.
