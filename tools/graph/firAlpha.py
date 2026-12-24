"""python tools/graph/firAlpha.py [webp] [ragged]: writes tools/graph/firAlpha.bin, the alpha of the needle atlas at mip 3 for macro-shadowtree-check.mjs.
The atlas is assets/textures/fir_twigs_1k.webp laid out as gen/trees.js needleTex does (4 sprays squeezed 1.66x into 512 x 1024 cells), its mips built as lib/tex.js coverTex does
(box mips, alpha gain bisected so the same share passes the cut .35, from the 3rd mip on ragged: noise of +-ragged before the cut). 256 x 128 bytes, bottom row first. PIL and numpy."""
import sys, math, numpy as np
from PIL import Image
root = __file__.replace('\\', '/').rsplit('/tools/graph/', 1)[0]
src = sys.argv[1] if len(sys.argv) > 1 else root + '/assets/textures/fir_twigs_1k.webp'
ragged = float(sys.argv[2]) if len(sys.argv) > 2 else 0.7
FIRR = [[310, 405, 352, 392], [646, 459, 337, 394], [190, 44, 252, 279], [664, 38, 299, 344]]
CW, HH, CUT = 512, 1024, 0.35 * 255
im = Image.open(src).convert('RGBA'); atlas = Image.new('RGBA', (CW * 4, HH), (0, 0, 0, 0))
for q, (ax, ay, aw, ah) in enumerate(FIRR):
    s = min((HH - 8) / ah, (CW - 16) * 1.66 / aw); dw, dh = aw * s / 1.66, ah * s
    crop = im.crop((ax, ay, ax + aw, ay + ah)).resize((max(1, round(dw)), max(1, round(dh))), Image.BILINEAR)
    atlas.alpha_composite(crop, (int(q * CW + (CW - crop.size[0]) / 2), int(HH - crop.size[1])))
a = np.array(atlas)[..., 3].astype(np.float32)
c0 = (a > CUT).mean(); cur = a
for lv in range(1, 4):
    h, w = cur.shape; H, W = h // 2, w // 2
    b = cur[:H * 2, :W * 2].reshape(H, 2, W, 2).mean((1, 3))
    if ragged and lv >= 2:
        i = np.arange(H * W); x = (i % W) * 12.9898 + (i // W) * 78.233 + lv * 37.719; n = np.sin(x) * 43758.5453
        b = (b.reshape(-1) * (1 + ragged * (2 * (n - np.floor(n)) - 1))).reshape(H, W)
    lo, hi = 1.0, 16.0
    for _ in range(14):
        m = (lo + hi) / 2
        if (b * m > CUT).mean() < c0: lo = m
        else: hi = m
    cur = np.minimum(255, b * hi).astype(np.float32)
out = np.round(cur[::-1]).astype(np.uint8)  # bottom row first
assert out.shape == (128, 256)
open(root + '/tools/graph/firAlpha.bin', 'wb').write(out.tobytes()); print('firAlpha.bin', out.shape, 'share > cut', float((out > CUT).mean()), 'full size', float(c0))
