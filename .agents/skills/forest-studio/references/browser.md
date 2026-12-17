# Browser and render checks

## Browser access

- Allow one agent browser tab or localhost dev-server session at a time. Use the same gitignored lock across worktrees at `C:/Users/Thijmen/Documents/forest-studio/agent_log.md`.
- Read the lock before opening a tab or starting a server. If `browser_used [x]`, do other work and recheck in a few minutes. Ask the main agent before taking over a lock older than 90 minutes whose owner has no tab open.
- If `browser_used [o]`, write `browser_used [x]` with the task in `owner:` and the time in `since:`. Reread to confirm ownership before opening anything.
- Reserve port 8766 for the user's autosave origin. Use a separate port, for example `npm exec -- vite --port 8768 --strictPort`. Add `/#dev` for `window.fs` (`ecam`, `pcam`, `ctlE`, `ctlC`, `S()`, `AOP()`, `renderer`, `scene`, `addObj`, `applyFog`, `del`, `lod`).
- Hold the lock only while using the browser. Close your tab, stop your dev server and capture receiver, and confirm their ports are free. Restore `browser_used [o]`, `owner: -`, and `since: -` on success, failure, or early stop.

## Runtime and photorealism

- Check the browser console, editor preview, and a short Render. Keep the pane visible for captures. A hidden pane can stall animation frames and samples. Use `window.fs` for numeric inspection.
- For visual features and fixes, save before and after path-traced captures at 1200×900. Use OIDN and at least 20 spp for working rounds and 64 spp for each final view. Cover close (2–8 m), mid (10–20 m), and wide (40+ m) views and relevant settings such as shutter, fog, and snow.
- Compare against real photos. Write `rN_notes.md` in the scratchpad with the worst flaws first. Inspect silhouette, scale, colour, edges, contact, repetition, and LOD.
- Isolate causes with paired captures such as fog on and off. Fix generator flaws at the source. Run at least three capture/audit/fix rounds and keep going while visible flaws remain.
- Report the best captures for each view, remaining flaws, triangle count, and frame time against `main`.

## Quick Live renders on this slow PC (shared session)
- Never use Render or the path tracer here, because the PC is too slow. Use `node tools/live-audit/quickd.mjs`, which runs one headless Edge plus vite that every agent shares.
- `start` reuses a running session, so cold start (about 3 min) only happens once. From another worktree, `start` swaps vite to that checkout and reloads the tab. The browser and the GPU stay warm.
- After editing `src/`, use `eval "location.reload()"`, then `scene "<name>"`.
- 10 km world: `world` turns it on and waits for the build (about 14 s); `world off` turns it off.
- Shots:
  - Debug with `shot --preset draft --w 640` (about 2–3 s).
  - Take final shots with `--preset good`.
- Agents never `stop`. Only the user or the main session stops it.
