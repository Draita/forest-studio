"""Megascans downloads -> studio/assets (1K WebP textures, GLB models) + manifest.json.
Usage: python tools/convert.py <folder with unzipped Fab/Megascans downloads>
Texture slot comes from the asset folder/file name (snow, bark, ice), channel from the Megascans suffix.
Needs Pillow: pip install pillow"""
import json, re, shutil, sys
from pathlib import Path
from PIL import Image

src, out = Path(sys.argv[1]), Path(__file__).resolve().parent.parent / 'studio' / 'assets'
SLOT = [('snow', r'snow|footprint|trampled'), ('bark', r'bark|trunk|wood'), ('ice', r'ice|frost|frozen')]
CH = [('normalMap', r'normal|nrm'), ('roughnessMap', r'rough'), ('map', r'albedo|basecolor|base_color|diffuse|color')]
pick = lambda rules, s: next((k for k, p in rules if re.search(p, s)), None)
man = {'textures': {}, 'models': {}}
for f in sorted(src.rglob('*')):
    name = str(f.relative_to(src)).lower()
    if f.suffix.lower() in ('.jpg', '.jpeg', '.png', '.exr', '.tif', '.tiff'):
        slot, ch = pick(SLOT, name), pick(CH, f.stem.lower())
        if not slot or not ch or ch in man['textures'].get(slot, {}): continue  # first match per slot/channel wins
        dst = out / slot / f'{ch}.webp'; dst.parent.mkdir(parents=True, exist_ok=True)
        im = Image.open(f); im = im.convert('RGB') if im.mode not in ('RGB', 'L') else im
        im.thumbnail((1024, 1024)); im.save(dst, 'WEBP', quality=88)
        man['textures'].setdefault(slot, {})[ch] = f'{slot}/{ch}.webp'; print('tex ', slot, ch, '<-', f.name)
    elif f.suffix.lower() == '.glb':
        dst = out / 'models' / f.name; dst.parent.mkdir(parents=True, exist_ok=True); shutil.copy2(f, dst)
        man['models'][f.stem] = f'models/{f.name}'; print('model', f.name)
(out / 'manifest.json').write_text(json.dumps(man, indent=1)); print('wrote', out / 'manifest.json')
