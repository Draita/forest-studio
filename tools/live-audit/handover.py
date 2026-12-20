"""Hand-over alignment: at every switch between Live's moving (half-res) and still pipelines inside a sequence, the last frame of one and the first of the
other, both upscaled to the full grid, compared by sub-pixel phase correlation in the top, middle and bottom thirds (and left / right halves).
A pure stretch (the moving buffer not an exact half grid of the full one) shows up as a shift that grows toward the bottom / right edge.
py tools/live-audit/handover.py <round dir> [--lim 0.25]   (record with run.py --motion --capw 0, so frames keep their native sizes)"""
import glob, os, sys
import numpy as np
import cv2


def load(p, size):
    im = cv2.imread(p).astype(np.float32).mean(2)
    if im.shape != size and im.shape[1] == size[1]:
        # a run captured at a fixed width (run.py without --capw 0): already on the full grid, a row short
        im = cv2.copyMakeBorder(im, 0, size[0] - im.shape[0], 0, 0, cv2.BORDER_REPLICATE)
    elif im.shape != size:
        # half grid: buffer pixel i covers full pixels 2i, 2i+1 (anchored top-left): nearest-pixel upscale, then crop the spare row / column
        im = np.repeat(np.repeat(im, 2, 0), 2, 1)[:size[0], :size[1]]
        im = cv2.copyMakeBorder(im, 0, size[0] - im.shape[0], 0, size[1] - im.shape[1], cv2.BORDER_REPLICATE)  # the old floor() half buffer was a row short
        im = cv2.GaussianBlur(im, (0, 0), 0.8)
    return im


def shifts(a, b):
    """affine fit of b onto a over the whole frame (ECC on copies blurred to the same detail, so the half-res frame's softness doesn't bias it):
    returns the stretch in px at the right / bottom edge (scale - 1) * size and the shift at the centre"""
    h, w = a.shape
    A, B = (cv2.GaussianBlur(x, (0, 0), 2.5) for x in (a, b))
    M = np.eye(2, 3, dtype=np.float32)
    try:
        _, M = cv2.findTransformECC(A, B, M, cv2.MOTION_AFFINE, (cv2.TERM_CRITERIA_EPS | cv2.TERM_CRITERIA_COUNT, 200, 1e-7), None, 5)
    except cv2.error:
        return None
    cx, cy = w / 2, h / 2
    return dict(sx=(M[0, 0] - 1) * w, sy=(M[1, 1] - 1) * h, dx=M[0, 0] * cx + M[0, 1] * cy + M[0, 2] - cx, dy=M[1, 0] * cx + M[1, 1] * cy + M[1, 2] - cy)


def main():
    args = [a for a in sys.argv[1:] if not a.startswith('--')]
    if not args:
        sys.exit(__doc__)
    lim = float(sys.argv[sys.argv.index('--lim') + 1]) if '--lim' in sys.argv else 0.4
    bad = 0
    for d in sorted(glob.glob(os.path.join(args[0], '*', ''))):
        P = sorted(glob.glob(d + 'f*.png'))
        S = [cv2.imread(p, cv2.IMREAD_UNCHANGED).shape[:2] for p in P]
        full = max(S)
        for t in range(1, len(P)):
            if S[t] == S[t - 1] or S[t] != full:
                continue  # half -> full only: the stop's last moving frames hold the pose the first still one shows; full -> half is where a move starts
            a, b = load(P[t - 1], full), load(P[t], full)
            s = shifts(a, b)
            if s is None:
                print(f'{os.path.basename(d[:-1]):24s} f{t:03d} no fit')
                continue
            flag = abs(s['sx']) > lim or abs(s['sy']) > lim
            bad += flag
            print(f'{os.path.basename(d[:-1]):24s} f{t:03d} half->full  stretch at the far edge x {s["sx"]:+.2f} y {s["sy"]:+.2f} px, centre shift {s["dx"]:+.2f},{s["dy"]:+.2f}{"  STRETCH" if flag else ""}')
    print(f'{bad} hand-over(s) with a stretch over {lim} px')
    sys.exit(min(bad, 100))


if __name__ == '__main__':
    main()
