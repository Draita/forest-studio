# tools: offline pipelines and checks

Not part of the app bundle.
- `claude_pipeline.py`: diff check and build of `build/index.html`. Run `py tools/claude_pipeline.py local`.
- `render.mjs`: draws a generated tree, the old town and terrain to `shots/render/*.png` on the CPU, no browser or GPU. Shapes only, not the app's look. Run `py tools/claude_pipeline.py render [tree|town|terrain]`, or `local --render`.
- `live-audit/scene.mjs`: a whole scene as the app draws it, from any camera, in hidden Edge behind the GPU guard. Switched off: it exits 2 unless `FS_EDGE_RENDER=1` is set. Use `headless/scene.mjs`.
- `headless/scene.mjs`: a whole scene as the app draws it, from any camera, with no browser: the unmodified app runs in Node (`headless/app.mjs`: vite for the modules, happy-dom for the page, @napi-rs/canvas for 2D canvases, Dawn through the `webgpu` package for the GPU). Run `py tools/claude_pipeline.py render scene "Fog Grove" --pos x,y,z --rot x,y,z --preset draft|good|live|editor`. It uses the GPU: one run at a time.
- `headless/gpuSafe.mjs`: the kill switch of `headless/scene.mjs` (60 % load, 230 W, 72 C), on top of `live-audit/gpu-guard.mjs watch --pid`.
- `links.py`: checks that doc links and contract paths resolve. Run `python -I tools/links.py`.
- `graph/`, `graph-check.mjs`, `undef-check.mjs`: graph generators and static checks.
- `audit/`, `live-audit/`: browser captures and realism audits (see the `references/` docs; Render mode is too slow here, use `live-audit/`).
- `people/`, `birds/`, `convert.py`: figure and asset conversion into `assets/`.
Check: each script states its own usage at the top; outputs go to `build/` or `assets/`, never into `src/`.
