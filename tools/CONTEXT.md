# tools: offline pipelines and checks

Not part of the app bundle.
- `claude_pipeline.py`: diff check and build of `build/index.html`. Run `py tools/claude_pipeline.py local`.
- `render.mjs`: draws a generated tree, the old town and terrain to `shots/render/*.png` on the CPU, no browser or GPU. Shapes only, not the app's look. Run `py tools/claude_pipeline.py render [tree|town|terrain]`, or `local --render`.
- `live-audit/scene.mjs`: a whole scene as the app draws it, from any camera, in hidden Edge behind the GPU guard. Run `py tools/claude_pipeline.py render scene "Fog Grove" --pos x,y,z --rot x,y,z` (degrees; take a browser slot first).
- `links.py`: checks that doc links and contract paths resolve. Run `python -I tools/links.py`.
- `graph/`, `graph-check.mjs`, `undef-check.mjs`: graph generators and static checks.
- `audit/`, `live-audit/`: browser captures and realism audits (see the `references/` docs; Render mode is too slow here, use `live-audit/`).
- `people/`, `birds/`, `convert.py`: figure and asset conversion into `assets/`.
Check: each script states its own usage at the top; outputs go to `build/` or `assets/`, never into `src/`.
