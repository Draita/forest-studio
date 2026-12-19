---
name: forest-studio
description: Edit, verify, or deploy Forest Studio.
---

- Keep replies short: result first, at most 3 to 5 lines unless asked for detail. No recap of the request, no narration of tool calls, no restating diffs, no closing offers. Report failures and unverified items plainly.
- Think briefly: decide from the code you read, don't re-derive facts or list alternatives you won't use, and pick the first approach that works. Don't plan aloud for small edits.
- Don't re-read files you just edited. Don't explain changes the diff already shows.
- Keep changes focused. Reuse existing helpers and write one statement per line, including GUI controls. In old dense code, use block comments for inline notes. A line comment can silently swallow code.
- Preserve preset and slider defaults unless requested. Keep generation deterministic with `mul(p.seed)`. Place objects using rendered height `Ht`.
- Use RTK for shell output when available. Read the relevant code and callers in one pass. Batch independent checks and return a short result or the failure. Query an existing `graphify-out/graph.json` for architecture when useful and keep it local.
- Delegate substantial independent work to subagents with distinct files or read-only review scopes. Keep tightly coupled fixes on the main agent, and review and verify the combined result. After repeated identical failures, inspect the shared cause and change the approach.
- For app changes, run `py tools/claude_pipeline.py local` on Windows (`python3` elsewhere) to check diffs and build `build/index.html` in one command. There is no automated app test suite. For runtime checks, read [Browser and render checks](references/browser.md) before opening a tab or starting a server.
- For visual changes, run the photorealism checks in [Browser and render checks](references/browser.md). For dependencies, state, terrain, rendering, or layer changes, read the matching section in [Architecture](references/architecture.md). To export path-traced renders or run the real-or-fake realism audit, read [Render export and audit](references/audit.md). Use the project layout in [README.md](../../../README.md#project-layout) for file locations.
- For complex features, first find public GitHub repos that already solve the same problem (search, then read their source). Copy the useful parts into `src/` and adapt them to the existing helpers and state. Copy only permissive code (MIT, BSD, Apache-2.0, CC0), keep the license notice, and get approval before taking GPL or unlicensed code. Credit each source in code comments and `CREDITS.md`.
- Credit borrowed techniques in code comments and `CREDITS.md`. Agents use their own branch for commits. End agent commit messages with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>` and keep `.mcp.json` local. Push or merge only when asked. Every push to `main` redeploys GitHub Pages via `.github/workflows/pages.yml`, which publishes the build alongside `assets/` and `vendor/`. Ask before each push.
