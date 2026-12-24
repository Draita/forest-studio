"""python tools/graph/firAlpha.py [webp] [ragged]: writes tools/graph/firAlpha.bin, the alpha of the needle atlas at mip 3 for macro-shadowtree-check.mjs.
The atlas is assets/textures/fir_twigs_1k.webp laid out as gen/trees.js needleTex does (the branchlets of src/gen/needleSpray.json squeezed 1.66x into 512 x 1024 cells), its mips built as lib/tex.js coverTex does
(box mips, alpha gain bisected so the same share passes the cut .35, from the 3rd mip on ragged: noise of +-ragged before the cut). 256 x 128 bytes, bottom row first. PIL and numpy."""
import sys, math, json, numpy as np
from PIL import Image, ImageDraw
root = __file__.replace('\\', '/').rsplit('/tools/graph/', 1)[0]
src = sys.argv[1] if len(sys.argv) > 1 else root + '/assets/textures/fir_twigs_1k.webp'
ragged = float(sys.argv[2]) if len(sys.argv) > 2 else 0.7
FIRR = [[310, 405, 352, 392], [646, 459, 337, 394], [190, 44, 252, 279], [664, 38, 299, 344]]
CW, HH, CUT = 512, 1024, 0.35 * 255
SPRAY = json.load(open(root + '/src/gen/needleSpray.json', encoding='utf8'))
im = Image.open(src).convert('RGBA'); atlas = Image.new('RGBA', (CW * 4, HH), (0, 0, 0, 0))
crops = []
for (ax, ay, aw, ah), (mx, my, mX, mY) in zip(FIRR, SPRAY['mask']):
    c = im.crop((ax, ay, ax + aw, ay + ah))
    if mX > mx: c.paste((0, 0, 0, 0), (mx - ax, my - ay, mX - ax, mY - ay))
    crops.append(c)
for q, cell in enumerate(SPRAY['cells']):
    tile = Image.new('RGBA', (CW, HH), (0, 0, 0, 0)); d = ImageDraw.Draw(tile)
    X = lambda u: CW / 2 + u * HH / 1.66
    Y = lambda v: HH * (1 - v)
    for k, (p, r) in enumerate(zip(cell['stem'], cell['stem'][1:])): d.line((X(p[0]), Y(p[1]), X(r[0]), Y(r[1])), (62, 52, 43, 255), 2 if k else 4)
    for n, u, v, deg, L, flip, shade in cell['sprigs']:
        aw, ah = FIRR[n][2:]; s = L * HH / ah; t = math.radians(deg); ca, sa = math.cos(t), math.sin(t)
        # tile pixel -> sprig pixel: move to the stem base, undo the squeeze and the scale, turn back, mirror
        kx, ky, bx, by = 1.66 / s, 1 / s, X(u), Y(v)
        m = (flip * ca * kx, flip * sa * ky, aw / 2 - flip * (ca * kx * bx + sa * ky * by), -sa * kx, ca * ky, ah + sa * kx * bx - ca * ky * by)
        tile.alpha_composite(crops[n].transform((CW, HH), Image.AFFINE, m, Image.BILINEAR))
    atlas.paste(tile, (q * CW, 0))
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
