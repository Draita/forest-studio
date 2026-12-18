"""Small copies of textures that the app only ever reads at a reduced size (run once, commit the output).
Usage: py tools/shrink.py   (Pillow + numpy)
Chrome's canvas drawImage downscale is plain bilinear (one 2x2 tap per pixel, no mips), so these reproduce what the app's own draw makes, lossless:
- *_disp_2k.jpg -> *_disp_1k.webp: barkrelief.js loadBark draws them to 1024 x 1024 and reads R; a 2:1 bilinear tap is the 2x2 box.
- alder/hornbeam *_arm_1k.jpg (1024 x 2048) -> *_armB_128.webp: barktex.js reads only blue from a 128 x 256 draw; the tap is the middle 2x2 of each 8x8.
- snow_02_nor_gl_2k.jpg -> snow_02_nor_gl_256.webp: terrain.js bakeGroundNormal box-filters its slopes (x/z, y/z) 8:1 before use; this stores those
  averaged slopes as normals, which the bake reads back at 1:1 (8-bit rounding: 0.75% of the slope rms). snow_03 would need a file bigger than the 2k jpg.
The full files stay for Render and the bark materials."""
from pathlib import Path
from PIL import Image
import numpy as np

T = Path(__file__).resolve().parent.parent / 'assets' / 'textures'
save = lambda a, f, m='L': Image.fromarray(np.clip(np.rint(a), 0, 255).astype(np.uint8), m).save(T / f, lossless=True, quality=100, method=6)
for n in ('bark_brown_02', 'pine_bark'):
    save(np.asarray(Image.open(T / f'{n}_disp_2k.jpg').convert('RGB').getchannel('R')).astype(float).reshape(1024, 2, 1024, 2).mean((1, 3)), f'{n}_disp_1k.webp')
for n in ('alder_bark', 'hornbeam_bark'):
    b = np.asarray(Image.open(T / f'{n}_arm_1k.jpg').convert('RGB').getchannel('B')).astype(float)
    save(b[3::8, 3::8] / 4 + b[4::8, 3::8] / 4 + b[3::8, 4::8] / 4 + b[4::8, 4::8] / 4, f'{n}_armB_128.webp')
d = np.asarray(Image.open(T / 'snow_02_nor_gl_2k.jpg').convert('RGB')).astype(float) / 255 * 2 - 1
z = np.maximum(.2, d[..., 2])
sl = [(c / z).reshape(256, 8, 256, 8).mean((1, 3)) for c in (d[..., 0], d[..., 1])]
v = np.stack([sl[0], sl[1], np.ones((256, 256))], -1)
save((v / np.linalg.norm(v, axis=-1, keepdims=True) * .5 + .5) * 255, 'snow_02_nor_gl_256.webp', 'RGB')
for f in [T / 'snow_02_nor_gl_256.webp'] + sorted(T.glob('*_disp_1k.webp')) + sorted(T.glob('*_armB_128.webp')): print(f.name, f.stat().st_size)
