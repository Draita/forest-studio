"""Live motion regression check: records the motion.js camera sequences headless (run.py --motion --no-pt) and compares motion.py's
metrics.json with the saved baseline, tools/live-audit/motion_baseline.json.
py tools/live-audit/motion_check.py [--update] [--dir <round dir>] [--scenes "Forest Path" "Hill Line" "Modern city"]
  A sequence regresses when it gains a FAIL flag the baseline did not have, or a number motion.py tests gets worse than the baseline by more
  than its tolerance (TOL: relative plus absolute slack; these runs vary a little frame to frame). A sequence the run lost (the harness
  sometimes drops the last frames) is reported, not failed. Exit code: the number of regressions (0 = no worse than the baseline).
  --update: record and save the result as the new baseline (after a change that is meant to move the numbers, checked by eye).
  --dir: compare an existing round (run.py --motion output) instead of recording one.
Needs the GPU and a browser for ~10 minutes: take a browser slot in agent_log.md first, and run it in the background."""
import argparse, json, os, subprocess, sys, tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
BASE = os.path.join(HERE, 'motion_baseline.json')
SCENES = ['Forest Path', 'Hill Line', 'Modern city']
# metric -> (relative, absolute) slack: worse = value > base * (1 + rel) + abs. settle counts frames
TOL = dict(shift=(0.25, 0.05), mad=(0.25, 0.1), pop=(0.3, 0.4), wobble=(0.3, 0.04), sharp=(0.15, 0.1), settle=(0.25, 4), warp=(0.2, 3))

a = argparse.ArgumentParser()
a.add_argument('--update', action='store_true')
a.add_argument('--dir')
a.add_argument('--scenes', nargs='*', default=SCENES)
a.add_argument('--port', type=int, default=8771)
o = a.parse_args()
d = o.dir
if not d:
    out = tempfile.mkdtemp(prefix='fs-motion-')
    subprocess.run([sys.executable, os.path.join(HERE, 'run.py'), 'check', *o.scenes, '--motion', '--no-pt', '--port', str(o.port), '--out', out], cwd=ROOT)
    d = os.path.join(out, 'check')
mp = os.path.join(d, 'metrics.json')
if not os.path.exists(mp):
    sys.exit(f'no metrics.json in {d}: the recording failed (see run.py output)')
cur = json.load(open(mp))
if o.update:
    json.dump(cur, open(BASE, 'w'), indent=1, sort_keys=True)
    print(f'baseline saved: {len(cur)} sequences -> {BASE}')
    sys.exit(0)
if not os.path.exists(BASE):
    sys.exit(f'no baseline yet: run with --update first ({BASE})')
base = json.load(open(BASE))
bad, notes = [], []
for name, b in sorted(base.items()):
    c = cur.get(name)
    if c is None:
        notes.append(f'{name:26s} missing from this run (lost frames?)')
        continue
    new = sorted(set(c['flags']) - set(b['flags']))
    worse = [f'{k} {b[k]:g} -> {c[k]:g}' for k, (rel, ab) in TOL.items() if k in b and k in c and c[k] > b[k] * (1 + rel) + ab]
    gone = sorted(set(b['flags']) - set(c['flags']))
    if new or worse:
        bad.append(f"{name:26s} REGRESSED {'new ' + ','.join(new) + '  ' if new else ''}{'  '.join(worse)}")
    elif gone:
        notes.append(f"{name:26s} better: {','.join(gone)} cleared")
for name in sorted(set(cur) - set(base)):
    notes.append(f'{name:26s} new sequence (not in the baseline)')
print('\n'.join(bad + notes) or 'all sequences as in the baseline')
print(f'{len(bad)} regression(s) against {os.path.relpath(BASE, ROOT)}  (round: {d})')
sys.exit(min(len(bad), 100))
