# People

Makes the rigged figures `assets/people/man.glb`, `woman.glb` and `child.glb` and the pose library `assets/people/poses.json`.

Each figure is an MPFB (MakeHuman) human in winter clothes (quilted parka or jacket, scarf, hat, gloves, boots), baked to one skinned mesh on the MakeHuman default skeleton with one 1024 albedo atlas (diffuse × AO), about 9k triangles, metres, rest pose, feet at the origin, facing +Z in glTF. The browser poses it (`src/gen/pose.js`); imported rigged models (Mixamo, VRM, UE, Rigify, …) are posed from the same library after lining their rest pose up with this skeleton.

Needs Blender 5.0 with MPFB 2.0.13 and these MakeHuman asset packs unpacked into MPFB's user data folder (`clothes/`, `skins/`, ...): makehuman_system_assets_cc0, gloves01_cc0, hats03_cc-by, shoes03_ccby. For the poses: makehuman_system_poses, poses01, poses03, unpacked into one folder. Licences are listed in `CREDITS.md`. To leave your own Blender profile alone, point `BLENDER_USER_RESOURCES` at a scratch folder and run `blender -b --command extension install-file -r user_default -e add-on-mpfb-v2.0.13.zip` there first.

```
blender -b --python build.py -- woman                                  # -> woman_rigged.blend (also: man, child)
blender -b woman_rigged.blend --python bake.py -- <repo>/assets/people/woman.glb 9000
base64 -w0 woman.glb > woman.glb.txt                                   # copy the published page loads
blender -b --python poses.py -- <pose packs dir> <repo>/assets/people/poses.json [preview dir]
```

`poses.json` stores, per bone, the world-space rotation from rest to posed (glTF frame) and the hip offset in hip heights, so a pose is independent of bone rolls. To add an everyday pose, write a function next to `stand()`/`walk()` in `poses.py` and add it to the list at the bottom.

## Street crowd (c_*)

`build.py` knows 12 variants (`man`, `woman`, `man2`..`man6`, `woman2`..`woman6`; `man6` / `woman6` wear the short jacket, the others the long coat). `bake.py` is run three times per variant (`c_<who>.glb` 4000 triangles, `c_<who>_l1.glb` 1200, `c_<who>_l2.glb` 300). The coat and the scarf are baked as a pale neutral fabric pattern; the vertex colours (COLOR_0) hold a tint mask (R = coat and skirt, G = scarf), and the browser multiplies a palette colour in per figure (`townLife.json` `people.coats` / `scarves` / `value` / `hueJitter`, `main.js` `tintedGeo`). The head's skin takes 4.5x the atlas area of the body so faces keep their detail; eyelashes are added next to the brows and eyes. The scarf is a flat band wrapped twice round the neck (not one round tube) and the coat collar is a low stand-up band.

Face and body (round 4): the head skin keeps its own contiguous MakeHuman UVs in a 512 x 512 block at the top of a 1024 x 1536 atlas (the rest is smart-projected into the lower 1024 x 1024); eyes, brows and lashes are enlarged so the iris has texels. The B channel of the mask vertex colour marks bare skin; the browser gives it roughness 0.5 and a faint warm wrap (`townLife.json` people.skin). Thighs and calves use the stock MPFB `legs/*-scale-horiz-incr` and `scale-depth-incr` targets (CFG `legs`, default 0.45). Hats (MakeHuman clothes assets only) now cover man2/3/4/5/6 and woman/woman2/woman3/woman5; there is no hood asset in the packs. Stance variety comes from the pose library at runtime (`people.stances`: hands in pockets, weight on one leg, arms crossed ...).

## Round 5

- Coat skirt: radius window 0.24 m, +0.02 m over the leg, no forced flare (may narrow 1.2 cm per ring), so it hangs close and straight. Boot tops above 0.33 of body height are cut so no cuff ties dangle under the hem.
- Walk variety: `walk@k` pose ids (gen/pose.js) blend the captured walk from the stand pose at stride factor k; `people.walks` in townLife.json picks one per walker by hash. No new mocap was added.
- Hoods: a search of public sources found no CC0/CC-BY MakeHuman hooded coat, so hoods were skipped (beanies and hats stay).
- Eyes: neutral iris tint (brown, blue-grey, green, hazel by variant). Lips: faint red tint painted into the head block of the atlas (diffuse only, no lip normal map).

## Round 6

- The green cone over the hat in the Snowy 3 m shot is a small fir prop behind the figure (the camera moved sideways and it stayed in the scenery), not part of the hat.
- Atlas paint (bake.py): per-variant skin tone (6 tones by name hash), cold-reddened nose and ears, faint cheek and lip tint, lash line lightened to brown, white side stripe of the sport trousers capped.
- Scarf: two tails of different length with a short fringe. Coat pleats, belt line and under-arm strips are `people.folds` in townLife.json, fed to the material AO input (a colorNode turned the skinned coat black).
