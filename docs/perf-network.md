# perf-network: bytes on a first visit, repeat visits from the cache

Branch `claude/perf-network-de7569`, base `main` 14c9d19. Targets: 100x fewer first-visit bytes, 1000x faster (instant, offline) repeat visits.
All numbers are byte and request counts (load-independent). Timing pending: measured in the merge session.

## Commits

| Commit | Win (measured) |
|---|---|
| `b11c15e` bark height scans at the size the app reads them | 4 boot downloads 3,361,736 B -> 720,126 B (**4.7x**). Derived heights equal to rounding: mean 0.1-0.3 %, max 2 % of the height range (<0.4 mm of relief). |
| `2a10832` cache-first service worker | Repeat visit: **0 bytes and 0 requests needed** before the app runs. Built page served by `vite preview`, server then stopped: reload booted to Home, 105 resources, 0 network transfers, no errors (offline start works). 119 responses cached on the first visit. |
| `895c0cb` ground-normal bake reads snow_02 as averaged slopes | 1,173,010 B -> 106,708 B (**11x**). Bake output (4096²) vs main: 96.2 % of texels identical, the rest differ by 1/255 (max 1). |
| `a36a8f7` manifest models load on first use | -800,008 B and -2 requests per boot (`village_apron_lady.glb` + its `.txt` probe). Checked: boot reads manifest.json, no GLB; placing the model loads the 44,404-tri mesh. |

### How the texture copies stay exact
`tools/shrink.py` (Pillow + numpy, as `tools/convert.py`) makes lossless copies of what the code actually reads, not "smaller versions":
- Chrome's canvas `drawImage` downscale is plain bilinear, one 2x2 tap per pixel and no mips (measured: matches a bilinear model to 0.26/255 mean). So the 2k disp scans drawn to 1024² = a 2x2 box, and the 1024x2048 arm drawn to 128x256 = the middle 2x2 of each 8x8 block. Stored as lossless WebP.
- `bakeGroundNormal` box-filters *slopes* (x/z, y/z), not normals, 8:1 for snow_02. A plain downscale of the normal map changed the slope field by 3-13 % (rejected). The tool stores the averaged slopes re-encoded as unit normals, which the bake decodes back at 1:1.
- Full files are unchanged and still used by the bark materials and Render.

## First visit: before and after (Home screen, the first screen of a first visit)

Production page (GitHub Pages: gzip for html/json, CDN brotli, images as is). Bytes on the wire:

| File | main | this branch |
|---|---:|---:|
| index.html (singlefile build, gzip) | 999,467 | 999,467 |
| CDN `@dgreenheck/ez-tree` 1 file | 2,967,393 | 2,967,393 |
| CDN `three@0.187` 22 files | 675,849 | 675,849 |
| CDN `three-mesh-bvh` 77 files | 145,240 | 145,240 |
| CDN `oidn-webgpu`, `lil-gui`, `simplex-noise` 3 files | 52,772 | 52,772 |
| Google Fonts css | 665 | 665 |
| snow_03_nor_gl_2k.jpg (ground bake) | 1,588,715 | 1,588,715 |
| snow_field_aerial_nor_gl_2k.jpg (ground bake) | 653,208 | 653,208 |
| snow_02 (ground bake) | 1,173,010 | 106,708 |
| pine_bark disp | 1,259,109 | 372,456 |
| bark_brown_02 disp | 534,990 | 300,616 |
| alder / hornbeam arm (bark height) | 1,567,937 | 47,054 |
| fir_twigs_nor_gl_1k.jpg + fir_twigs_1k.webp | 662,246 | 662,246 |
| village_apron_lady.glb | 800,008 | 0 |
| poses.json (gzip) + manifest.json | 39,024 | 39,024 |
| **Total** | **13,119,633** | **8,611,413 (1.52x)** |
| of which assets/ | 8,278,247 | 3,770,027 (**2.2x**) |

Requests: ~122 -> ~120 (the `.glb.txt` probe and the GLB are gone). The singlefile `worker-*.js` (448,642 B) and the full scan textures are not fetched on the Home screen.

Repeat visit: main revalidates or re-downloads everything older than GitHub Pages' `max-age=600` (10 min) and the page cannot start offline. This branch: everything comes from Cache Storage; versioned CDN files never touch the network again, same-origin files are refreshed in the background with conditional requests (304, ~20 small requests) after the app is already running. Bytes needed to start: 13.1 MB -> **0**. Offline: works.

### Production build chunks (`vite build`, singlefile)
`build/index.html` 3,052,621 B raw / 1,000,029 B gzip (main: 3,051,771 / 999,467; +562 B gzip for the worker registration and lazy models); `worker-*.js` 448,642 B (loaded only when used). Inside index.html (raw / gzip): src/graph 1,797,677 / 597,688; src/gen 480,939 / 159,958; vendor/gpt (path tracer) 472,741 / 137,034; src/main.js 239,137 / 78,660; src/ui 178,396 / 62,971; svelte 185,082 / 57,486; @xyflow/svelte+system 264,300 / 73,578; src/macro 77,864 / 33,240; src/live 64,330 / 24,311; src/lib 57,352 / 21,678; straight-skeleton 62,029 / 20,454; the rest < 15 KB gzip each.

### Cache headers
- jsDelivr npm (versioned): `Cache-Control: public, max-age=31536000, immutable`, brotli. Fine; the service worker treats `name@x.y.z` URLs as cache-only.
- GitHub Pages: `max-age=600` on everything, gzip for text only. Unversioned names (index.html, assets/) can't be immutable; the worker answers from cache and revalidates.

## Target vs reached, and the floor

**100x fewer first-visit bytes (13.1 MB -> 131 KB): not reached; 1.52x overall, 2.2x on assets.** 131 KB is below what any frame of the app needs:

| What remains | Bytes | Smallest it could be | Why not lower |
|---|---:|---:|---|
| three.webgpu + three.core + tsl + addons | 675,849 | ~600 KB | It is the renderer; no custom three builds allowed. The Home screen could skip it only if Home ran before three is imported (perf-boot). |
| App code (index.html) | 999,467 | ~250 KB for Home + editor shell | One singlefile bundle (file:// support). src/graph alone is 598 KB gzip. Code splitting = perf-boot's area and needs the singlefile build to allow chunks on http. |
| ez-tree | 2,967,393 | 0 on first screen, ~420 KB without its textures | 3.58 MB of its 4.0 MB is 20 base64 JPEG/PNG textures; only bushes/trellis and leaf textures use it. A dynamic import in src/gen/trees.js = perf-boot (note left in the shared notes). |
| Ground bake scans snow_03 + snow_field_aerial | 2,241,923 | 0 on Home; ~2.2 MB when a scene opens | The 4096² bake uses snow_field_aerial at 1:1 and snow_03 at 2:1 on slopes; an exact copy of snow_03 as lossless PNG is 2.37 MB (bigger). A lossy copy changes the ground (not allowed without OK). Deferring the bake to scene open = perf-boot/perf-open. |
| fir twigs (conifer cards) | 662,246 | 0 on Home | Top-level await in src/gen/trees.js; used for every conifer card, so needed once a forest opens. |
| bark disp + arm copies | 720,126 | 0 on Home | Already exact-size lossless; deferring = perf-boot. |
| path tracer in the bundle + oidn | 137,034 + 42,119 | 0 until Render | gpt is inlined by the build for file://; lazy-loading it needs the build to keep `gpt/` external on http (changes the import map handling: needs your OK). |

If every item marked "perf-boot" lands, the Home first visit becomes roughly three (676 KB) + a Home-only chunk (~250 KB) ≈ 0.9 MB, 14x below main. Opening the first forest then adds the scene's real needs (ground scans 2.3 MB, fir twigs 0.66 MB, bark 0.72 MB, bark scans of the species in the scene). Under 1 MB is the honest floor for a WebGPU three.js app; 131 KB is not reachable without dropping three.js.

**1000x faster repeat visits: the network part is reached (bytes needed 13.1 MB -> 0, offline works).** What is left on a repeat visit is CPU, not network: parsing/compiling ~3 MB of JS, WebGPU device and pipeline creation, the 4096² ground-normal bake, bark/fir decoding. Those are perf-boot / perf-live's floor and will be timed in the merge session.

## Memory side effect (laptop: Iris Xe, i7-1185G7, 16 GB shared, 4C/8T)
Checked in the browser pane: `navigator.gpu.requestAdapter()` (default and high-performance) returns vendor `intel`, architecture `gen-12lp` (Iris Xe), not the Parsec adapter; maxTextureDimension2D 16384, maxBufferSize 2 GiB.
The shrunk files are CPU-side inputs (decoded to canvases/arrays for heights and the bake, never uploaded as GPU textures), so GPU memory is unchanged. Decoded RGBA at boot drops by ~58 MB of transient RAM: disp 2 x 16.8 MB -> 2 x 4.2 MB, arm 2 x 8.4 MB -> 2 x 0.13 MB, snow_02 16.8 MB -> 0.26 MB (also less data copied to the 3 bake workers).

## Rejected ideas
- Re-encoding snow_03 / snow_field_aerial / fir twig normals as lossy JPEG/WebP (2-3x smaller): changes the ground and card normals by 3-13 % of slope rms; visible changes need your OK.
- Plain downscaled "small first, full later" ground scans: the bake runs once, a second bake with the full scans would double the boot CPU on a toaster.
- KTX2/Basis, meshopt/Draco for the GLBs, gltf-transform quantization: transcoders or new dependencies (excluded).
- `three-mesh-bvh` via its bundled build (77 requests -> 1-2): changes the import map; the `three-mesh-bvh/webgpu` entry imports from `src/` and would load a second copy of the classes. Needs your OK and a check.
- Precaching a file list in the service worker: needs a build step to list hashed files; the page instead stores what it loaded.
- Removing the 5 never-loaded manifest texture sets (marble_cliff_03, rocks_ground_02, forrest_ground_03, grass_ground, snow_04, ~19 MB): `TEX` has no such slots, so they are never downloaded; deleting them only shrinks the deploy, not a visit. Left for you to decide.

## Cross-area edits
- `src/gen/barktex.js` (perf-boot/trees area): 3 texture URLs.
- `src/snowmat.js`: snow_02 URL in the bake list; `MODELS` gets a `lazy` map.
- `src/main.js`: manifest handler registers models instead of loading them; `needModel()` (9 lines) next to `addModel`; one call in the `model` builder; the Model dropdown lists lazy names.
- `src/ui/toolbar.js`: the Place menu's Model list includes lazy names.
- `index.html`: one inline `<script>` after the import map (service worker registration); import map unchanged.
- `public/sw.js`: new (Vite copies `public/` into `build/`; pages.yml unchanged).

## Unverified for Render
- Bark relief heights (`barkrelief.js` HM via the 1k disp copies, `HGT` via the 128x256 arm copies): same values to rounding, shared tree geometry.
- Ground normal bake (`groundN`): ±1/255 on 3.8 % of texels; used by the terrain material in Live and Render.
- Manifest models: placing a bundled model before Render shows the placeholder box until the GLB arrives (same as before while it loaded at boot, but now the load starts on first use).
- Service worker: Render's CDN files (oidn weights etc.) go through the cache too; not exercised here (no Render on this laptop).

## Notes
- The service worker only registers on the built page (`%PROD%`). A dev page unregisters a worker a `vite preview` left on the same port; the dev page may be served stale once before that (one extra reload).
- A deploy shows on the second visit after it (stale-while-revalidate); within one visit index.html and assets can be from two deploys for one load.
- vite preview answers missing files (the `.glb.txt` probes, `assets/local/crow.glb.txt`) with index.html (3 MB each); GitHub Pages answers with a small 404. The crow probe still costs one 404 per visit.

## Next steps
1. perf-boot: `import('@dgreenheck/ez-tree')` only for bushes/trellis (-2.97 MB per first visit, the single largest byte win). Estimated cost: small, async plumbing in `src/gen/trees.js`.
2. perf-boot/perf-open: start the ground-normal bake, bark scans and fir twigs when a scene opens, not on the Home screen (-3.7 MB on Home).
3. Your call: keep `gpt/` external on http (served from `vendor/`, already deployed) and import it when Render opens (-137 KB gzip and its parse on every visit); file:// keeps the inlined copy. Needs a build/import-map change.
4. Your call: bundled three-mesh-bvh build (77 -> ~2 requests).
5. Screenshot pixel diff A/B at fixed Live cameras (a forest, Mountain Valley, Snowy old town) in the merge session.

## Pixel diff
Done at the data level, where the changes enter (stronger than screenshots, and load-independent):
- ground-normal bake (4096², RGB): max 1/255, mean 0.038/255, 96.2 % of texels identical;
- bark relief height fields: mean 0.1-0.3 %, max 2 % of the height range (≤0.4 mm of relief);
- manifest model: same GLB, loaded later.

Screenshot diff: not done. Under the bench lock main's Fog Grove draft rendered (an almost flat fog frame), but this branch's tab hit `NodeBuilder: Uniform "storageTexture" not implemented` after many HMR reloads and an earlier WebGPU device loss (DXGI_ERROR_DEVICE_HUNG / E_OUTOFMEMORY with 7 sessions on one GPU). None of the 4 commits touch shaders or node materials; the merge session should still check it on a fresh tab.
