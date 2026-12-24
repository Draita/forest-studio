# Minimal fog photography plan

Goal: make the minimal black-and-white nature look possible. One sculptural subject (a twisted tree, a rock spire, a ring of stones, a jetty) sits in thick white fog, on mirror-still water or under a heavy dark sky, with lots of empty space, in true black and white, usually in a square frame.
The reference is aows-style fine-art photography: we borrow composition ideas only. No names, images or presets are copied, and product names stay neutral ("Fog minimal", not a photographer's name).

**Constraints**, the same as the giant-forest plan (`docs/giant-forest-plan.md`):
- Live mode only, and every check is a Live Quick render. The path tracer is not used.
- Code sources (changed 2026-12-17, see "Sources and licenses"): permissive code (MIT, BSD, Apache-2.0, Unlicense, CC0) may be ported, with a credit in the code comment and in `CREDITS.md`. GPL code and code with no clear license is for ideas only.
- Keep preset and slider defaults. New switches default to off, so existing scenes don't change.
- Generation stays deterministic through `mul(p.seed)`.

File references are to the code as of 2026-12-17.
- Revision 2: a second set of reference photos added sky, sun, foreground grass, jetty and island shots.
- Revision 3: phases reordered by impact and ease (see "Priority").
- Revision 4: GitHub and texture sources added per phase. Licenses were checked with the GitHub API on 2026-12-17.

## Status (branch `fog-minimal`, 2026-12-17)

Checked in Live Quick renders (draft) on this PC. Target shots that render now: A, C (lone twisted or windswept tree in fog), D, J (rock spire in fog over water), E (stone ring in mirror water), H (low camera through grass to a misty lake). Partly: B (no strong backlight yet), F and G (clouds work, but snow-covered ground keeps the land bright), I (jetty exists, not shot with streaked clouds yet).

| Phase | Built | Changed from the plan |
|---|---|---|
| 1 | Fog density limit 0.15; B&W lens filter (none / yellow / orange / red / green); art preset "Fog minimal"; mood "lone tree in thick fog" with per-mood exposure (`exp`) and subject height (`sh`) | No near-fog switch: Live already keeps the near field clear, which is what the look needs. Thick fog (0.06+) washed the subject out; 0.02–0.03 with the subject at 16–24 m works. Pale snow light keeps the darkest bark at mid-grey, so the mood lowers exposure instead of raising contrast |
| 2 | Species `gnarled.json`, `windswept.json`; trunk `leaderWander` (default 0.04 = unchanged); brushes Twisted tree, Windswept tree | No foliage pads: leaves on a broadleaf group tree crash the tree builder (an existing bug, main.js tree builder, `g.l` undefined), and the app is winter-bare anyway. No wind direction setting: a random lopsided crown reads fine for a lone tree |
| 3 | Scatter `pattern` ring / line; brushes Stone ring, Breakwater; rocks in a lake rest on the water line (`water.js waterY`) | No long-exposure switch: the existing Ripples 0 + Water reflection 1 already give a mirror |
| 4 | `S.clouds` (cover, storm darkness, streaks, direction) drawn over the visible sky only; GUI folder World > Clouds; mood "storm over open land" | Painted on the GPU in the background node, not baked into the 256 px sky texture (too blurry). Fog veils the clouds, so the storm mood uses thin, low fog |
| 5 | Props `spire`, `jetty`; brushes Rock spire, Jetty | No separate Island brush yet: a spire or outcrop in a lake covers it |
| 6 | Brush Tall meadow | Country road not built: it needs a new narrow road builder |

Not built yet: Island brush, Country road, wind direction for trees, foliage pads (needs the leaves crash fixed first).

## Sources and licenses

| Source | License | Use as |
|---|---|---|
| [princeton-vl/infinigen](https://github.com/princeton-vl/infinigen) | BSD-3-Clause | port code (already credited for trees, rocks, floor, terrain) |
| [mrdoob/three.js](https://github.com/mrdoob/three.js) examples | MIT | import or port (already our engine) |
| [dgreenheck/ez-tree](https://github.com/dgreenheck/ez-tree) | MIT | already a dependency |
| [takram-design-engineering/three-geospatial](https://github.com/takram-design-engineering/three-geospatial) | MIT | port ideas or code (clouds); heavy, so ideas first |
| [CK42BB/procedural-grass-threejs](https://github.com/CK42BB/procedural-grass-threejs) | MIT | port (WebGPU grass) |
| [stegu/webgl-noise](https://github.com/stegu/webgl-noise), [ashima/webgl-noise](https://github.com/ashima/webgl-noise) | MIT | port noise functions |
| [SebLague/Clouds](https://github.com/SebLague/Clouds) | MIT | ideas (Unity, HLSL) |
| [leoawen/volumetric-clouds](https://github.com/leoawen/volumetric-clouds) | MIT | ideas (three.js volumetric) |
| [wwwtyro/glsl-atmosphere](https://github.com/wwwtyro/glsl-atmosphere) | Unlicense | port if the sky colour needs it |
| [Erkaman/gl-rock](https://github.com/Erkaman/gl-rock) | no clear license | ideas only |
| [spacejack/terra](https://github.com/spacejack/terra) | no clear license | ideas only (grass on terrain) |
| [jasonwebb/2d-space-colonization-experiments](https://github.com/jasonwebb/2d-space-colonization-experiments) | no clear license | ideas only |
| [abpy/improved-sapling-tree-generator](https://github.com/abpy/improved-sapling-tree-generator) | GPL-2.0 | ideas only (Weber-Penn parameters for shapes) |
| [friggog/tree-gen](https://github.com/friggog/tree-gen) | GPL-3.0 | ideas only |
| [acfaruk/proc-rock](https://github.com/acfaruk/proc-rock) | GPL-3.0 | ideas only |
| [Poly Haven](https://polyhaven.com), [ambientCG](https://ambientcg.com) | CC0 | textures (Poly Haven is already used for bark, rock, wood, snow) |

Infinigen paths below are under `src/infinigen/` in that repo.

## What the photos are built from

Across both sets of references, almost every frame is one of these:

| Ingredient | How often | Examples |
|---|---|---|
| One lone subject with lots of empty space | nearly all | twisted tree, rock pillar, stone ring, lone cypress on a mound |
| Thick fog: subject dark, background white | about half | laurel forest, backlit trunk, rock pillar with the sun behind |
| Heavy or streaked sky | about a third | dark storm over a road, dark sky over a reflected hill, long-exposure streaked clouds over the sea |
| Mirror or milky water | about a third | fjord reflection, stone ring, breakwater, islands in a flat sea |
| Framing | some | looping branch, two trunks framing trees |
| Low camera with a textured foreground | some | grass in front of a misty lake, grass beside a road |
| Leading line | some | road into the dark, jetty, breakwater |
| True B&W, deep blacks, square | all | |

## What already exists (reuse, don't rebuild)

| Need | Already there |
|---|---|
| Square frame | `S.cam.aspect` has `1:1` (`src/main.js:4137`) |
| Low camera | `S.cam.eye` (eye height) |
| B&W grade | `S.art.mono` plus presets `Etching`, `Snowfall Silver` (`src/art.js`) |
| Layered fog | height fog, valley pockets, ground wisps, distant banks (`src/fog.js:340-441`) |
| Visibility in metres | `fogK()` / `fogVis2m` (`src/fog.js:82-93`) |
| Sun seen through cloud | a soft ~1° disc and a ~5° glow around it (`src/main.js:2131`, `src/graph/sinks/sky.js:45`) |
| Calm water | the roughness map is mostly dead calm, with mirror in the distance (`src/water.js:65-91`) |
| Rocks | `rockGeo` with boulder and outcrop props (`src/gen/props.js:104`, `:633-636`) |
| Grass and reeds | scatter brushes `Dry grass`, `Reeds` (`src/brushes.js:41-42`) |
| Roads | streets (`Old town streets`, `Modern streets` brushes) |
| Scene recipes | moods: sky, fog, art, focal, aspect, eye ranges (`src/gen/moods.json`, read by `src/gen/moods.js`) |
| New species | one JSON in `src/graph/groups/`, no code (`TREES.md`, "Adding a species") |

## Gaps

1. **No sculptural tree.** Every species is a realistic forest tree. We need:
   - a twisted veteran with crooked horizontal limbs and foliage in separate pads (the misty laurel-forest look)
   - a windswept lone tree: a cypress-like tree with a few long bare limbs ending in flat pads
2. **Fog can't go thick enough close to the camera.** The density cap is 0.06 (`src/state.js:84`). The wisps also keep the near field clear on purpose (`src/fog.js:340`), so nearby trees stay dark. That's right for forests, wrong for "subject at 15 m, everything past 30 m is white".
3. **The sky has no clouds.** It's a two-colour gradient (`S.sky.top` / `bottom`) plus the sun glow. A third of the references need structure: a heavy dark storm deck, or clouds streaked into lines by a long exposure.
4. **Mono isn't true mono.** It keeps about 12% of the colour (`src/film.js:16-19`), and there's no colour-filter mix (a red filter darkens a blue sky and brightens grass).
5. **No large rock forms.** Boulders reach about 3 m at most. There are no spires, sea stacks or islands.
6. **No long-exposure water switch, and no pier or jetty.** Water is mostly calm already, but not fully mirror-smooth.
7. **No pattern placement:** a ring or line of stones.
8. **No country road or tall-grass foreground.** Streets are town streets. A narrow asphalt or gravel road through a moor is missing, and so is waist-high grass that can fill the bottom third of a low shot.

## Priority

Impact = how many target shots it unlocks, and how much of each shot's look it carries. Ease = expected size and risk, judged from the code above.

| Rank | Phase | Impact | Ease | Why here |
|---|---|---|---|---|
| 1 | Fog minimal look | high (6 of 10 shots, sets the whole mood) | easy: limits, one switch, one SVG filter, presets | best ratio by far |
| 2 | Sculptural trees | high (the subject of most shots) | easy–medium: mostly JSON, maybe 1–2 node settings | the subject; fog alone has nothing to frame |
| 3 | Calm water and patterns | medium (3 shots) | easy: one switch, ring and line placement | small code, opens the water shots |
| 4 | Sky clouds | high (a third of the references) | easy–medium: port the clouds of three.js `SkyMesh.js`, add dark and streak | big payoff; much less new code now that SkyMesh has clouds |
| 5 | Rocks, islands and jetty | medium (3 shots) | medium: two new props | new geometry, no known risk |
| 6 | Grass and road | low (2 shots) | easy, but the road may fight the streets builder | nice extras last |

## Target shots (each phase's checks)

Each phase is done when its shots render in a Live Quick render and read clearly in a 1:1 frame at small size, like a thumbnail.

| # | Shot | Needs phases |
|---|---|---|
| A | Twisted tree in dense fog, dark silhouette, white background | 1, 2 |
| B | Backlit trunk in fog, with the sun glow behind it | 1 |
| C | Lone windswept tree on a small mound, faint trees in fog behind | 1, 2 |
| D | Rock pillar in fog, with a pale sun disc beside it | 1, 5 |
| E | Stone ring in mirror-calm water, hills behind | 3 |
| F | Dark hill reflected in still water under a heavy dark sky | 3, 4 |
| G | Road leading into a moor under a storm sky, grass at the sides | 4, 6 |
| H | Low camera through tall grass toward a misty lake | 1, 6 |
| I | Jetty or breakwater into calm water with streaked clouds | 3, 4, 5 |
| J | Small rocky islands in a flat fogged lake | 1, 3, 5 |

After phases 1–3, shots A, B, C and E are done (4 of 10). Phase 4 adds F, phase 5 adds D, I and J, and phase 6 adds G and H.

## Phases

Each phase can ship on its own and is checked in Live before the next one starts.

### Phase 1: Fog minimal look
- **Dense fog:** raise the `fog.density` limit (`src/state.js:84`), for example to 0.15, so visibility can drop to about 25 m. Check that the Live froxel fog (`src/live/froxel.js`, `src/live/volfog.js`) stays smooth at that density with no banding.
- **Near-fog switch:** add `S.fog.near` (default off). When it's on, the wisps and slab no longer thin out near the camera (`src/fog.js:340`, `:387`).
- **True mono:** a `pure` option in the film grade. Mono goes to 1.0 with no chroma kept. Add a filter dropdown (none / yellow / orange / red / green) that mixes the channels before grayscale, done as an SVG `feColorMatrix` in the existing `#fsGrade` filter (`src/film.js`).
- **Art preset "Fog minimal":** pure mono, yellow filter, contrast about 1.4, lift 0, no grain or vignette.
- **Mood "Fog minimal"** in `src/gen/moods.json`: 1:1 frame, focal 35–50 mm, dense fog with near on, very few trees, a large centre gap, and a low sun sometimes behind the subject (shot B).
- **Sources:**
  - Fog: our froxel fog already follows Wronski 2014 and Hillaire (credited). For the near-fog look see Infinigen `terrain/elements/atmosphere.py` and `assets/materials/fluid/atmosphere_light_haze.py`: a dense, even haze volume.
  - Mono and colour filters: a 3×3 channel mix, no repo needed. Weights for each filter as in darktable's channel mixer docs ([docs.darktable.org](https://docs.darktable.org/usermanual/5.8/en/module-reference/processing-modules/channel-mixer/)): the method only, darktable is GPL.
  - Composition: Infinigen `src/infinigen2/cameras/framing.py` (camera framing rules) for the mood's camera placement.
- Check: shots A (with an oak as a stand-in) and B.

### Phase 2: Sculptural trees
- `src/graph/groups/gnarled.json`, copied from `oak.json`:
  - low fork with 3–5 leaders
  - high trunk `wander` / `sweep` / `lean`
  - level 1 angle near 80° (horizontal), gravity dipping then rising
  - sparse foliage
  - heights of about 10/7/4 m
- `src/graph/groups/windswept.json`, copied from `pine.json`: short, few long bare limbs, foliage only at the limb ends, crown pushed to one side, heights of about 12/8/4 m.
- **Foliage pads:** test whether `tree.leaves` with a small `span` and a low `max` gives separate flat clumps. If it doesn't, add one `clump` parameter to the leaves node (a small code change in the graph leaf builder). Both species need it.
- **Wind direction:** the branch `asymmetry` setting may have no direction. If so, add a `windward` angle to `tree.branchLevel`.
- **Mound under a lone tree:** a "Lone tree on mound" brush, a soft sculpt raise plus a place, so the tree stands above the fog line (shot C).
- Brushes in `src/brushes.js`: "Twisted tree", "Windswept tree", "Lone tree on mound".
- **Sources:**
  - Infinigen `assets/objects/trees/treeconfigs.py` (shape presets), `trees/tree.py` and `trees/branch.py` (the branch walk we already ported), and `assets/objects/deformed_trees/generate.py` (twisted and broken forms).
  - Weber-Penn shape parameters (trunk curve, `curveBack`, attraction up for windswept forms) from [abpy/improved-sapling-tree-generator](https://github.com/abpy/improved-sapling-tree-generator) and [friggog/tree-gen](https://github.com/friggog/tree-gen): read the parameter values for shapes like the cypress, copy no code (GPL).
  - Foliage pads: ez-tree's leaf placement ([dgreenheck/ez-tree](https://github.com/dgreenheck/ez-tree), MIT, already a dependency).
  - Textures: the existing Poly Haven bark scans. A rough grey bark for the twisted tree from Poly Haven or ambientCG (CC0).
- Check: shots A and C.

### Phase 3: Calm water and placement patterns
- **Long exposure:** `S.water.calm` (default off). When it's on, the ripple normal strength and the wind roughness patches go to zero (`src/water.js:36-91`), so the whole lake is a mirror. With fog it reads as milky.
- **Pattern placement:** a `pattern` field on scatter and place brushes (`scatter`, `ring`, `line`) in `src/brushes.js`. A ring places N items on a circle of radius R, using the seed; a line places them along the stroke.
- Brushes:
  - "Stone ring": boulders in a ring, half sunk in water
  - "Breakwater": a line of boulders into the water
- **Sources:**
  - Calm water: three.js `examples/jsm/objects/Reflector.js`, `Water2.js` and `WaterMesh.js` (MIT) for how flow and normal strength are switched off. Infinigen `assets/materials/fluid/water.py` (wave scale to 0) for the same idea.
  - Ring and line placement: Infinigen `assets/objects/rocks/pile.py` (BSD-3) for sinking and stacking stones in a group. The ring itself is a few lines, no repo needed.
- Check: shot E, and shot F's reflection (with the plain sky until phase 4).

### Phase 4: Sky with clouds
The biggest new piece. Keep it a painted sky, not volumetric clouds: Live speed matters, and these photos only need the shape.
- **Cloud layer** on the sky dome: a 2D fBm noise texture mapped onto the dome, with these settings:
  - `S.sky.clouds`: amount, 0 = off, which is the default and keeps the scene unchanged
  - `cover`: from broken to full deck
  - `dark`: storm base darkness
  - `streak`: long-exposure smear along one direction, 0–1, done as directional blur of the noise toward a vanishing point
  - `dir`: the wind direction for the streak
- Clouds only change the sky's look. Ground lighting stays as it is, so exposure doesn't shift. If storm skies look too bright on the ground, lower `S.sky.intensity` in the mood instead of coupling the two.
- The water reflection picks up the sky dome as it does now, so shots F and I get the reflected clouds for free. Check that in Live.
- Mood "Storm moor": heavy dark sky, no fog, low sun.
- **Sources (best find):** three.js `examples/jsm/objects/SkyMesh.js` (MIT, TSL, WebGPU) now has clouds built in: a baked tiling noise texture with `cloudScale`, `cloudSpeed`, `cloudCoverage`, `cloudDensity` and `cloudElevation` uniforms. We're on three.js WebGPU already, so port its cloud part onto our sky dome instead of writing a new one, then add the `dark` and `streak` settings on top.
  - Storm look and cloud shapes: Infinigen `assets/weather/kole_clouds.py` (Thomas Kole's procedural clouds) and `assets/objects/cloud/`.
  - Noise: [stegu/webgl-noise](https://github.com/stegu/webgl-noise) (MIT) if SkyMesh's noise isn't enough.
  - If painted clouds look flat: [takram-design-engineering/three-geospatial](https://github.com/takram-design-engineering/three-geospatial) (`@takram/three-clouds`, MIT), [leoawen/volumetric-clouds](https://github.com/leoawen/volumetric-clouds) (MIT) and [SebLague/Clouds](https://github.com/SebLague/Clouds) (MIT) for volumetric clouds. Ideas only at first: too heavy for this PC.
- Check: shot F, and shot G's sky (with a street as a stand-in road).

### Phase 5: Rocks, islands and jetty
- A new prop `spire` in `src/gen/props.js`. Stack 3–6 `rockGeo` blocks that get thinner toward the top, with a slight lean, 8–40 m tall. It reuses the existing fracture and snow code.
- An "Island" brush: a low, wide outcrop cluster, 5–20 m across, placed in water with a few boulders around its base and optionally one windswept tree on top.
- A "Sea stack" brush: a spire with a boulder skirt.
- **Jetty:** a new prop `jetty` in `src/gen/props.js`: posts plus a plank deck, 10–40 m long, running out from the shore into water. It reuses the wood materials of the bench and fence.
- **Sources:**
  - Spires: Infinigen `terrain/elements/warped_rocks.py` (+ `source/cpu/elements/warped_rocks.cpp`) for tall warped rock forms and `terrain/elements/voronoi_rocks.py` for cracked blocks. `assets/objects/rocks/boulder.py` is already ported as `rockGeo`.
  - Islands: Infinigen `terrain/elements/landtiles.py` and `waterbody.py` for how land meets water.
  - Rock shapes, ideas only: [Erkaman/gl-rock](https://github.com/Erkaman/gl-rock) (noise-displaced sphere, WebGL) and [acfaruk/proc-rock](https://github.com/acfaruk/proc-rock) (layered geology, GPL).
  - Rock textures: Infinigen `assets/materials/terrain/mountain.py`, `stone.py`, `chunkyrock.py` for procedural layering. Plus a cliff or rock-face scan from Poly Haven or ambientCG (CC0) next to the `rock_08` we already have.
  - Jetty: Infinigen `assets/materials/wood/wood_old.py` (weathered wood). The planks use our Poly Haven `wood_planks_grey` and `rough_wood` (already in `CREDITS.md`).
- Check: shots D, I and J.

### Phase 6: Foreground and roads
- **Tall grass:** a "Tall meadow" scatter brush, the `dry grass` type at a scale of about 3–4, dense. Check that the existing grass blades hold up at that scale near a low camera (`S.cam.eye` about 0.4 m). If the blades look flat up close, add one height and width setting to the grass scatter.
- **Country road:** a "Country road" brush, a single narrow street (about 4 m wide, no kerbs, no props) that follows the terrain. If the streets builder can't drop its kerbs and props, make a narrow version of the existing trail ribbon (`KIND.trail`) with asphalt or gravel material instead.
- Mood "Low meadow": low eye height, tall grass in front, a misty lake or hills behind (shot H).
- **Sources:**
  - Tall grass: Infinigen `assets/objects/grassland/grass_tuft.py`, `assets/objects/monocot/grasses.py`, `assets/scatters/grass.py` and `assets/materials/plant/grass_blade.py` (blade shape, tuft clumping, colour). [CK42BB/procedural-grass-threejs](https://github.com/CK42BB/procedural-grass-threejs) (MIT, three.js WebGPU) for instanced blades and wind. Ideas only: [spacejack/terra](https://github.com/spacejack/terra) and the [al-ro grass write-up](https://al-ro.github.io/projects/grass).
  - Road: Infinigen `assets/materials/terrain/cracked_ground.py`, `dirt.py` and `cobble_stone.py` for gravel and asphalt looks. An asphalt or gravel scan from Poly Haven or ambientCG (CC0). The road ribbon itself reuses our trail and streets code.
- Check: shots G and H.

### Later (not in this plan)
- Fjords and jagged alpine peaks for reflection shots: these come with the giant-forest plan.
- Clouds wrapping peaks and valley cloud seas with a waterfall: local fog volumes on terrain. Do this after the mountains exist.
- Open sea and a coastline with surf: needs an ocean surface. That's a separate plan. Until then, a large calm lake stands in.
- Night long exposures (star trails, light streaks).

## Files and risks

| Phase | Files | Risk |
|---|---|---|
| 1 Fog minimal | state.js, fog.js, film.js, art.js, moods.js | froxel banding at high density |
| 2 Sculptural trees | 2 JSON, brushes.js, maybe the leaves / branchLevel nodes | foliage pads may need code |
| 3 Calm water and patterns | water.js, brushes.js | none known |
| 4 Sky clouds | main.js sky, graph/sinks/sky.js, state.js, moods.js | streaks looking fake; keep them subtle |
| 5 Rocks, islands and jetty | props.js, brushes.js | none known |
| 6 Grass and road | brushes.js, maybe the grass scatter or streets | grass blades up close; streets builder may not drop kerbs |
