# Render export and realism audit

Tools in `tools/audit/`. Take the browser lock in `agent_log.md` (lines 5-7) before any run and release it after. All runs share one GPU, so never run two at once.

## Export renders (`shot.py`)
One command: starts vite and the upload sink, path-traces in headless Edge, saves the PNGs and stops everything.
```
py tools/audit/shot.py "Fog Grove" "Hill Line" --spp 20 --out <dir>
py tools/audit/shot.py ground broadleaf --spp 20 --out <dir>
```
- Scenes are preset names (`src/scenes.js`) or audit part names (`tools/audit/scenes.js`). Output: `<dir>/shots/<scene>.png`.
- `--spp` is samples per pixel (20 for quick checks, 64 for audits). The AI denoiser (OIDN) runs after sampling. Below about 32 spp it leaves mottling in flat areas such as the sky.
- `--port` (default 8806) sets the vite port. Each agent uses its own port, never 8766.
- `--show` opens your normal browser instead of headless Edge. `--no-open` only prints the URL.
- Takes about 2-10 minutes per image at 20-64 spp. Run it in the background.
- Set `PYTHONIOENCODING=utf8` on Windows if the output errors.

## Audit capture round (`shot.py --round`)
```
py tools/audit/shot.py --round 2 --spp 64 --out <dir>
py tools/audit/shot.py --round 2 --spp 64 --out <dir> river lake
```
- A run that saves no new image for `--stall` seconds (default 900, 0 = off) stops itself, prints the last image and the page error, and exits 2.
- Speed check: `py tools/audit/shot.py --perf "Fog Grove" "Hill Line" ...` prints one JSON line per preset: visible triangles (instances counted) and editor GPU frame ms (median of 40). The first preset of a run is warm-up noise: repeat it. For a baseline, run the same files from a `main` worktree on `--port 8807`.
- Renders every part in `tools/audit/scenes.js`, or only the parts named. Each part gets 5 views: `close`, `mid`, `wide`, plus `held1`/`held2`, which are random cameras around the mid view.
- Output: `<dir>/<round>/<part>/<view>.png` (1200×900) and `<view>_crop.jpg` (600×600 centre).
- Every round adds `round*101` to each object's seed, so fixes can't target one specific tree. The held-out views change every round.
- Parts (`PARTS` in `scenes.js`): ground, river, lake, broadleaf, conifer, undergrowth, people, props, atmosphere. Each part is one isolated scene, `{ s, objs, views }` or `{ preset, views }`, lit by low side sun under a darker sky with no fog. Flat overcast and fog hide flaws.
- In-page use: open `http://localhost:<port>/#dev`, then `const A = await import('/tools/audit/capture.js'); await A.run(2, ['river'], 64)`. This needs `tools/audit/server.py <out> 8793` running.

## Blind audit (`batch.py` + auditor agents)
1. Mix the renders with real photos of the same subject from `assets/local/refs/<part>_N.jpg`. That folder is gitignored and never committed; `credits.json` lists the sources.
   ```
   py tools/audit/batch.py <batch_dir> <key.json> <dir>/2/river/*.png assets/local/refs/river_*.jpg
   ```
   Keep `key.json` outside `<batch_dir>`.
2. Token-lean gating: first ONE fresh Haiku auditor (images at 800 px, views close/mid/held1 only). Only if it says REAL for every render, run 3 fresh Sonnet auditors on all 5 views (then the Opus final judge). Passed parts are not re-audited until the whole-scene check. Each auditor has no project context and gets the same prompt: "Some images in <batch_dir> are real photos and some are CGI renders. For each say REAL or FAKE, confidence 0-100, and if FAKE list the concrete visual tells (what, where in frame)."
3. Score against `key.json`. A render counts as REAL only at confidence ≥ 80. A part passes when all 3 auditors call every view REAL. Throw out an audit that calls more than 1 in 4 real photos FAKE, and run it again.
4. Rank the FAKE tells by how many auditors named them. Give the top 1-3 to a fixer agent that owns only that part's files, works in its own worktree, and runs `py tools/claude_pipeline.py local`. Merge into the `realism` branch, then do the next round.
- New randomness in fixes must not shift existing seeds: use a hash or a separate RNG, never extra `r()` draws.
