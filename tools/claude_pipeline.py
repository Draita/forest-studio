"""Run local patch checks, start a lean Claude session, or compare token usage."""

import argparse
import json
from pathlib import Path
import shutil
import subprocess
import sys


ROOT = Path(__file__).resolve().parents[1]
TOKEN_FIELDS = (
    "input_tokens",
    "cache_creation_input_tokens",
    "cache_read_input_tokens",
    "output_tokens",
)


def run_render(args=()):
    # anything but `scene`: plain shapes on the CPU, no browser. `render scene ...` (hidden Edge + GPU guard) is switched off in scene.mjs unless FS_EDGE_RENDER=1
    tool = ["tools/live-audit/scene.mjs", *args[1:]] if args and args[0] == "scene" else ["tools/render.mjs", *args]
    return subprocess.run(["node", *tool], cwd=ROOT).returncode


def run_local(patch, motion=False, render=False):
    if patch:
        subprocess.run(["git", "apply", "--", str(patch.resolve())], cwd=ROOT, check=True)
    for args in (["git", "diff", "--check"], ["git", "diff", "--cached", "--check"]):
        subprocess.run(args, cwd=ROOT, check=True)
    undef = subprocess.run(["node", "tools/undef-check.mjs"], cwd=ROOT, capture_output=True, text=True, encoding="utf-8", errors="replace")
    if undef.returncode:
        print(undef.stdout, end="", file=sys.stderr)
        print(undef.stderr, end="", file=sys.stderr)
        return undef.returncode
    build = subprocess.run(
        ["node", "node_modules/vite/bin/vite.js", "build"],
        cwd=ROOT,
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
    )
    if build.returncode:
        print(build.stdout, end="", file=sys.stderr)
        print(build.stderr, end="", file=sys.stderr)
        return build.returncode
    if render and run_render():
        print("Shape render failed.", file=sys.stderr)
        return 1
    graph = subprocess.run(["node", "tools/graph-check.mjs"], cwd=ROOT, capture_output=True, text=True, encoding="utf-8", errors="replace")
    if graph.returncode:
        print(graph.stdout, end="", file=sys.stderr)
        print(graph.stderr, end="", file=sys.stderr)
        return graph.returncode
    print("Diff checks, undef-check, build and graph-check passed (L1 scene golden, L4 round-trip, L5 perf included; skip with graph-check --no-l1/--no-l4/--no-l5). Model tokens used: 0.")
    print("Browser steps, not run here: L6 py tools/audit/shot.py --graph r1 && node tools/audit/graph-render-diff.mjs r1 ; L9 tools/audit/graph-ui.js in #dev (see its header)" + ("." if motion else " ; Live motion: claude_pipeline.py local --motion."))
    if build.stderr.strip():
        print(build.stderr, end="", file=sys.stderr)
    if motion:
        # Live camera-motion regression against tools/live-audit/motion_baseline.json: headless Edge on the GPU, ~10 min (take a browser slot first)
        check = subprocess.run([sys.executable, "tools/live-audit/motion_check.py"], cwd=ROOT)
        if check.returncode:
            print(f"Live motion check: {check.returncode} regression(s) against the baseline.", file=sys.stderr)
            return check.returncode
        print("Live motion check passed (no sequence worse than tools/live-audit/motion_baseline.json).")
    return 0


def run_claude():
    claude = shutil.which("claude")
    if not claude:
        raise FileNotFoundError("Claude Code CLI is missing from PATH.")
    return subprocess.run(
        [
            claude,
            "--effort", "low",
            "--strict-mcp-config",
            "--tools", "Read,Edit,Write,Glob,Grep,Bash,PowerShell",
        ],
        cwd=ROOT,
        check=False,
    ).returncode


def session_tokens(transcript):
    subagents = transcript.with_suffix("") / "subagents"
    requests = {}
    for path in [transcript, *sorted(subagents.glob("*.jsonl"))]:
        with path.open(encoding="utf-8-sig") as file:
            for line in file:
                if not line.strip():
                    continue
                entry = json.loads(line)
                message = entry.get("message", {})
                if entry.get("type") != "assistant" or message.get("model") == "<synthetic>":
                    continue
                if message.get("id") and message.get("usage"):
                    requests[message["id"]] = sum(message["usage"].get(key, 0) for key in TOKEN_FIELDS)
    total = sum(requests.values())
    if total <= 0:
        raise ValueError(f"No metered requests in {transcript}")
    return total


def compare(baseline, candidate):
    original = session_tokens(baseline)
    current = session_tokens(candidate)
    budget = original // 100
    print(f"Baseline: {original:,} tokens")
    print(f"Candidate: {current:,} tokens")
    print(f"100x budget: {budget:,} tokens")
    print(f"Measured reduction: {original / current:.2f}x")
    passed = current <= budget
    print("100x target met." if passed else "100x target missed.")
    return 0 if passed else 1


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="command", required=True)
    local = commands.add_parser("local", help="Apply an optional patch and check locally")
    local.add_argument("patch", type=Path, nargs="?")
    local.add_argument("--motion", action="store_true", help="also run the Live motion regression check (browser + GPU, ~10 min)")
    local.add_argument("--render", action="store_true", help="also draw a tree, the town and terrain on the CPU (no browser or GPU, ~5 s)")
    commands.add_parser("render", add_help=False, help="Draw to shots/render on the CPU, no browser: tree, town, terrain (tools/render.mjs). scene <name> (hidden Edge) is switched off unless FS_EDGE_RENDER=1")
    commands.add_parser("claude", help="Start a fresh Claude session for a scoped edit")
    audit = commands.add_parser("compare", help="Check the 100x target for equivalent tasks")
    audit.add_argument("baseline", type=Path)
    audit.add_argument("candidate", type=Path)
    if sys.argv[1:2] == ["render"]:
        return run_render(sys.argv[2:])
    args = parser.parse_args()
    try:
        if args.command == "local":
            return run_local(args.patch, args.motion, args.render)
        if args.command == "claude":
            return run_claude()
        return compare(args.baseline, args.candidate)
    except (OSError, ValueError, subprocess.CalledProcessError) as error:
        print(error, file=sys.stderr)
        return 2


if __name__ == "__main__":
    sys.exit(main())
