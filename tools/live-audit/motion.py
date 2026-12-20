"""Scores Live camera-motion recordings (run.py --motion): whole-image shifts, flicker, pops, blank frames, hand-over trouble.
py tools/live-audit/motion.py <round dir> [--strict]
Per <scene>_<seq>/ folder (motion.js writes frames + meta.json), per frame pair t -> t+1:
  shift   global translation by phase correlation (px at 960 wide). Still views must not shift; a slow orbit must glide evenly.
  mad     mean |luma t+1 - luma t| (0-255) after undoing that shift: flicker, shimmer, crawling, popping.
  pop     change of mean luma; blank: a frame with almost no contrast.
  sharp   Laplacian variance ratio t+1 / t: the moving pipeline's softness and the jump back when it stops.
Writes per sequence <seq>_pairs.csv and <seq>_worst.png (frame t | frame t+1 | |diff| x4 for the worst pair) and report.txt,
worst first, and metrics.json (per sequence: its FAIL flag names and the numbers they test, for motion_check.py's baseline).
Each line ends with FAIL flags; the exit code is the number of failing sequences (0 = clean)."""
import argparse, glob, json, os, sys
import numpy as np
import cv2

a = argparse.ArgumentParser()
a.add_argument('dir')
a.add_argument('--strict', action='store_true', help='tighter limits')
o = a.parse_args()
K = 0.6 if o.strict else 1.0
LIM = dict(shift=0.15 * K, wobble=0.12 * K, mad_still=0.45 * K, mad_move=1.6 * K, pop=1.2 * K, sharp=1.35, settle=12, warp=9.0 * K)


def luma(p):
    return cv2.cvtColor(cv2.imread(p), cv2.COLOR_BGR2GRAY).astype(np.float32)


def phase(a, b, win):
    (dx, dy), r = cv2.phaseCorrelate(a, b, win)
    return dx, dy, r


def shifted(im, dx, dy):
    M = np.float32([[1, 0, dx], [0, 1, dy]])
    return cv2.warpAffine(im, M, (im.shape[1], im.shape[0]), flags=cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE)


def sharp(im):
    return float(cv2.Laplacian(im, cv2.CV_32F).var())


def flow_err(a, b):
    """warp error of b against a carried by optical flow (forward/backward consistent pixels only), p99"""
    fb = cv2.calcOpticalFlowFarneback(b, a, None, 0.5, 4, 21, 3, 7, 1.5, 0)
    h, w = a.shape
    gx, gy = np.meshgrid(np.arange(w, dtype=np.float32), np.arange(h, dtype=np.float32))
    wa = cv2.remap(a, gx + fb[..., 0], gy + fb[..., 1], cv2.INTER_LINEAR, borderMode=cv2.BORDER_CONSTANT, borderValue=-1)
    e = np.abs(wa - b)[(wa >= 0)]
    return float(np.percentile(e, 99)) if e.size else 0.0


rows = []
fails = 0
MJ = {}  # metrics.json
HOLD = {}  # scene -> mean mad of its settled still view: the floor a stop settles back to
for hp in glob.glob(os.path.join(o.dir, '*_hold')):
    hl = [luma(p) for p in sorted(glob.glob(os.path.join(hp, 'f*.png')))]
    if len(hl) > 2:
        HOLD[os.path.basename(hp)[:-5]] = float(np.mean([np.abs(hl[i + 1] - hl[i]).mean() for i in range(len(hl) - 1)]))
for seq in sorted(d for d in glob.glob(os.path.join(o.dir, '*_*')) if os.path.isdir(d) and os.path.exists(os.path.join(d, 'meta.json'))):
    name = os.path.basename(seq)
    kind = name.rsplit('_', 1)[1]
    meta = json.load(open(os.path.join(seq, 'meta.json')))
    fr = sorted(glob.glob(os.path.join(seq, 'f*.png')))
    L = [luma(p) for p in fr]
    if len(L) < 3:
        continue
    L = [l if l.shape == L[0].shape else cv2.resize(l, L[0].shape[::-1], interpolation=cv2.INTER_LINEAR) for l in L]  # half-res frames round to another height
    h, w = L[0].shape
    m = 8  # border crop after the shift
    win = cv2.createHanningWindow((w, h), cv2.CV_32F)
    P = []
    for t in range(len(L) - 1):
        dx, dy, r = phase(L[t], L[t + 1], win)
        al = shifted(L[t], dx, dy)
        d = np.abs(al - L[t + 1])[m:-m, m:-m]
        P.append(dict(t=t, dx=dx, dy=dy, resp=r, mad=float(d.mean()), p99=float(np.percentile(d, 99)), pop=float(L[t + 1].mean() - L[t].mean()),
                      sharp=sharp(L[t + 1]) / max(sharp(L[t]), 1e-3), mv=int(meta[t + 1]['moving']) if t + 1 < len(meta) else -1,
                      pr=meta[t + 1]['pr'] if t + 1 < len(meta) else 0, ms=meta[t + 1]['ms'] if t + 1 < len(meta) else 0))
    with open(seq + '_pairs.csv', 'w') as f:
        f.write('t,dx,dy,resp,mad,p99,pop,sharp,moving,pr,ms\n')
        for p in P:
            f.write(f"{p['t']},{p['dx']:.3f},{p['dy']:.3f},{p['resp']:.3f},{p['mad']:.3f},{p['p99']:.2f},{p['pop']:.3f},{p['sharp']:.3f},{p['mv']},{p['pr']},{p['ms']}\n")
    S = np.hypot([p['dx'] for p in P], [p['dy'] for p in P])
    MAD = np.array([p['mad'] for p in P])
    POP = np.abs([p['pop'] for p in P])
    SH = np.array([p['sharp'] for p in P])
    flags = []
    blank = [i for i, l in enumerate(L) if l.std() < 2]
    if blank:
        flags.append(f'BLANK f{blank[0]:03d}')
    info = ''
    mj = {}
    if kind in ('hold', 'micro'):
        if S.max() > LIM['shift']:
            flags.append(f'SHIFT {S.max():.2f}px')
        if MAD.mean() > (LIM['mad_still'] if kind == 'hold' else max(LIM['mad_still'], 1.25 * HOLD.get(name[:-6], 0))):
            flags.append(f'FLICKER mad {MAD.mean():.2f}')
        if POP.max() > LIM['pop']:
            flags.append(f'POP {POP.max():.1f}')
        info = f'shift max {S.max():.2f}px  mad mean {MAD.mean():.2f} max {MAD.max():.2f}  pop {POP.max():.2f}'
        mj = dict(shift=S.max(), mad=MAD.mean(), pop=POP.max())
    elif kind == 'slow':
        dx = np.array([p['dx'] for p in P])
        dy = np.array([p['dy'] for p in P])
        jit = float(np.hypot(np.diff(dx), np.diff(dy)).std() + np.abs(np.diff(dx)).mean() / 2)
        if jit > LIM['wobble']:
            flags.append(f'WOBBLE {jit:.2f}px')
        if MAD.mean() > LIM['mad_still'] * 2:
            flags.append(f'SHIMMER mad {MAD.mean():.2f}')
        if POP.max() > LIM['pop']:
            flags.append(f'POP {POP.max():.1f}')
        info = f'dx mean {dx.mean():.2f} std {dx.std():.2f}  step jitter {jit:.2f}px  mad {MAD.mean():.2f}  sharp min {SH.min():.2f}'
        mj = dict(wobble=jit, mad=MAD.mean(), pop=POP.max())
    elif kind == 'stop':
        s = 15  # pose stops changing after step 15: pairs from t=15 on are a still camera
        post = P[s:]
        ps = np.hypot([p['dx'] for p in post], [p['dy'] for p in post])
        pm = np.array([p['mad'] for p in post])
        pp = np.abs([p['pop'] for p in post])
        handover = next((i for i, p in enumerate(post) if p['mv'] == 0), None)
        floor = max(LIM['mad_still'], 1.25 * HOLD.get(name[:-5], 0))
        settle = next((i for i in range(len(pm)) if pm[i:].max() < floor), len(pm))
        if ps.max() > LIM['shift']:
            flags.append(f'SHIFT {ps.max():.2f}px @f{s + int(ps.argmax()) + 1:03d}')
        if pp.max() > LIM['pop']:
            flags.append(f'POP {pp.max():.1f} @f{s + int(pp.argmax()) + 1:03d}')
        sj = np.array([p['sharp'] for p in post])
        if sj.max() > LIM['sharp']:
            flags.append(f'SHARPEN-POP x{sj.max():.2f} @f{s + int(sj.argmax()) + 1:03d}')
        if settle > LIM['settle']:
            flags.append(f'SLOW-SETTLE {settle}f')
        mj = dict(shift=ps.max(), pop=pp.max(), sharp=sj.max(), settle=settle)
        info = f'hand-over f{s + (handover or 0) + 1:03d}  post shift max {ps.max():.2f}px  pop {pp.max():.2f}  sharp jump {sj.max():.2f}  settle {settle}f  mad after {pm[-10:].mean():.2f}'
    elif kind == 'orbit':
        we = np.array([flow_err(L[t], L[t + 1]) for t in range(0, len(L) - 1, 3)])
        if we.mean() > LIM['warp']:
            flags.append(f'CRAWL warp p99 {we.mean():.1f}')
        if POP.max() > LIM['pop'] * 2:
            flags.append(f'POP {POP.max():.1f}')
        info = f'warp p99 {we.mean():.1f} max {we.max():.1f}  pop {POP.max():.2f}  sharp min {SH.min():.2f}'
        mj = dict(warp=we.mean(), pop=POP.max())
    mvn = sum(1 for x in meta if x['moving'])
    ms = np.median([x['ms'] for x in meta[1:]]) if len(meta) > 1 else 0
    # the worst pair: t | t+1 | |diff| x4
    t = int(np.argmax(MAD if kind != 'slow' else MAD + S))
    im = [cv2.resize(cv2.imread(fr[i]), L[0].shape[::-1]) for i in (t, t + 1)]
    d = np.clip(np.abs(im[1].astype(np.int16) - shifted(im[0].astype(np.float32), P[t]['dx'], P[t]['dy']).astype(np.int16)) * 4, 0, 255).astype(np.uint8)
    strip = cv2.resize(np.hstack([im[0], im[1], d]), None, fx=0.5, fy=0.5, interpolation=cv2.INTER_AREA)
    cv2.putText(strip, f'{name} f{t:03d}->f{t + 1:03d} shift {S[t]:.2f}px mad {MAD[t]:.2f}', (6, 18), cv2.FONT_HERSHEY_SIMPLEX, 0.5, (0, 255, 255), 1)
    cv2.imwrite(seq + '_worst.png', strip)
    fails += bool(flags)
    MJ[name] = dict(kind=kind, flags=sorted({f.split()[0] for f in flags}), frames=len(L), **{k: round(float(v), 3) for k, v in mj.items()})
    sev = len(flags) * 100 + MAD.mean() + S.max() * 10
    rows.append((sev, f"{name:26s} {'FAIL ' + ', '.join(flags) if flags else 'ok':40s} | {info} | moving {mvn}/{len(meta)} frames, {ms:.0f} ms/frame"))
rows.sort(key=lambda r: -r[0])
rep = '\n'.join(r[1] for r in rows) + f'\n{fails} failing sequence(s)\n'
open(os.path.join(o.dir, 'report.txt'), 'w').write(rep)
json.dump(MJ, open(os.path.join(o.dir, 'metrics.json'), 'w'), indent=1, sort_keys=True)
print(rep)
sys.exit(min(fails, 100))
