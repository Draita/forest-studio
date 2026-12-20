"""Which Live pass causes a visual bug: records the same motion sequences once per variant (one pass off or one knob changed), then scores each
with artifacts.py and prints the metrics side by side. A bug that drops when a pass is off belongs to that pass.
py tools/live-audit/passes.py <round> [scene ...] [--moves hold,micro] [--vars base,sharp0,...] [--out shots/bisect] [--score-only]
Variants (each starts from the defaults, so one does not leak into the next):"""
import argparse, json, os, subprocess, sys

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
RESET = "const D=fs.lqDbg();D.LQB.value=0;D.LQT.sharp.value=0.1;D.LQT.dzT.value=0;D.LQTA.sub=true;D.LQTA.maxV=128;D.FXT.sky=1;D.LQT.fxK.value=1;D.LQD.t.value=1;"
LQ = lambda k, v='false': f"fs.S().render.lq.{k}={v};"
VARS = {
    'base': '',
    'sharp0': 'D.LQT.sharp.value=0;',  # no sharpen after TRAA
    'dzFrame': 'D.LQT.dzT.value=1;',  # output dither changing every frame (the old default)
    'alphaSpread': 'D.LQB.value=0.25;',  # near cards with the old per-frame threshold spread
    'nosub': 'D.LQTA.sub=false;',  # TRAA without subpixel correction
    'nossgi': LQ('ssgi'),
    'nogi': LQ('gi'),
    'nofroxel': LQ('froxel'),
    'nofogblur': LQ('fogblur'),
    'nodof': LQ('dof'),
    'nobloom': LQ('bloom'),
    'nossr': LQ('ssr'),
    'nocontact': LQ('contact'),
    'farStatic': 'D.LQD.t.value=0;',  # far cards: fixed threshold pattern
    'nofroxelFS': LQ('froxel') + 'D.LQD.t.value=0;',  # no froxel fog (thin-fog look) + fixed far pattern
    'skyF0': 'D.FXT.sky=0;',  # sky pixels not fogged by the froxel grid
    'fxK0': 'D.LQT.fxK.value=0;',  # froxel in-scatter off, the editor haze only
}
__doc__ += '\n' + '\n'.join(f'  {k:11s} {v or "(defaults)"}' for k, v in VARS.items())
KEYS = ['edge_flip', 'flat_flip', 'edge_std', 'flat_std', 'crawl_edge', 'halo', 'band', 'blotch', 'firefly', 'speckle', 'ghost', 'disocc']

a = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
a.add_argument('round')
a.add_argument('scenes', nargs='*', default=['Forest Path'])
a.add_argument('--moves', default='hold,micro')
a.add_argument('--vars', default=','.join(VARS))
a.add_argument('--out', default=os.path.join(ROOT, 'shots', 'bisect'))
a.add_argument('--score-only', action='store_true', help='only score an earlier recording')
a.add_argument('--capw', default='0', help='frame width (0 = canvas size, so single-pixel flicker is kept)')
o = a.parse_args()
V = o.vars.split(',')
rd = os.path.join(o.out, o.round)
if not o.score_only:
    var = [f"{v}={RESET}{VARS[v]}fs.lqReset();" for v in V]
    cmd = [sys.executable, os.path.join(ROOT, 'tools', 'live-audit', 'run.py'), o.round, *o.scenes, '--motion', '--moves', o.moves, '--out', o.out, '--settle', '60', '--capw', o.capw]
    for x in var:
        cmd += ['--var', x]
    subprocess.run(cmd)
res = {}
for v in V:
    d = os.path.join(rd, v)
    j = os.path.join(d, 'art.json')
    subprocess.run([sys.executable, os.path.join(ROOT, 'tools', 'live-audit', 'artifacts.py'), d, '--json', j], capture_output=True)
    if os.path.exists(j):
        res[v] = json.load(open(j))
seqs = sorted({s for r in res.values() for s in r})
lines = []
for s in seqs:
    ks = [k for k in KEYS if any(isinstance(res[v].get(s, {}).get(k), (int, float)) for v in res)]
    lines.append(f'\n{s}\n  {"variant":11s}' + ''.join(f'{k:>11s}' for k in ks))
    for v in res:
        r = res[v].get(s, {})
        lines.append(f'  {v:11s}' + ''.join(f'{r.get(k, float("nan")):11.4f}' if isinstance(r.get(k), float) else f'{r.get(k, "-"):>11}' for k in ks))
rep = '\n'.join(lines)
open(os.path.join(rd, 'passes.txt'), 'w').write(rep)
print(rep)
