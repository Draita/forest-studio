# Forest Studio

A browser editor for misty winter forest photographs. Lay out terrain, trees, figures, trails and a camera, preview the scene in a fast raster view, then press Render to get a progressive path-traced frame.

## Features

- **Terrain and layout.** Hills, drifts, a lake basin, sculpt brushes and frozen streams, all on one height field.
- **Trees.** Broadleaf and conifer generators (spruce, fir and snags) with branch density, snow loading and LOD.
- **People and props.** Rigged winter figures with poses, fallen logs, stumps, boulders, reeds and birds.
- **Nature layer.** Animal tracks, plants through the snow, tree wells and wind-plastered snow, derived from the scene.
- **Weather and fog.** Height-falloff fog, falling and blowing snow, and an art grade over the canvas (tone curve, grain, halation, vignette).
- **Render.** A path tracer with an OIDN denoise, a Gaussian pixel filter and a physical camera with shutter and depth of field.
- **Scenes.** Undo and redo, save points, presets and file import and export.

## Requirements

- A browser with **WebGPU** support (a recent Chromium-based browser is the safest choice).
- Node.js and npm, only if you want to run or build the project locally.

## Running locally

```powershell
npm install
npm run dev
```

Open http://localhost:8766/#dev. The `#dev` hash exposes `window.fs` in the console for debugging.

## Building

```powershell
npm run build
```

This writes one self-contained file, `build/index.html`, using vite-plugin-singlefile. `npm run preview` serves the build on port 8767.

## Project layout

| Path | Contents |
|---|---|
| `src/main.js` | App core: terrain, objects, LOD, settings, render sync, GUI, loop, autosave |
| `src/state.js` | The state object, defaults, limits and clamping |
| `src/history.js` | Undo and redo |
| `src/view.js` | Canvas, WebGPU renderer, scene, cameras and controls |
| `src/terrainField.js` | Terrain height field and sculpt grid |
| `src/water.js`, `src/fog.js`, `src/film.js` | Water and lakes, fog and snow, art grade and denoiser |
| `src/features/` | Optional feature layers, registered in `src/features.js` |
| `src/gen/` | Procedural generators for trees, props, plants, life, snow, LOD and people |
| `src/ui/` | Toolbar, boot overlay and Svelte components |
| `src/live/` | Live (rasterised) lighting and fog experiments |
| `vendor/gpt/` | Vendored and patched three-gpu-pathtracer 0.0.30 (MIT) |
| `assets/` | Scanned textures, figure models (base64 `.txt`), poses and the asset manifest |
| `tools/` | Offline Python pipelines for figures and asset conversion (not part of the app) |

Dependencies such as three.js, three-mesh-bvh, ez-tree, lil-gui, simplex-noise and oidn-webgpu load from a CDN through the import map in `index.html`.

## Credits

Borrowed techniques, textures, models and libraries are credited in [CREDITS.md](CREDITS.md). These include Infinigen (BSD-3-Clause), Poly Haven textures (CC0), MakeHuman assets, three-gpu-pathtracer (MIT), Google Filament (Apache-2.0) and others.

## Copyright and license

**All rights reserved.**

Copyright (c) 2026 Thijmen Geurtsen. All rights reserved.

This repository and its contents, including source code, generators, shaders, documentation and artwork, are the property of the copyright holder. No license is granted to use, copy, modify, merge, publish, distribute, sublicense or sell any part of it, except where stated otherwise for a specific third-party component.

Third-party components keep their own licenses, as listed in [CREDITS.md](CREDITS.md) and in the license files shipped with them (for example `vendor/gpt/LICENSE`).

To request permission for any other use, contact the copyright holder.
