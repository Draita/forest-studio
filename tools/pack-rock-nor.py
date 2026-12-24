"""Packs the cliff's normal map and occlusion into one 2k file for the ground shader (src/macro/chunks.js, rockT.cn).
Source: Poly Haven marble_cliff_03 (Amal Kumar, CC0, https://polyhaven.com/a/marble_cliff_03): nor_gl (OpenGL normal) and arm (R = ambient occlusion).
r, g = the normal's x and y (as in the source, 0.5 = flat); b = the occlusion scaled so its mean is 0.6 (the shader divides by 0.6 and clamps, so the mean brightness is kept and only the cracks darken).
Run: python tools/pack-rock-nor.py   (Pillow, numpy)"""
import numpy as np
from PIL import Image
T = 'assets/textures/'
n = np.asarray(Image.open(T + 'marble_cliff_03_nor_gl_2k.jpg').convert('RGB'), dtype=np.float32)
ao = np.asarray(Image.open(T + 'marble_cliff_03_arm_2k.jpg').convert('RGB'), dtype=np.float32)[..., 0]
ao = np.clip(ao * (0.6 * 255 / ao.mean()), 0, 255)
out = np.dstack([n[..., 0], n[..., 1], ao]).astype(np.uint8)
Image.fromarray(out).save(T + 'rock_cliff_nor_pack_2k.jpg', quality=90, subsampling=0)
print('ao mean', ao.mean() / 255, 'size', out.shape)
