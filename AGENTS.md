# Forest Studio: entry and routing

Browser editor for misty winter forest photos: terrain, trees, figures, camera, Live raster view, path-traced Render.
This file only routes. Working rules (style, defaults, commits, pushes) are in [the repo skill](.agents/skills/forest-studio/SKILL.md): read it before any edit.

| I want to... | Go to |
|---|---|
| Edit app code, build, verify | [skill](.agents/skills/forest-studio/SKILL.md), then `py tools/claude_pipeline.py local` |
| Know where a file lives | [README layout](README.md#project-layout) and the folder `CONTEXT.md` files below |
| Change state, terrain, rendering, layers | [architecture](.agents/skills/forest-studio/references/architecture.md) |
| Run browser or visual checks | [browser](.agents/skills/forest-studio/references/browser.md) |
| Export path-traced renders, realism audit | [audit](.agents/skills/forest-studio/references/audit.md) |
| Read a plan or past report | [docs/README.md](docs/README.md) |
| Credit borrowed code or assets | [CREDITS.md](CREDITS.md) |

Folder contracts (read the one for the folder you touch):
[src/graph](src/graph/CONTEXT.md), [src/macro](src/macro/CONTEXT.md), [src/gen](src/gen/CONTEXT.md), [src/features](src/features/CONTEXT.md), [tools](tools/CONTEXT.md).

Do not move `assets/`, `vendor/` or the `index.html` import map without updating `.github/workflows/pages.yml`, `vite.config.js` and `index.html`.
Check links after doc changes: `python -I tools/links.py`.
