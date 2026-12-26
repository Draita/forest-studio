- snow_02_diff_2k.jpg: unknown (cc0, https://polyhaven.com/a/snow_02)
- snow_02_nor_gl_2k.jpg: unknown (cc0, https://polyhaven.com/a/snow_02)
- snow_02_rough_2k.jpg: unknown (cc0, https://polyhaven.com/a/snow_02)
- bark_brown_02_diff_1k.jpg: unknown (cc0, https://polyhaven.com/a/bark_brown_02)
- bark_brown_02_nor_gl_1k.jpg: unknown (cc0, https://polyhaven.com/a/bark_brown_02)
- pine_bark_diff_1k.jpg: unknown (cc0, https://polyhaven.com/a/pine_bark)
- pine_bark_nor_gl_1k.jpg: unknown (cc0, https://polyhaven.com/a/pine_bark)
- rock_08_diff_1k.jpg: unknown (cc0, https://polyhaven.com/a/rock_08)
- rock_08_nor_gl_1k.jpg: unknown (cc0, https://polyhaven.com/a/rock_08)
- rock_08_arm_1k.jpg: unknown (cc0, https://polyhaven.com/a/rock_08)
- rough_wood_diff_1k.jpg: unknown (cc0, https://polyhaven.com/a/rough_wood)
- rough_wood_nor_gl_1k.jpg: unknown (cc0, https://polyhaven.com/a/rough_wood)
- rough_wood_arm_1k.jpg: unknown (cc0, https://polyhaven.com/a/rough_wood)
- wood_table_worn_diff_1k.jpg: unknown (cc0, https://polyhaven.com/a/wood_table_worn)
- wood_table_worn_nor_gl_1k.jpg: unknown (cc0, https://polyhaven.com/a/wood_table_worn)
- wood_table_worn_arm_1k.jpg: unknown (cc0, https://polyhaven.com/a/wood_table_worn)
- green_metal_rust_diff_1k.jpg: unknown (cc0, https://polyhaven.com/a/green_metal_rust)
- green_metal_rust_nor_gl_1k.jpg: unknown (cc0, https://polyhaven.com/a/green_metal_rust)
- green_metal_rust_arm_1k.jpg: unknown (cc0, https://polyhaven.com/a/green_metal_rust)
- rusty_metal_02_diff_1k.jpg: unknown (cc0, https://polyhaven.com/a/rusty_metal_02)
- rusty_metal_02_nor_gl_1k.jpg: unknown (cc0, https://polyhaven.com/a/rusty_metal_02)
- rusty_metal_02_arm_1k.jpg: unknown (cc0, https://polyhaven.com/a/rusty_metal_02)
- knitted_fleece_diff_1k.jpg: unknown (cc0, https://polyhaven.com/a/knitted_fleece)
- knitted_fleece_nor_gl_1k.jpg: unknown (cc0, https://polyhaven.com/a/knitted_fleece)
- knitted_fleece_arm_1k.jpg: unknown (cc0, https://polyhaven.com/a/knitted_fleece)
- Snowman carrot and signpost rune textures: procedural canvas (src/gen/propmats.js carrotTex, runeTex); runes are Younger Futhark letterforms.
- rock shape method (src/gen/props.js rockGeo) adapted from infinigen BoulderFactory (BSD-3-Clause, https://github.com/princeton-vl/infinigen); boulder/outcrop (fracture planes, sunk clusters) and the shared snowCoat rule (src/gen/snow.js) follow the same Infinigen boulder and snowy-layer ideas
- procedural birds (src/gen/birds.js: seeded procedural creatures, boids flocks) and light weather particles (src/gen/weather.js: blown snow, ground drift) follow the approach of Infinigen's creature and weather assets (BSD-3-Clause, https://github.com/princeton-vl/infinigen)
- tree structure (src/gen/trees.js): space-colonized broadleaf crowns, momentum-walk limbs, and the dead / weathered / snapped / leaning snag forms follow infinigen's tree generators (space_colonization, rand_path, dead-branch handling) (BSD-3-Clause, https://github.com/princeton-vl/infinigen)
- wood_planks_grey_diff_1k.jpg: Rob Tuytel (cc0, https://polyhaven.com/a/wood_planks_grey)
- wood_planks_grey_nor_gl_1k.jpg: Rob Tuytel (cc0, https://polyhaven.com/a/wood_planks_grey)
- wood_planks_grey_arm_1k.jpg: Rob Tuytel (cc0, https://polyhaven.com/a/wood_planks_grey)
- fir_twigs_1k.webp, fir_twigs_nor_gl_1k.jpg (scanned fir spray atlas with alpha, the conifer foliage cards in src/gen/trees.js needleTex and the macro forest near spruces), fir_bark_*_1k.jpg, pine_twigs_*_1k: Rob Tuytel / Rico Cilliers (cc0, https://polyhaven.com/a/fir_tree_01, https://polyhaven.com/a/pine_tree_01)

## People (assets/people/man.glb, woman.glb, child.glb, poses.json)
Rigged figures built with Blender 5.0 + MPFB 2.0.13 (MakeHuman plugin, GPL-3.0 code; MakeHuman models and their output are CC0, https://extensions.blender.org/add-ons/mpfb/). Parka, coat skirt and scarf are procedural (tools/people/build.py). MakeHuman assets used, from http://static.makehumancommunity.org/assets/assetpacks.html:
- MPFB base mesh and default rig: CC0 (makehuman system)
- skins middleage_caucasian_male, middleage_caucasian_female, young_caucasian_male; eyebrow001, eyes low-poly; clothes male_worksuit01, female_sportsuit01, male_casualsuit02 (trousers only): CC0, MakeHuman system assets pack (makehuman_system_assets_cc0.zip)
- toigo_gloves_short: CC0, by toigo, Gloves 01 pack (gloves01_cc0.zip)
- mindfront_knitted_hat_01: CC-BY, by Mindfront, Hats 03 pack (hats03_cc-by.zip)
- elvs_slouchy_beanie1: CC-BY, by Elvaerwyn, Hats 03 pack (hats03_cc-by.zip)
- punkduck_winter_boots, punkduck_female_knee_boots: CC-BY, by punkduck, Shoes 03 pack (shoes03_ccby.zip)

Pose library (tools/people/poses.py): the everyday poses are authored there; the rest are converted from the CC0 MakeHuman pose packs makehuman_system_poses, poses01 (sitting) and poses03 (standing), by the MakeHuman community (callharvey3d, anrico, sohh and others), http://static.makehumancommunity.org/assets/assetpacks.html.

- **three-gpu-pathtracer** 0.0.30 (MIT, Garrett Johnson): vendored in `vendor/gpt/` and modified so fog volumes can fade with height (`heightFalloff` / `heightBase` on FogVolumeMaterial), nested fog volumes sum in the medium stack (4 deep), and snow gets a subsurface wrap term in the shading model. License in `vendor/gpt/LICENSE`.
- **Intel Open Image Denoise** (Apache-2.0, https://github.com/RenderKit/oidn), through **oidn-webgpu** (MIT, pissang, https://github.com/pissang/oidn-webgpu): the noise filter of Render mode. `tools/graph/oidnCpu.mjs` runs the same network and its transfer function on the processor, for checks; the weights are downloaded once, not stored in the repo.

- forest floor (src/gen/floor.js: fallen logs, stumps, moss, mushrooms, ferns, and the density-rule + spatial-hash placement) after the tree-floor scatter of infinigen (Princeton, BSD-3-Clause, https://github.com/princeton-vl/infinigen)
- terrain erosion and frozen streams (src/gen/terrain.js) adapted from infinigen's terrain erosion and river / ice-water surfaces (BSD-3-Clause, https://github.com/princeton-vl/infinigen)
- **World graph tree nodes** (`src/graph/lib/curves.js`, `src/graph/nodes/tree/`, `src/graph/nodes/curve/`): momentum random-walk branches, the pull-to-direction bend and the pipe-model radii after infinigen's tree generator (Princeton, BSD-3-Clause, https://github.com/princeton-vl/infinigen), as already ported in `src/gen/trees.js`; `smooth` in `src/graph/lib/curves.js` is a copy of `smooth` in `src/gen/sketchtree.js` (same project).
- **Google Filament** (Apache-2.0, https://github.com/google/filament): specular and multi-bounce AO math in `src/live/filament.js`, ported from GLSL to three.js TSL.

- **Live froxel fog and camera effects** (`src/live/froxel.js`, `src/live/camfx.js`): froxel volumetric fog after Wronski, "Volumetric Fog" (Assassin's Creed 4, SIGGRAPH 2014) with the analytic slice integral of Hillaire 2015 / 2020 (Frostbite, "A Scalable and Production Ready Sky and Atmosphere Rendering Technique") and the multi-scatter octave approximation of Wrenninge 2010 ("Oz: The Great and Volumetric").
- **SimLumen** (ShawnTSH1229, MIT, https://github.com/ShawnTSH1229/SimLumen) and Wright, "Lumen: Real-Time Global Illumination in Unreal Engine 5" (SIGGRAPH 2022): screen-space probe final gather (probes on depth, octahedral radiance, structured importance sampling, SH integration) reimplemented in TSL in `src/live/screenprobes.js`.
- **three.js TRAANode** (r187, MIT, three.js authors, https://github.com/mrdoob/three.js): copied into `src/live/traa.js` with one change, a floor on the current-frame weight so Live's TAA history settles as a running mean after a pipeline hand-over. The sky's cubic B-spline lookup in `src/fog.js` follows Sigg & Hadwiger, "Fast Third-Order Texture Filtering" (GPU Gems 2, 2005), and the froxel jitter in `src/live/froxel.js` uses the R2 sequence (Roberts 2018).
- **DDGI** (Majercik et al., "Dynamic Diffuse Global Illumination with Ray-Traced Irradiance Fields", JCGT 2019) reimplemented in `src/live/gi.js`, tracing on the path tracer's BVH with the WGSL traversal of **three-mesh-bvh** (MIT, Garrett Johnson).
- bark_brown_02_disp_2k.jpg: Poly Haven (cc0, https://polyhaven.com/a/bark_brown_02), height map for src/gen/barkrelief.js
- pine_bark_disp_2k.jpg: Poly Haven (cc0, https://polyhaven.com/a/pine_bark), height map for src/gen/barkrelief.js
- src/gen/barkhf.json: Poly Haven pine_bark_disp (cc0, https://polyhaven.com/a/pine_bark), box-reduced to 256 x 256 for the trunk relief in src/graph/lib/curves.js tube

- rock_cliff_pack_2k.jpg: packed from Poly Haven rock_08 (albedo) and marble_cliff_03 (Amal Kumar; albedo, AO, displacement), both CC0, https://polyhaven.com/a/marble_cliff_03; the rock faces of the 10 km map (src/macro/chunks.js)
- rock_cliff_height_512.bin: the blue channel (marble_cliff_03 displacement, CC0, Amal Kumar) of rock_cliff_pack_2k.jpg at 512 x 512, packed by tools/pack-rock-height.py; the relief of the rock tiles (src/macro/rockPhoto.js)
- **Snow ground normal scans** (`assets/textures/snow_02_nor_gl_2k.jpg`, `snow_03_nor_gl_2k.jpg`, `snow_field_aerial_nor_gl_2k.jpg`): CC0, Poly Haven (Rob Tuytel), https://polyhaven.com. Re-encoded at JPEG quality 82. Blended at unrelated scales, rotations and offsets with the procedural snow normal into one large non-repeating ground normal map (`bakeGroundNormal` in `src/gen/terrain.js`); the blend after the stochastic-tiling idea of Deliot and Heitz, "High-Performance By-Example Noise using a Histogram-Preserving Blending Operator" (HPG 2019) and Mikkelsen, "Practical Real-Time Hex-Tiling" (JCGT 2022), simplified to hashed cell rotation and offset with smooth cross-fades.
- fine terrain nodes (src/graph/lib/erode.js, terrainStages.js, lakePaint.js, nodes/terrain, nodes/water) are the erosion, stream and river code of src/gen/terrain.js and the painted-lake relief of src/water.js opened into pure stages, so they carry the same credit: infinigen's terrain erosion and river surfaces (BSD-3-Clause, https://github.com/princeton-vl/infinigen)
- simplex noise (src/graph/lib/noise.js createNoise2D) is a port of simplex-noise 4.0.3 by Jonas Wagner (MIT, https://github.com/jwagner/simplex-noise.js); the forest-floor density rules (src/graph/nodes/ground/layerStack.js, logs.js, treeWells.js) follow src/gen/floor.js, itself after Infinigen's tree-floor scatter (BSD-3-Clause, https://github.com/princeton-vl/infinigen)
- **Svelte Flow** (`@xyflow/svelte`, MIT, xyflow GmbH): the node canvas of the World Graph editor (`src/graph/ui/Canvas.svelte`, `Flow.svelte`). Copyright (c) 2019-2024 webkid GmbH, MIT license.

- **Street layer** (`src/lib/paving.js`, `streetPlan.js`, `streetPlace.js`, `src/gen/streets.js`, `streetProps.js`, `src/graph/nodes/city/`): all procedural, no assets. Infinigen cobble_stone / tiles / lathe-profile objects (Princeton, BSD-3-Clause, https://github.com/princeton-vl/infinigen); Rut and trodden-snow masks follow the idea of SnowTrail-style deformation (concept only, no code).

- **City generator geometry** (`src/graph/lib/poly.js`, `src/graph/nodes/building/`): **earcut** 3.2.4 (Mapbox, ISC), **js-angusj-clipper** 1.3.1 (MIT; Clipper by Angus Johnson, Boost licence) and **straight-skeleton** 1.1.0 (StrandedKitty, MIT; the pure TypeScript release, pinned) are npm dependencies bundled by Vite. The split / repeat / comp grammar semantics (`src/graph/lib/grammar.js`) after **cgajs** (gromgull, Apache-2.0). Ideas only, no code copied: firewall (party wall) module slots of VladimirKobranov/configurator-unity-building, weighted skeleton gables of twak/campskeleton (Apache-2.0), band layout of lsimic/ProceduralBuildingGenerator (GPL-3), window and door parameter rules of infinigen (BSD-3-Clause).
- Building textures (Poly Haven, CC0, 1k diff/nor_gl/arm in `assets/textures/`): `plaster_grey_04` (Rob Tuytel), `red_brick_03`, `stone_wall_04`, `roof_slates_03`, `clay_roof_tiles_02`; the half-timber frame reuses `rough_wood`. Used by PM.plaster/brick/stone/slate/rtile/htimber in `src/gen/propmats.js`.

- **d3-delaunay** 6.0.6 (ISC, Mike Bostock, https://github.com/d3/d3-delaunay; depends on delaunator 5.1.0, ISC, Mapbox): Voronoi cells for the town districts in `src/graph/nodes/city/townSites.js`.
- **Town layout** (`src/graph/nodes/city/*`): ideas only, no code copied. Voronoi wards, wall and gates after TownGeneratorOS (watabou, https://github.com/watabou/TownGeneratorOS); priority-queue road growth after t-mw/citygen (MIT); tensor-field streets after Chen et al., "Interactive Procedural Street Modeling" (SIGGRAPH 2008) and ProbableTrain/MapGenerator.

- **Lamp glare** (`src/live/pipe.js` lampStar, art setting "Lamp glare"): ideas only, no code copied. Star / streak filter after Kawase, "Frame Buffer Postprocessing Effects in DOUBLE-S.T.E.A.L (Wreckless)" (GDC 2003), done as one quarter-resolution gather pass over three's BloomNode blur mips (MIT, three.js authors).

- clouds over the visible sky (src/fog.js applyClouds): a baked tiling noise texture on a sky plane, after three.js SkyMesh (MIT, https://github.com/mrdoob/three.js, examples/jsm/objects/SkyMesh.js), reimplemented
- rock spire prop (src/gen/props.js spire): stacked fractured blocks after infinigen's warped_rocks pillars (BSD-3-Clause, https://github.com/princeton-vl/infinigen), ideas only
- modern roof plant and facade bay patterns (src/graph/lib/wfc.js, src/graph/nodes/building/styles/modernWfc.json, modernModules.js): the simple tiled Wave Function Collapse algorithm after marian42/wavefunctioncollapse (MIT, https://github.com/marian42/wavefunctioncollapse), re-implemented from the algorithm (idea only, no code copied)
- Street crowd (assets/people/c_*.glb, built by tools/people/build.py variants man..woman5, baked to 4000 triangles each): MPFB 2.0.18 (MakeHuman plugin, GPL-3.0 code; MakeHuman models and their output CC0). Assets, all from http://static.makehumancommunity.org/assets/assetpacks.html: base mesh and default rig CC0; skins middleage/old/young caucasian, asian and african (male and female), young_caucasian_male2 / female2 (CC0, makehuman_system_assets_cc0); hair short02, short04, bob01, braid01, ponytail01 (CC0, same pack); clothes male_worksuit01, female_sportsuit01 (CC0, same pack); gloves toigo_gloves_short / toigo_gloves_medium (CC0, gloves01_cc0); hats mindfront_knitted_hat_01, mindfront_sherpa_hat, elvs_male_flat_cap1, elvs_slouchy_beanie1 (CC-BY, hats03_cc-by); boots punkduck_winter_boots, punkduck_female_knee_boots, punkduck_female_half-boots (CC-BY, shoes03_ccby; the pack lists the authors). Parka and scarf are procedural (tools/people/build.py).

## Macro rocks (assets/models/namaqualand_boulder_03.glb, _04, _05)
Scanned closed boulders for the 10 km world's talus (src/macro/rockMesh.js), decimated here to about 3000 and 450 triangles with the 1k diffuse map and a 512 normal map embedded:
- namaqualand_boulder_03, namaqualand_boulder_05: modelled by Jenelle van Heerden, photographed by Dario Barresi (cc0, https://polyhaven.com/a/namaqualand_boulder_03, https://polyhaven.com/a/namaqualand_boulder_05)
- namaqualand_boulder_04: Jenelle van Heerden (cc0, https://polyhaven.com/a/namaqualand_boulder_04)
- rock_cliff_nor_pack_2k.jpg: packed by tools/pack-rock-nor.py from Poly Haven marble_cliff_03 (Amal Kumar; OpenGL normal map and the ambient occlusion of the ARM map), CC0, https://polyhaven.com/a/marble_cliff_03; the cliff relief of the 10 km map's rock faces (src/macro/chunks.js)
- CPU stand-in for the ground shader in the picture checks (tools/graph/tslcpu.mjs): the gradient noise is a port of three.js r187 `MaterialXNoise.js` (MIT, three.js authors, https://github.com/mrdoob/three.js), itself converted from MaterialX (Apache-2.0, Contributors to the MaterialX Project, https://github.com/AcademySoftwareFoundation/MaterialX).
