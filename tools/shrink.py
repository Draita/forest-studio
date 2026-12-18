"""Small copies of textures that the app only ever reads at a reduced size (run once, commit the output).
Usage: py tools/shrink.py   (Pillow + numpy)
Chrome's canvas drawImage downscale is plain bilinear (one 2x2 tap per pixel, no mips), so these reproduce what the app's own draw makes, lossless:
- *_disp_2k.jpg -> *_disp_1k.webp: barkrelief.js loadBark draws them to 1024 x 1024 and reads R; a 2:1 bilinear tap is the 2x2 box.
- alder/hornbeam *_arm_1k.jpg (1024 x 2048) -> *_armB_128.webp: barktex.js reads only blue from a 128 x 256 draw; the tap is the middle 2x2 of each 8x8.
The full files stay for Render and the bark materials."""
from pathlib import Path
from PIL import Image
import numpy as np

T = Path(__file__).resolve().parent.parent / 'assets' / 'textures'
save = lambda a, f: Image.fromarray(np.rint(a).astype(np.uint8), 'L').save(T / f, lossless=True, quality=100, method=6)
for n in ('bark_brown_02', 'pine_bark'):
    save(np.asarray(Image.open(T / f'{n}_disp_2k.jpg').convert('RGB').getchannel('R')).astype(float).reshape(1024, 2, 1024, 2).mean((1, 3)), f'{n}_disp_1k.webp')
for n in ('alder_bark', 'hornbeam_bark'):
    b = np.asarray(Image.open(T / f'{n}_arm_1k.jpg').convert('RGB').getchannel('B')).astype(float)
    save(b[3::8, 3::8] / 4 + b[4::8, 3::8] / 4 + b[3::8, 4::8] / 4 + b[4::8, 4::8] / 4, f'{n}_armB_128.webp')
for f in sorted(T.glob('*_disp_1k.webp')) + sorted(T.glob('*_armB_128.webp')): print(f.name, f.stat().st_size)
