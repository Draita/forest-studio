# Tree groups

Every `trees` layer of the scene is grown from a species group. There is no `legacy.tree` / `legacy.ezTree` node in the default graph any more: a layer is one `tree.layer` node (placement, count, size, lean, density, snow, colours) wired to its group (`layerN.out.geometry -> layerN.tree`).
`gen/trees.js` stays as a library (leaf textures, ez-tree, old drawn skeletons, dead snags), not as a graph node.

The group JSONs here are written by `tools/graph/treeGroups.mjs`, the per-size numbers by `tools/graph/fitSpecies.mjs` (`src/graph/lib/treeFit.json`). Runtime: `src/graph/lib/treeGroups.js`.

## Two levels

**Rough (principle 1).** One group node on the canvas per layer. Its Quick sliders: Size, Size variation, Lean, Twig density, Branch density, Snow, Bark colour, Leaf colour, plus the species' own few (Height, Limb length, Limbs per ring, Crown base, Leaf size).

**Detailed (principle 2).** Ctrl+G / opening the group shows the build:

```
trunk -> silhouette -> branch level 1 -> (level 2 -> level 3) -> radius (pipeRadius) -> stiff (stiffness) -> bark
                                                                                           \-> needles | leaves -> out (treeOutput)
```

| id | type | does |
|----|------|------|
| trunk | tree.trunk | centre line: height, wander, lean, leaders |
| silhouette | tree.silhouette | crown profile: where branches may start, how far they reach |
| whorls / limbs, boughs, twigs | tree.branchLevel | one branch generation per node (`level` 1,2,3): mode, count, spacing, angle, gravity, `lengthRel`, `childRatio` |
| radius | curve.pipeRadius | thickness along every curve (slenderness, tip, flare) |
| stiff | tree.stiffness | droop under load |
| bark | tree.bark | bark mesh of the curves (part 0) |
| needles / leaves | tree.needles / tree.leaves | cards on the deepest level (part 1 needles, part 2 leaves) |
| out | tree.treeOutput | geometry for the sink; `snow` is the layer's vertex colour on top |

## Species

| group | levels | foliage | notes |
|-------|--------|---------|-------|
| pine | whorls | needles | rings of limbs, narrow cone |
| spruce | whorls | needles | denser, narrower, more gravity |
| fir | whorls | needles | flat layers |
| oak | limbs, boughs, twigs | leaves | wide crown, strong gravity |
| ash | limbs, boughs, twigs | leaves | `opposite` mode, open crown |
| aspen, birch, alder, beech, hornbeam | limbs, boughs, twigs | leaves | same chain as oak, own habit numbers (angle, gravity, wander, crown base, leaf size) |
| bush | limbs, boughs, twigs | leaves | 4 leaders, `random` mode, 2 m |
| trellis | limbs, boughs, twigs | leaves | flat opposite limbs on a frame |

The shared builders (`pine()` and `oak()` in `treeGroups.mjs`) make the conifer chain (Whorls + Needle Tufts) and the broadleaf chain (Limbs, Boughs, Twigs); a species is only a parameter table on top of one of them (`SPECIES`, `HB`). Two groups differ in numbers, not in structure, so a part of one fits into the other.

Per size (Small / Medium / Large, Bush 1 / 2 / 3) `treeFit.json` gives height, limb length and density so the tree matches the old tree within the L3 limits of `tools/graph/tree-group-check.mjs` (Medium: triangles 7 %, width 5 %, top 8 %). The Medium group numbers are the template; sliders and presets are unchanged.

## Adding a species

A species is one file: drop `src/graph/groups/<key>.json` in with a `"species"` block at the top. No code changes.

1. Copy the closest species file (a broadleaf from `birch.json`, a conifer from `pine.json`) to `<key>.json`.
2. Edit the `"species"` block. `name` is the preset word, and `heights` gives the species its `Name Large / Medium / Small` presets in every tree picker.
3. Tune the node params, in the file or in the Node Graph with "Save group" (the file keeps its `"species"` block when it is copied back).

The fields are listed at the top of `src/graph/lib/species.js`: `conifer`, `heights`, `twig` (which shoot texture the cards borrow), `tint`, `spray`, `cardArea`, `fewTips`, `heightBoost`, `twigSnow`, `limbSnow` and `fork` (co-dominant leaders, the oak's).
`lib/species.js` finds the files (Vite glob in the app, `node:fs` in the checks). The picker lists, heights, conifer materials, juvenile variants, card tint and twig texture all read it.

Without a `treeFit.json` entry, Small and Large are the Medium template scaled to their heights. Run `node tools/graph/fitSpecies.mjs <key>` only for a species that also has a legacy `gen/trees.js` version to fit against.
The forest generator's species mix (`gen/forest.js`, the New dialog), moods and sketch trees keep their own lists. A new species is placed through tree layers and brushes, not through the mix.

## Nested groups on the canvas

The graph core has nested groups: `groups[id].parent` puts a group inside another one (an opened group shows its nodes plus the groups directly inside as cards; the breadcrumb path nests). A layer's species group `layerN` holds trunk, radius, snow load (`tree.snowLoad`, amount 0 = off), stiffness and output, and three part groups inside it:

- `layerN.crown`: silhouette + branch levels (+ branch profile)
- `layerN.foliage`: needles | leaves
- `layerN.bark`: bark

Each part group has `ref` (the species it comes from) and shows a species dropdown on its card. The default world's template tree has the same group (`layer0`).
A part is shared by reference in the sense that every species uses the same part shapes and node ids and the part is expanded from the species template (`treeGroups.js swapParts`); there is no live instance node.

## Swapping parts

Instance sockets take any asset or subgraph: the foliage cards, the twig tufts and each branch level are plain geometry in, so any node or subgraph that produces curves or cards can be wired in place (Oak limbs on a Pine trunk, Birch bark on an Oak, ferns or moss as leaves).

For the common case there is a switch per layer: `p.parts = { crown, foliage, bark }` (saved with the layer node in `data.params.parts`, helper `swapPart(p, slot, species)`):

- **crown** replaces the silhouette and all branch levels (`tree.silhouette`, `tree.branchLevel`, `tree.branchProfile`) with the donor's.
- **foliage** replaces the needles / leaves node.
- **bark** replaces the bark node.

The donor is taken at the same size fit as the host. The host's trunk, radius, stiffness and output stay and are relinked to the donor nodes (all species use the same ids). Foliage is moved to the deepest branch level of the resulting crown. The foliage texture follows the foliage donor (`foliageOf`). `swapPart(p, slot, null)` puts the own part back.

Example, Oak branches on a Pine trunk: `swapPart(p, 'crown', 'oak'); swapPart(p, 'foliage', 'oak')` (checked in `tree-group-check.mjs`).

On the canvas, change a part card's species dropdown (`wire.js` sends `@part` to `editTree`, which is `swapPart`, and the layer regrows and its nodes are replaced by the donor's). In Properties (trees layer, "Tree group"): a Group picker, `Swap crown / foliage / bark` dropdowns and the group's exposed sliders (edits go to `p.gp`).

## Drawn trees and ez-tree presets

A drawn layer (`p.sk.g`) gets a "Drawn" group: the sketch graph's real nodes (`layerN.sketch` = tree.sketchSkeleton, silhouette, levels, snow load, radius, stiffness, bark, foliage, out). Edits of them go to `p.gp` and are applied by `evalSketchTree` (the layer is still built by `ui/treeDraw.js tdBuild`, which owns the card materials).

- Drawn trees (`p.sk.g`): `tree.sketchSkeleton` replaces `trunk + silhouette + branch levels`; the stroke data rides in the layer's `sk`. The rest of the chain (radius, stiffness, bark, foliage, output) is the same (`lib/sketchTree.js`, `ui/treeDraw.js`). Old-format `sk` without `g` keeps the old builder.
- ez-tree presets: `Bush 1/2/3` map to the `bush` group and `Trellis` to `trellis`. The ez-tree library only supplies the leaf textures.

## Old saves

`migrateState` maps the old tree params to the group: `p.grp` is ignored (every layer uses its group), `p.gp` node edits and the layer sliders carry over as they were. Layers saved as `legacy.tree` / `legacy.ezTree` still load: lib/aliases.js maps both types to `tree.layer` when the graph is loaded (the nodes themselves are gone).
