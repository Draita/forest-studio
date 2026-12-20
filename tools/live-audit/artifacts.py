"""Visual-bug detectors for Live recordings (run.py --motion writes them; motion.py scores the camera motion itself).
py tools/live-audit/artifacts.py <round dir> [--only EDGE,FIREFLY,...] [--json out.json]
Reads every <scene>_<seq>/ folder (f000.png ..., meta.json) and runs, where the sequence suits it:
  EDGE-FLICKER   still view (hold / micro): pixels on edges whose value jumps >= 4 levels frame to frame. The output dither moves
                 every pixel by up to ~2 levels, so a 4-level jump is real flicker; the rate on edges is compared with flat areas
  FLAT-NOISE     the same on flat areas: grain, dither or GI noise that moves while nothing moves
  HOTSPOT        connected regions of strong temporal std on a still view: where the flicker is (boxes in the heatmap)
  EDGE-CRAWL     slow pan, after undoing the global shift: residual on edges vs flat (aliasing / jitter crawling along edges)
  FIREFLY        isolated pixels far brighter than their 5x5 neighbourhood that are there in one frame and gone in the next
  DARK-SPECKLE   the same, dark (black holes, NaN-ish pixels, probe misses)
  BLACK          pure 0,0,0 pixels (NaN / inf written out as black)
  BLOTCH         16 px cells (the screen-probe grid) whose mean jumps while their neighbours stay: probe cells popping
  BANDING        contour steps in smooth gradients (sky, fog) the dither should hide
  HALO           over- / undershoot beside strong edges (sharpen ringing, TRAA clamp halos)
  BORDER         the outer 6 px band differs from the band inside it (screen-edge fade of SSR / SSGI / probes, TRAA edge clamp)
  BORDER-FLICKER the outer band flickers more than the frame
  CLIP           blown (>= 254 on all channels) or crushed (<= 1) area
  GHOST          stop: edge residual against the final settled frame still high 6 frames after the hand-over (trails)
  COLOR-POP      stop: the hand-over changes the mean colour (not only the luma) between the moving and the settled pipeline
  DISOCCLUSION   orbit: warp error concentrated on depth edges (smears and stale history behind moving silhouettes)
Writes <seq>_heat.png (still views: temporal std, hot regions boxed) and artifacts.txt (worst first); exit code = failing sequences."""
import argparse, glob, json, os, sys
import numpy as np
import cv2

a = argparse.ArgumentParser()
a.add_argument('dir')
a.add_argument('--only', default='')
a.add_argument('--json', default='')
o = a.parse_args()
ONLY = set(o.only.split(',')) if o.only else None
LIM = dict(edge_flip=0.012, flat_flip=0.004, hot_area=0.0015, crawl=2.2, firefly=30, speckle=60, black=40, blotch=3, band=0.03, halo=4.5, border=5.0,
           border_flk=1.8, clip=0.02, ghost=1.8, cpop=2.0, disocc=2.5)


def rd(p):
    return cv2.imread(p).astype(np.float32)


def lum(im):
    return im @ np.float32([0.114, 0.587, 0.299])  # BGR


def shift(im, dx, dy):
    return cv2.warpAffine(im, np.float32([[1, 0, dx], [0, 1, dy]]), (im.shape[1], im.shape[0]), flags=cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE)


def masks(L):
    """edge mask (Canny on the 3x3-mean, a px dilated), flat mask (low gradient, away from edges)"""
    b = cv2.blur(L, (3, 3))
    E = cv2.dilate(cv2.Canny(np.clip(b, 0, 255).astype(np.uint8), 18, 54), np.ones((3, 3), np.uint8)) > 0
    g = np.hypot(cv2.Sobel(b, cv2.CV_32F, 1, 0), cv2.Sobel(b, cv2.CV_32F, 0, 1))
    F = (g < 6) & ~cv2.dilate(E.astype(np.uint8), np.ones((9, 9), np.uint8)).astype(bool)
    return E, F


def transient(L, i, sign):
    """pixels standing out from their 5x5 median by a lot in frame i and not in frames i-1 / i+1: count of small clusters"""
    m = cv2.medianBlur(np.clip(L[i], 0, 255).astype(np.uint8), 5).astype(np.float32)
    s = (L[i] - m) * sign
    hit = s > (45 if sign > 0 else 40)
    for j in (i - 1, i + 1):
        if 0 <= j < len(L):
            hit &= (L[i] - L[j]) * sign > 25
    n, lab, st, _ = cv2.connectedComponentsWithStats(hit.astype(np.uint8), 8)
    return int(sum(1 for k in range(1, n) if st[k, cv2.CC_STAT_AREA] <= 12))


def banding(L):
    """share of smooth-gradient pixels whose neighbourhood is piecewise flat: the 9 px slope says the light changes, yet the pixels sit on flat
    plateaus (mean |L - 3x3 blur| < 0.12 levels) instead of dithering across the steps. Any orientation (the sky's zenith rings too);
    dither (~0.25), noise and texture fail the plateau test, so they don't count"""
    gs = cv2.GaussianBlur(L, (0, 0), 6)
    slope = np.hypot(cv2.Sobel(gs, cv2.CV_32F, 1, 0, ksize=1), cv2.Sobel(gs, cv2.CV_32F, 0, 1, ksize=1)) / 2
    smooth = (slope > 0.03) & (slope < 0.6) & (np.abs(cv2.Laplacian(gs, cv2.CV_32F)) < 0.3) & (L > 3) & (L < 252)
    flat = cv2.blur(np.abs(L - cv2.blur(L, (3, 3))), (9, 9)) < 0.12
    smooth &= cv2.dilate((cv2.Canny(np.clip(cv2.GaussianBlur(L, (0, 0), 1.2), 0, 255).astype(np.uint8), 20, 60) > 0).astype(np.uint8), np.ones((41, 41), np.uint8)) == 0  # not the blurred tail of a hard edge
    n = smooth.sum()
    return float((flat & smooth).sum() / n) if n > 2000 else 0.0


def halo(L, E=None):
    """95th percentile over-/undershoot (levels) beside strong edges that separate untextured sides: outside the 7x7 range of a softened copy.
    Edges in texture (foliage, bark) are skipped: there the range test reads the detail as ringing"""
    g = cv2.GaussianBlur(L, (0, 0), 1.6)
    k = np.ones((7, 7), np.uint8)
    hi, lo = cv2.dilate(g, k), cv2.erode(g, k)
    ring = np.maximum(L - hi, lo - L).clip(0)
    ed = (cv2.Canny(np.clip(g, 0, 255).astype(np.uint8), 40, 110) > 0).astype(np.uint8)
    strong = cv2.dilate(ed, np.ones((5, 5), np.uint8)) > 0
    away = (1 - cv2.dilate(ed, np.ones((11, 11), np.uint8))).astype(np.float32)
    det = np.abs(L - cv2.GaussianBlur(L, (0, 0), 1.0)) * away
    tex = cv2.blur(det, (21, 21)) / np.maximum(cv2.blur(away, (21, 21)), 0.05)
    m = strong & (tex < 1.2)
    return float(np.percentile(ring[m], 95)) if m.sum() > 300 else 0.0


def blotch(A, B):
    """16 px cells whose mean jumped > 6 levels while the 8 neighbours moved < 1.5 on average"""
    h, w = A.shape
    H, W = h // 16, w // 16
    d = (B[:H * 16, :W * 16] - A[:H * 16, :W * 16]).reshape(H, 16, W, 16).mean((1, 3))
    ad = np.abs(d)
    nb = (cv2.blur(ad, (3, 3), borderType=cv2.BORDER_REFLECT) * 9 - ad) / 8
    return np.argwhere((ad > 6) & (nb < 1.5))


def stats_still(F, LL, name, R):
    L = LL
    T = np.stack(L)
    E, Fm = masks(T.mean(0))
    D = np.abs(np.diff(T, axis=0))
    flip = D >= 4
    ef, ff = float(flip[:, E].mean()), float(flip[:, Fm].mean())
    sd = T.std(0)
    R['edge_flip'], R['flat_flip'], R['edge_std'], R['flat_std'] = ef, ff, float(sd[E].mean()), float(sd[Fm].mean())
    if ef > LIM['edge_flip']:
        R['flags'].append(f'EDGE-FLICKER {ef * 100:.2f}% of edge px/frame (flat {ff * 100:.2f}%)')
    if ff > LIM['flat_flip']:
        R['flags'].append(f'FLAT-NOISE {ff * 100:.2f}%')
    hot = (cv2.GaussianBlur(sd, (0, 0), 2) > 3.0).astype(np.uint8)
    n, lab, st, cen = cv2.connectedComponentsWithStats(hot, 8)
    boxes = sorted(((st[k, cv2.CC_STAT_AREA], tuple(st[k, :4])) for k in range(1, n) if st[k, cv2.CC_STAT_AREA] > 40), reverse=True)[:6]
    area = hot.mean()
    if area > LIM['hot_area']:
        R['flags'].append(f'HOTSPOT {area * 100:.2f}% area, biggest at x{boxes[0][1][0]} y{boxes[0][1][1]} {boxes[0][1][2]}x{boxes[0][1][3]}' if boxes else f'HOTSPOT {area * 100:.2f}%')
    # border band vs the band inside it: level and flicker
    b, w = 6, 24
    def band(x, o, s):
        return np.concatenate([x[o:o + s].ravel(), x[-o - s:x.shape[0] - o].ravel(), x[:, o:o + s].ravel(), x[:, -o - s:x.shape[1] - o].ravel()])
    M = T.mean(0)
    dl = float(band(M, 0, b).mean() - band(M, b, w).mean())
    fk = float(band(sd, 0, b).mean() / max(band(sd, b, w).mean(), 0.05))
    R['border'], R['border_flk'] = dl, fk
    if abs(dl) > LIM['border']:
        R['flags'].append(f'BORDER {dl:+.1f} levels at the screen edge')
    if fk > LIM['border_flk'] and band(sd, 0, b).mean() > 0.6:
        R['flags'].append(f'BORDER-FLICKER x{fk:.1f}')
    vis = cv2.applyColorMap(np.clip(sd * 25, 0, 255).astype(np.uint8), cv2.COLORMAP_INFERNO)
    vis = cv2.addWeighted(cv2.cvtColor(np.clip(M, 0, 255).astype(np.uint8), cv2.COLOR_GRAY2BGR), 0.35, vis, 0.65, 0)
    for _, (x, y, ww, hh) in boxes:
        cv2.rectangle(vis, (x - 2, y - 2), (x + ww + 2, y + hh + 2), (0, 255, 0), 1)
    cv2.putText(vis, f'{name} temporal std x25 (edge flips {ef * 100:.2f}%  flat {ff * 100:.2f}%)', (6, 18), cv2.FONT_HERSHEY_SIMPLEX, 0.5, (0, 255, 255), 1)
    cv2.imwrite(F + '_heat.png', vis)


rows, out = [], {}
fails = 0
for seq in sorted(d for d in glob.glob(os.path.join(o.dir, '*_*')) if os.path.isdir(d) and os.path.exists(os.path.join(d, 'meta.json'))):
    name = os.path.basename(seq)
    kind = name.rsplit('_', 1)[1]
    meta = json.load(open(os.path.join(seq, 'meta.json')))
    fr = sorted(glob.glob(os.path.join(seq, 'f*.png')))
    C = [rd(p) for p in fr]
    if len(C) < 3:
        continue
    C = [c if c.shape == C[0].shape else cv2.resize(c, C[0].shape[1::-1]) for c in C]
    L = [lum(c) for c in C]
    R = dict(flags=[])
    want = lambda k: ONLY is None or k in ONLY
    if kind in ('hold', 'micro'):
        stats_still(seq, L, name, R)
    if kind == 'slow':
        win = cv2.createHanningWindow(L[0].shape[::-1], cv2.CV_32F)
        E, Fm = masks(L[0])
        er, fl = [], []
        for t in range(len(L) - 1):
            (dx, dy), _ = cv2.phaseCorrelate(L[t], L[t + 1], win)
            d = np.abs(shift(L[t], dx, dy) - L[t + 1])
            e2, f2 = masks(L[t + 1])
            if e2[8:-8, 8:-8].sum() > 200 and f2[8:-8, 8:-8].sum() > 200:
                er.append(d[8:-8, 8:-8][e2[8:-8, 8:-8]].mean())
                fl.append(d[8:-8, 8:-8][f2[8:-8, 8:-8]].mean())
        R['crawl'] = float(np.mean(er) / max(np.mean(fl), 0.1)) if er else 0.0
        R['crawl_edge'] = float(np.mean(er)) if er else 0.0
        if R['crawl'] > LIM['crawl'] and R['crawl_edge'] > 3:
            R['flags'].append(f'EDGE-CRAWL edge residual {R["crawl_edge"]:.1f} = x{R["crawl"]:.1f} flat')
    # every sequence: transients, black pixels, probe-cell blotches, banding / halo / clip on its first and last frame
    ffc = [transient(L, i, +1) for i in range(1, len(L) - 1)]
    dsc = [transient(L, i, -1) for i in range(1, len(L) - 1)]
    R['firefly'], R['speckle'] = int(max(ffc)), int(max(dsc))
    if want('FIREFLY') and max(ffc) > LIM['firefly']:
        R['flags'].append(f'FIREFLY {max(ffc)} @f{1 + int(np.argmax(ffc)):03d}')
    if want('DARK-SPECKLE') and max(dsc) > LIM['speckle']:
        R['flags'].append(f'DARK-SPECKLE {max(dsc)} @f{1 + int(np.argmax(dsc)):03d}')
    blk = [int((c.max(2) <= 0.5).sum()) for c in C]
    R['black'] = max(blk)
    if want('BLACK') and max(blk) > LIM['black']:
        R['flags'].append(f'BLACK {max(blk)} px @f{int(np.argmax(blk)):03d}')
    if kind in ('hold', 'micro', 'stop'):
        bl = [(t, blotch(L[t], L[t + 1])) for t in range(len(L) - 1) if not (meta[t + 1]['moving'] != meta[t]['moving'] if t + 1 < len(meta) else False)]
        nb = [(t, len(b)) for t, b in bl if len(b)]
        R['blotch'] = max((n for _, n in nb), default=0)
        if want('BLOTCH') and R['blotch'] > LIM['blotch']:
            t, n = max(nb, key=lambda x: x[1])
            R['flags'].append(f'BLOTCH {n} probe cells popped @f{t + 1:03d} ({len(nb)} frames with any)')
    for tag, i in (('', 0), ('end', len(L) - 1)):
        if tag and kind not in ('stop',):
            continue
        E, _ = masks(L[i])
        bd, hl = banding(L[i]), halo(L[i], E)
        cl = float(((C[i] >= 254).all(2)).mean()), float(((C[i] <= 1).all(2)).mean())
        R['band' + tag], R['halo' + tag], R['clip' + tag] = bd, hl, cl
        if want('BANDING') and bd > LIM['band'] and not tag:
            R['flags'].append(f'BANDING {bd * 100:.1f}% of smooth px')
        if want('HALO') and hl > LIM['halo']:
            R['flags'].append(f'HALO{"(" + tag + ")" if tag else ""} p95 overshoot {hl:.1f}')
        if want('CLIP') and max(cl) > LIM['clip'] and not tag:
            R['flags'].append(f'CLIP blown {cl[0] * 100:.1f}% crushed {cl[1] * 100:.1f}%')
    if kind == 'stop':
        h0 = next((t for t in range(15, len(meta)) if not meta[t]['moving']), None)
        if h0 and h0 + 7 < len(L):
            win = cv2.createHanningWindow(L[0].shape[::-1], cv2.CV_32F)
            E, Fm = masks(L[-1])
            res = [np.abs(L[t] - L[-1]) for t in range(h0, len(L) - 1)]
            g = [float(r[E].mean() / max(r[Fm].mean(), 0.3)) for r in res]
            R['ghost'] = g[6] if len(g) > 6 else 0
            if want('GHOST') and R['ghost'] > LIM['ghost'] and res[6][E].mean() > 2:
                R['flags'].append(f'GHOST edges x{R["ghost"]:.1f} flat, {res[6][E].mean():.1f} levels 6 f after the hand-over')
            (dx, dy), _ = cv2.phaseCorrelate(L[h0 - 1], L[h0], win)
            cp = C[h0].mean((0, 1)) - shift(C[h0 - 1], dx, dy).mean((0, 1))
            R['cpop'] = [float(x) for x in cp[::-1]]
            chroma = float(np.abs(cp - cp.mean()).max())
            if want('COLOR-POP') and chroma > LIM['cpop']:
                R['flags'].append(f'COLOR-POP rgb {cp[2]:+.1f} {cp[1]:+.1f} {cp[0]:+.1f} at the hand-over f{h0:03d}')
    if kind == 'orbit':
        er = []
        for t in range(0, len(L) - 1, 4):
            fb = cv2.calcOpticalFlowFarneback(L[t + 1], L[t], None, 0.5, 4, 21, 3, 7, 1.5, 0)
            h, w = L[t].shape
            gx, gy = np.meshgrid(np.arange(w, dtype=np.float32), np.arange(h, dtype=np.float32))
            wa = cv2.remap(L[t], gx + fb[..., 0], gy + fb[..., 1], cv2.INTER_LINEAR, borderMode=cv2.BORDER_CONSTANT, borderValue=-1)
            d = np.abs(wa - L[t + 1])
            E, Fm = masks(L[t + 1])
            v = wa >= 0
            er.append(d[E & v].mean() / max(d[Fm & v].mean(), 0.3))
        R['disocc'] = float(np.mean(er))
        if want('DISOCCLUSION') and R['disocc'] > LIM['disocc']:
            R['flags'].append(f'DISOCCLUSION edge warp error x{R["disocc"]:.1f} flat')
    fails += bool(R['flags'])
    out[name] = R
    rows.append((len(R['flags']), f"{name:26s} {'FAIL ' + '; '.join(R['flags']) if R['flags'] else 'ok'}"))
rows.sort(key=lambda r: -r[0])
rep = '\n'.join(r[1] for r in rows) + f'\n{fails} failing sequence(s), {sum(len(r["flags"]) for r in out.values())} findings\n'
open(os.path.join(o.dir, 'artifacts.txt'), 'w').write(rep)
if o.json:
    json.dump(out, open(o.json, 'w'), indent=1)
print(rep)
sys.exit(min(fails, 100))
