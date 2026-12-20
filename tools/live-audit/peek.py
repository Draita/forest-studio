"""Look at a finding: frames around t of a recorded sequence, cropped and zoomed, with the frame-to-frame |diff| amplified.
py tools/live-audit/peek.py <seq dir> <t> [--box x,y,w,h] [--n 3] [--zoom 3] [--gain 6] [--out file.png]
The box is in the saved frame's pixels (artifacts.py prints hot-spot boxes the same way). Rows: the frames t-n/2 .. t+n/2, then the diffs."""
import argparse, glob, os
import numpy as np
import cv2

a = argparse.ArgumentParser()
a.add_argument('seq')
a.add_argument('t', type=int)
a.add_argument('--box', default='')
a.add_argument('--n', type=int, default=3)
a.add_argument('--zoom', type=float, default=3)
a.add_argument('--gain', type=float, default=6)
a.add_argument('--out', default='')
o = a.parse_args()
fr = sorted(glob.glob(os.path.join(o.seq, 'f*.png')))
ts = [min(max(0, o.t - o.n // 2 + i), len(fr) - 1) for i in range(o.n)]
im = [cv2.imread(fr[t]) for t in ts]
im = [x if x.shape == im[0].shape else cv2.resize(x, im[0].shape[1::-1]) for x in im]
if o.box:
    x, y, w, h = map(int, o.box.split(','))
    im = [m[y:y + h, x:x + w] for m in im]
Z = lambda m: cv2.resize(m, None, fx=o.zoom, fy=o.zoom, interpolation=cv2.INTER_NEAREST)
top = np.hstack([Z(m) for m in im])
df = [np.clip(np.abs(im[i + 1].astype(np.int16) - im[i].astype(np.int16)) * o.gain, 0, 255).astype(np.uint8) for i in range(len(im) - 1)]
bot = np.hstack([Z(d) for d in df] + [np.zeros_like(Z(im[0]))])
out = np.vstack([top, bot])
for i, t in enumerate(ts):
    cv2.putText(out, f'f{t:03d}', (6 + i * top.shape[1] // len(ts), 18), cv2.FONT_HERSHEY_SIMPLEX, 0.55, (0, 255, 255), 1)
p = o.out or os.path.join(o.seq + f'_peek_f{o.t:03d}.png')
cv2.imwrite(p, out)
print(p)
