- snow_02_diff_2k.jpg: unknown (cc0, https://polyhaven.com/a/snow_02)
- snow_02_nor_gl_2k.jpg: unknown (cc0, https://polyhaven.com/a/snow_02)
- snow_02_rough_2k.jpg: unknown (cc0, https://polyhaven.com/a/snow_02)
- bark_brown_02_diff_1k.jpg: unknown (cc0, https://polyhaven.com/a/bark_brown_02)
- bark_brown_02_nor_gl_1k.jpg: unknown (cc0, https://polyhaven.com/a/bark_brown_02)
- pine_bark_diff_1k.jpg: unknown (cc0, https://polyhaven.com/a/pine_bark)
- pine_bark_nor_gl_1k.jpg: unknown (cc0, https://polyhaven.com/a/pine_bark)
- rock_boulder_dry_diff_1k.jpg: unknown (cc0, https://polyhaven.com/a/rock_boulder_dry)
- rock_boulder_dry_nor_gl_1k.jpg: unknown (cc0, https://polyhaven.com/a/rock_boulder_dry)
- rock_boulder_dry_arm_1k.jpg: unknown (cc0, https://polyhaven.com/a/rock_boulder_dry)
- rock shape method (src/gen/props.js rockGeo) adapted from infinigen BoulderFactory (BSD-3-Clause, https://github.com/princeton-vl/infinigen); boulder/outcrop (fracture planes, sunk clusters) and the shared snowCoat rule (src/gen/snow.js) follow the same Infinigen boulder and snowy-layer ideas
- procedural birds (src/gen/birds.js: seeded procedural creatures, boids flocks) and light weather particles (src/gen/weather.js: blown snow, ground drift) follow the approach of Infinigen's creature and weather assets (BSD-3-Clause, https://github.com/princeton-vl/infinigen)
- tree structure (src/gen/trees.js): space-colonized broadleaf crowns, momentum-walk limbs, and the dead / weathered / snapped / leaning snag forms follow infinigen's tree generators (space_colonization, rand_path, dead-branch handling) (BSD-3-Clause, https://github.com/princeton-vl/infinigen)

## People (assets/people/man.glb, woman.glb, child.glb, poses.json)
Rigged figures built with Blender 5.0 + MPFB 2.0.13 (MakeHuman plugin, GPL-3.0 code; MakeHuman models and their output are CC0, https://extensions.blender.org/add-ons/mpfb/). Parka, coat skirt and scarf are procedural (tools/people/build.py). MakeHuman assets used, from http://static.makehumancommunity.org/assets/assetpacks.html:
- MPFB base mesh and default rig: CC0 (makehuman system)
- skins middleage_caucasian_male, middleage_caucasian_female, young_caucasian_male; eyebrow001, eyes low-poly; clothes male_worksuit01, female_sportsuit01, male_casualsuit02 (trousers only): CC0, MakeHuman system assets pack (makehuman_system_assets_cc0.zip)
- toigo_gloves_short: CC0, by toigo, Gloves 01 pack (gloves01_cc0.zip)
- mindfront_knitted_hat_01: CC-BY, by Mindfront, Hats 03 pack (hats03_cc-by.zip)
- elvs_slouchy_beanie1: CC-BY, by Elvaerwyn, Hats 03 pack (hats03_cc-by.zip)
- punkduck_winter_boots, punkduck_female_knee_boots: CC-BY, by punkduck, Shoes 03 pack (shoes03_ccby.zip)

Pose library (tools/people/poses.py): the everyday poses are authored there; the rest are converted from the CC0 MakeHuman pose packs makehuman_system_poses, poses01 (sitting) and poses03 (standing), by the MakeHuman community (callharvey3d, anrico, sohh and others), http://static.makehumancommunity.org/assets/assetpacks.html.

- **three-gpu-pathtracer** 0.0.30 (MIT, Garrett Johnson): vendored in `vendor/gpt/` and modified so fog volumes can fade with height (`heightFalloff` / `heightBase` on FogVolumeMaterial). License in `vendor/gpt/LICENSE`.

- forest floor (src/gen/floor.js: fallen logs, stumps, moss, mushrooms, ferns, and the density-rule + spatial-hash placement) after the tree-floor scatter of infinigen (Princeton, BSD-3-Clause, https://github.com/princeton-vl/infinigen)
- terrain erosion and frozen streams (src/gen/terrain.js) adapted from infinigen's terrain erosion and river / ice-water surfaces (BSD-3-Clause, https://github.com/princeton-vl/infinigen)
