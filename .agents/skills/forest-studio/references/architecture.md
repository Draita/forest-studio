# Architecture

## Dependencies and assets

- Forest Studio uses three.js r187 WebGPU and TSL, JavaScript modules, Svelte 5, and Vite. Three.js, three-mesh-bvh, ez-tree, lil-gui, simplex-noise, and oidn-webgpu are external CDN dependencies wired through the `index.html` import map. Vite rewrites the imports in dev. Test modules that import three with browser `import()`.
- The `gpt/` alias points to `vendor/gpt/`, a patched three-gpu-pathtracer 0.0.30. Edit its height fog, four-volume medium stack, and snow subsurface wrap locally. The Gaussian pixel filter is the `PhysicalCamera.prototype.getCameraRayFn` override in `src/main.js`.
- `AS` in `src/lib/tex.js` falls back to jsDelivr under `file:`. `assets/` holds Poly Haven textures, base64 `.txt` figure GLBs, poses, and the manifest. `tools/` contains offline asset pipelines.

## State and terrain

- `src/state.js` owns JSON state `S`, defaults `DEF()`, and slider limits `LIM`. Loading clamps old scenes and presets. Scene objects in `objs` store `userData { kind, p, uid }`; `addObj` calls `builders[kind](o, p)`. Tree editing freezes generated positions into `p.pts`.
- Edits call `commit()`; history restores by diff to rebuild only changed objects. Notify the tracer via `dirty(k)` (`scene`, `cam`, `env`, `lights`, `mat`, `reset`). Scene changes debounce `pt.setScene` by 300 ms.
- `LIFE` is derived from the scene and rebuilt after about 0.4 s. It stays outside `objs` and saved scenes.
- `H(x, z)` is analytic terrain. `Ht(x, z)` samples the rendered terrain on a 301² grid with 3 m cells and the lake-bank skirt. `hitGround` marches the height field for picking.

## Rendering and interaction

- Keep the editor (WebGPU raster/TSL, GTAO, camera-dependent LOD) and Render (WebGPU path tracer plus OIDN, always LOD 0) in agreement. The tracer uses plain material maps. Bake shared effects into textures. `cardMats()` switches cards to stochastic alpha. Worker-built mesh BVHs serve picking, autofocus, and the tracer.
- Prefer normal maps for surface detail and use `SNOW` for snow albedo. AgX exposure and tone mapping precede the `ART` grade, applied as CSS and SVG filters over the canvas. `compose` bakes the grade into saved frames.
- Keep Photoshop-style interactions: left tool strip with single-key shortcuts, newest layers first, click selects a layer, and Ctrl-click or double-click selects an individual item.

## Feature registry

- An optional layer adds one file exporting `{ key, defaults, lim, gui, life, pt, early }` in `src/features/` and one entry in `FEATURES` in `src/features.js`. State sections such as `nature` and `snowfall` key `defaults`, `lim`, and `gui`. Registry order determines saved key order and GUI row order.
- `buildLife` calls `life({ a, st })` with early features first. `cardMats` calls `pt(on)`. Feature files can call `main.js` imports at runtime. Top-level reads hit the circular-import temporal dead zone.
- Tracks, tree wells, plants, floor, wind, weather, and frost use the registry. Birds remain object builders, erosion and streams live in `src/gen/terrain.js`, and Inspire me is outside the registry. Keep core state, undo, terrain, rendering, LOD, and tracer sync in ordinary modules with explicit imports.
