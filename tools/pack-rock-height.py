"""Packs the cliff's height for the rock tile geometry (src/macro/rockPhoto.js, chunk workers): the blue channel of rock_cliff_pack_2k.jpg
(Poly Haven marble_cliff_03 height, CC0, Amal Kumar, https://polyhaven.com/a/marble_cliff_03), 512 x 512 (one sample = 2.7 cm at the shader's 14 m per tile), 8 bit, raw, row 0 = the TOP row of the jpg.
The shader reads the jpg with flipY (three.js default): uv v = 1 at the top row, so a sample at world (u, v) is row (1 - v) * 512. rockPhoto.js reads it the same way.
Run: python tools/pack-rock-height.py   (Pillow, numpy)"""
import numpy as np
from PIL import Image
T = 'assets/textures/'
b = Image.open(T + 'rock_cliff_pack_2k.jpg').convert('RGB').getchannel('B')
a = np.asarray(b.resize((512, 512), Image.BOX), dtype=np.uint8)  # 4 x 4 box average: no aliasing
a.tofile(T + 'rock_cliff_height_512.bin')
print('512x512 raw', a.shape, 'mean', a.mean(), 'q5/50/95', np.percentile(a, [5, 50, 95]), 'corner [0,0], [0,511], [511,0]', a[0, 0], a[0, 511], a[511, 0])
