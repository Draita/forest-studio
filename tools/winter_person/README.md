# Winter person

Makes `assets/people/winter_stand.glb` and `winter_walk.glb`: an MPFB (MakeHuman) man in a quilted long parka, scarf, knit hat, gloves and winter boots, baked to one mesh with one 1024 albedo atlas (diffuse × AO), about 9k triangles, metres, feet at the origin, facing +Z in glTF.

Needs Blender 5.0 with MPFB 2.0.13 and these MakeHuman asset packs unpacked into MPFB's user data folder (`clothes/`, `skins/`, ...): makehuman_system_assets_cc0, gloves01_cc0, hats03_cc-by, shoes03_ccby. Licences are listed in `CREDITS.md`. To leave your own Blender profile alone, point `BLENDER_USER_RESOURCES` at a scratch folder and run `blender -b --command extension install-file -r user_default -e add-on-mpfb-v2.0.13.zip` there first.

```
blender -b --python build.py                                # -> rigged.blend (next to the script)
blender -b rigged.blend --python pose.py -- stand           # -> posed_stand.blend (also: walk)
blender -b posed_stand.blend --python bake.py -- <repo>/assets/people/winter_stand.glb 9000
base64 -w0 winter_stand.glb > winter_stand.glb.txt          # copy the published page loads
```
