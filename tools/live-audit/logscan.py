"""Count the distinct errors and warnings in a run.py log: WebGPU validation errors, uncaught errors, console warnings.
py tools/live-audit/logscan.py <log> [<log> ...] [--all]
Each message is normalised (numbers, hashes, ?t= cache busters and labels in quotes become #) and counted, so 600 copies of one
validation error print as one line. --all also lists vite's pre-transform noise ("Failed to load url /vendor/gpt/...": the dev server
leaves the importmap's gpt/ imports to the browser, which loads them fine)."""
import re, sys
from collections import Counter

NOISE = re.compile(r'Pre-transform error|hmr update|page reload|\[vite\] connected|connecting\.\.\.')
KIND = [('gpu', re.compile(r'GPUValidationError|validation|WGSL|Invalid (ShaderModule|ComputePipeline|RenderPipeline|BindGroup|CommandBuffer)|Destroyed texture', re.I)),
        ('error', re.compile(r'\b(Error|error|Unhandled|Uncaught|TypeError|ReferenceError)\b')),
        ('warn', re.compile(r'warn|THREE\.', re.I))]
ESC = re.compile(r'\x1b\[[0-9;]*m')


def norm(l):
    l = ESC.sub('', l).strip()
    l = re.sub(r'^\d\d:\d\d:\d\d\s*', '', l)
    l = re.sub(r'\?t=\d+', '', l)
    l = re.sub(r'"[^"]{0,80}"', '"#"', l)
    l = re.sub(r"'[^']{0,80}'", "'#'", l)
    l = re.sub(r'\b0x[0-9a-f]+\b|\b\d+(\.\d+)?\b', '#', l)
    return l[:220]


def scan(path, show_all=False):
    c = {k: Counter() for k, _ in KIND}
    noise = 0
    for l in open(path, encoding='utf-8', errors='replace'):
        if NOISE.search(l):
            noise += 1
            if not show_all:
                continue
        for k, rx in KIND:
            if rx.search(l):
                c[k][norm(l)] += 1
                break
    print(f'== {path}  (vite pre-transform/hmr noise: {noise} lines)')
    for k, _ in KIND:
        if c[k]:
            print(f'  {k}: {sum(c[k].values())} lines, {len(c[k])} distinct')
            for m, n in c[k].most_common(12):
                print(f'    {n:6d}x  {m}')
    return c


if __name__ == '__main__':
    args = [a for a in sys.argv[1:] if not a.startswith('--')]
    if not args:
        sys.exit(__doc__)
    for p in args:
        scan(p, '--all' in sys.argv)
