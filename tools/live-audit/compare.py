"""Before / after table of two artifacts.py runs: every metric of every sequence both rounds share, with the change and the
findings that appeared or went away.
py tools/live-audit/compare.py <before.json> <after.json> [--min 10]   (artifacts.py <dir> --json <file> writes them)
--min: hide rows whose metric moved less than this many percent. Lower is better for every metric."""
import json, sys


def flat(R, pre=''):
    for k, v in R.items():
        if k == 'flags':
            continue
        if isinstance(v, (int, float)) and not isinstance(v, bool):
            yield pre + k, float(v)
        elif isinstance(v, list) and v and all(isinstance(x, (int, float)) for x in v):
            yield pre + k, float(max(abs(x) for x in v))
        elif isinstance(v, dict):
            yield from flat(v, pre + k + '.')


def kind(f):
    return f.split(' ')[0]


def main():
    av = sys.argv[1:]
    args = [a for i, a in enumerate(av) if not a.startswith('--') and (i == 0 or av[i - 1] != '--min')]
    if len(args) != 2:
        sys.exit(__doc__)
    mn = float(sys.argv[sys.argv.index('--min') + 1]) if '--min' in sys.argv else 10.0
    A, B = (json.load(open(p)) for p in args)
    better = worse = 0
    for seq in sorted(set(A) & set(B)):
        a, b = dict(flat(A[seq])), dict(flat(B[seq]))
        rows = []
        for k in sorted(set(a) & set(b)):
            x, y = a[k], b[k]
            if max(abs(x), abs(y)) < 1e-6:
                continue
            pc = (y - x) / max(abs(x), 1e-6) * 100
            if abs(pc) >= mn:
                rows.append(f'    {k:14s} {x:10.4f} -> {y:10.4f}  {pc:+6.0f}%')
                better += pc < 0
                worse += pc > 0
        fa, fb = {kind(f) for f in A[seq].get('flags', [])}, {kind(f) for f in B[seq].get('flags', [])}
        gone, new = sorted(fa - fb), sorted(fb - fa)
        if rows or gone or new:
            print(seq + (f'   fixed: {", ".join(gone)}' if gone else '') + (f'   NEW: {", ".join(new)}' if new else ''))
            print('\n'.join(rows))
    fa = sum(len(A[s].get('flags', [])) for s in A)
    fb = sum(len(B[s].get('flags', [])) for s in B)
    print(f'\nfindings {fa} -> {fb}; metrics better {better}, worse {worse} (moved >= {mn:.0f}%)')


if __name__ == '__main__':
    main()
