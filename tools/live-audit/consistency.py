"""Temporal consistency of Live camera-move recordings (run.py --video).
py tools/live-audit/consistency.py <round dir> [--fps 30] [--no-mp4]
For every <scene>_<move>/ folder of frames:
  still   per-pixel flicker: temporal std of luma (0-255) over the held frames
  moving  warp error: frame t carried to t+1 by optical flow (Farneback), compared with frame t+1 where flow is forward/backward
          consistent (disocclusions are left out). What stays is shimmer, crawling edges, popping and ghosting, not motion.
Writes per sequence <seq>.mp4, <seq>_heat.png (where the error sits, over the mean frame) and <seq>_worst.png (the worst
64 px tiles: frame t+1 | frame t warped | error x4), plus report.txt with one line per sequence, worst first."""
import argparse, glob, os, subprocess
import numpy as np
import cv2

a = argparse.ArgumentParser()
a.add_argument('dir')
a.add_argument('--fps', type=int, default=30)
a.add_argument('--no-mp4', action='store_true')
o = a.parse_args()
T = 64  # tile size for the worst-tile crops


def luma(im):
    return cv2.cvtColor(im, cv2.COLOR_BGR2GRAY).astype(np.float32)


def flow(a, b):
    return cv2.calcOpticalFlowFarneback(a, b, None, 0.5, 4, 21, 3, 7, 1.5, 0)


def warp(im, fl):
    h, w = fl.shape[:2]
    gx, gy = np.meshgrid(np.arange(w, dtype=np.float32), np.arange(h, dtype=np.float32))
    return cv2.remap(im, gx + fl[..., 0], gy + fl[..., 1], cv2.INTER_LINEAR, borderMode=cv2.BORDER_CONSTANT, borderValue=np.nan)


def heat(err, base, path):
    e = np.clip(err / max(np.percentile(err, 99.5), 1e-3), 0, 1)
    c = cv2.applyColorMap((e * 255).astype(np.uint8), cv2.COLORMAP_INFERNO)
    g = cv2.cvtColor(cv2.cvtColor(base, cv2.COLOR_BGR2GRAY), cv2.COLOR_GRAY2BGR)
    cv2.imwrite(path, cv2.addWeighted(g, 0.45, c, 0.75, 0))


def tiles(err):
    h, w = err.shape
    e = err[: h // T * T, : w // T * T].reshape(h // T, T, w // T, T)
    return np.nan_to_num(e).mean(axis=(1, 3))


def mp4(seq, out):
    ff = __import__('imageio_ffmpeg').get_ffmpeg_exe()
    subprocess.run([ff, '-y', '-loglevel', 'error', '-framerate', str(o.fps), '-i', os.path.join(seq, 'f%03d.png'), '-c:v', 'libx264', '-crf', '16', '-pix_fmt', 'yuv420p', '-vf', 'pad=ceil(iw/2)*2:ceil(ih/2)*2', out], check=True)


rows = []
for seq in sorted(d for d in glob.glob(os.path.join(o.dir, '*_*')) if os.path.isdir(d)):
    fr = sorted(glob.glob(os.path.join(seq, 'f*.png')))
    if len(fr) < 3:
        continue
    name = os.path.basename(seq)
    ims = [cv2.imread(f) for f in fr]
    L = [luma(i) for i in ims]
    if not o.no_mp4:
        mp4(seq, seq + '.mp4')
    if name.endswith('_still'):
        s = np.stack(L[3:])
        s -= s.mean(axis=(1, 2), keepdims=True) - s.mean()  # global exposure drift is not flicker
        err = s.std(axis=0)
        rows.append((float(np.percentile(err, 99)), f'{name:28s} flicker  mean {err.mean():5.2f}  p99 {np.percentile(err, 99):6.2f}  >4: {100 * (err > 4).mean():5.2f}%'))
        heat(err, ims[len(ims) // 2], seq + '_heat.png')
        worst = [(tiles(err), len(ims) // 2, None)]
    else:
        acc = np.zeros_like(L[0])
        cnt = np.zeros_like(L[0])
        per = []
        worst = []
        for t in range(len(L) - 1):
            fb = flow(L[t + 1], L[t])  # where each pixel of t+1 was in t
            ff = flow(L[t], L[t + 1])
            back = warp(ff, fb)  # forward flow at the source point: fb + ff(x + fb) ~ 0 where both frames see the same surface
            ok = np.linalg.norm(fb + np.nan_to_num(back, nan=1e3), axis=2) < 0.5 + 0.05 * np.linalg.norm(fb, axis=2)
            w = warp(ims[t].astype(np.float32), fb)
            e = np.abs(cv2.cvtColor(np.nan_to_num(w).astype(np.uint8), cv2.COLOR_BGR2GRAY).astype(np.float32) - L[t + 1])
            e[~ok | np.isnan(w[..., 0])] = np.nan
            v = e[~np.isnan(e)]
            per.append((float(v.mean()) if v.size else 0.0, float(np.percentile(v, 99)) if v.size else 0.0, float((v > 12).mean()) if v.size else 0.0))
            acc += np.nan_to_num(e)
            cnt += ~np.isnan(e)
            worst.append((tiles(e), t + 1, w))
        err = acc / np.maximum(cnt, 1)
        P = np.array(per)
        rows.append((float(P[:, 1].mean()), f'{name:28s} warp-err mean {P[:, 0].mean():5.2f}  p99 {P[:, 1].mean():6.2f}  >12: {100 * P[:, 2].mean():5.2f}%  worst frame f{int(P[:, 1].argmax()) + 1:03d} p99 {P[:, 1].max():.1f}'))
        heat(err, ims[len(ims) // 2], seq + '_heat.png')
    # the 6 worst tiles over the whole sequence, one per frame at most
    cand = sorted(((tl[i, j], t, i, j, w) for tl, t, w in worst for i, j in [np.unravel_index(tl.argmax(), tl.shape)]), key=lambda x: -x[0])[:6]
    strip = []
    for sc, t, i, j, w in cand:
        y, x = i * T, j * T
        cur = ims[t][y:y + T, x:x + T]
        prv = np.nan_to_num(w[y:y + T, x:x + T]).astype(np.uint8) if w is not None else ims[t - 1][y:y + T, x:x + T]
        d = np.clip(np.abs(cur.astype(np.int16) - prv.astype(np.int16)) * 4, 0, 255).astype(np.uint8)
        tile = cv2.resize(np.hstack([cur, prv, d]), None, fx=3, fy=3, interpolation=cv2.INTER_NEAREST)
        cv2.putText(tile, f'f{t:03d} x{x} y{y} {sc:.1f}', (4, 18), cv2.FONT_HERSHEY_SIMPLEX, 0.5, (0, 255, 255), 1)
        strip.append(tile)
    if strip:
        cv2.imwrite(seq + '_worst.png', np.vstack(strip))
rows.sort(key=lambda r: -r[0])
rep = '\n'.join(r[1] for r in rows)
open(os.path.join(o.dir, 'report.txt'), 'w').write(rep + '\n')
print(rep)
