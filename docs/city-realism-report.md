# City realism: 5 audit rounds, and why the city can't get much more realistic

Branch `city-realism`, 2026-12-14. Both city parts were tested in each round:
- **street**: a dusk street at close, mid and wide distance, plus two held-out views;
- **town**: a 160 m walled town with its tree rings and surrounding hills.

Each round followed the same loop:
1. Render with the path tracer at 64 samples per pixel, with the denoiser on.
2. Mix the renders blind with 10 real Wikimedia photos of snowy old towns (Tallinn, Stockholm, Rothenburg, Český Krumlov, Colmar, Salzburg, Quedlinburg). The files live in `assets/local/refs` and are credited in `credits.json`.
3. A Haiku auditor labels every image REAL or FAKE. From round 5 a Sonnet auditor does too.
4. Sonnet fixer agents fix the top-ranked tells in the generator.

## Scores (renders labelled FAKE, with the auditor's confidence)

| Round | Renders caught | Confidence | Top tells | Fixes (commit) |
|---|---|---|---|---|
| 1 | 6 of 6 | 94–96 | film grain, flat untextured walls and roofs, copy-pasted dormers, boxy street houses | `a9af517`: terraced houses from the building generator, per-house plaster colour, grime, tile and slate roofs, patchy snow, varied chimneys and dormers |
| 2 | 6 of 6 | 94–96 | flat roofs and roads, floating cubes in the market, decal-like tile patches, identical lamps | `da10103`: tapered roof snow, tile courses, church masonry, recessed windows, market stalls and well, real ruts, varied lamps, clutter |
| 3 | 6 of 6 | 55–95 | comb stripes on the roofs, flat walls, fog void at the street end, copy-pasted windows | `30a4b77`: sun-aware roof snow, textured plaster, varied lit windows, closed street ends, basin terrain and tree rings |
| 4 | 6 of 6 | 93–96 | stair-stepped roof snow edges, smooth snow, identical dormers, flat timber, low-poly lamps | `644136a`: roof snow clipped along a smooth contour, 4 dormer types, raised timber, window reveals, cast-iron lamps, trodden street snow, drifts against the walls |
| 5 | 6 of 6 (Haiku and Sonnet) | Haiku 85–92, Sonnet 96–99 | see below | none (last round) |

The 55 in round 3 does not count: that frame had the camera inside a house. All 10 real photos were labelled REAL in every round.

In plain terms:
- Every tell the auditors named in rounds 1–4 was fixed, and none of them came back.
- A cheap model's confidence that the renders are fake fell from about 95 to about 88.
- A stronger model still catches every render at about 98.

## Round 5 tells, and what limits each one

1. **Roof snow reads as flat sheets with sawtooth edges.**
   - *Can be fixed:* the stair edges are gone, but the snow is still built on a 0.75 m grid. Rounded, thick snow needs a much finer roof mesh or displacement.
   - *Hard limit:* displacement is a triangle budget. The town already grew from about 183k to 401k triangles. The path tracer's BVH and the editor's frame time put a hard ceiling on fine snow over 300+ roofs.
2. **A repeated window, shutter and lamp kit.**
   - *Partly can be fixed:* more variety in each kit part.
   - *Hard limit:* real towns are built by hundreds of hands over centuries: replaced windows, mixed shutter styles, odd sizes. A generator varies a few parameters around one design, and a model trained on millions of photos picks up the shared design.
3. **No people, cars, signs, shopfronts, Christmas lights, wires, drainpipes or bins.**
   - Every real night photo has these.
   - *Hard limit:* this is the largest single gap. The project's people part is low priority. Cars, legible signs and string lights need real assets and placement rules.
4. **Smooth snow on the ground.**
   - *Can be fixed:* the geometry now has prints, tracks and banks.
   - *Hard limit:* at 1–20 m those details are a few centimetres tall, smaller than the denoiser's blur. The tracer gets no snow normal map with real micro detail, and none of the subsurface glints and wet sheen of real snow.
5. **The rendered look.**
   - Real photos have:
     - sensor noise;
     - lens bloom and glare around lamps;
     - mixed sodium and LED colour temperatures;
     - wet reflections.
   - The renders have:
     - a smooth denoised look;
     - fog that flattens depth;
     - textures that soften at 1k.
   - *Hard limit:* 64 samples per pixel plus the OIDN denoiser leaves a learned "too clean" look. A proper fix takes thousands of samples (minutes per frame), a camera model with real noise, bloom and glare, and 4k textures. Adding fake noise was tried in round 1, and the auditors flagged the grain as fake.

## Why "more realistic than real life" can't be reached here

- **The auditor learned from photos.** A REAL label means "looks like a photo", including its flaws: noise, clutter, people, signs. "More real than real" has no meaning to that test. Polishing the renders makes them less photo-like, not more.
- **Information density.** A real street has millions of unrelated details, each with its own history. A seeded generator gives only a few hundred parameters' worth of variety. With enough images, a strong model always finds the shared pattern.
- **Budgets.** Triangles (about 401k now, more than double before), memory and the path tracer's frame time all limit how fine snow, mortar, tiles and props can get. Live editing must stay interactive.
- **Lighting and the camera.** The tracer reads only plain material maps and vertex colours: no subsurface scattering in snow, and no emissive gradients or lens effects. Those make up much of how a dusk photo looks.
- **Missing content.** People, vehicles and legible signs are whole projects on their own, not tweaks.
- **The test setup.** The renders always look out over the generated town and its fog-filled edge, while the photos are framed by photographers. The weak stronger-auditor score is partly about framing.

## Best next steps, if wanted
1. Thick roof snow from a finer contour mesh, near the camera only (LOD).
2. Drainpipes, wires, house numbers, shop signs and string lights, as cheap instanced props.
3. Parked cars and a few standing people, using existing low-priority assets.
4. Lens bloom and glare plus mixed lamp colour temperatures, in the art preset.
5. A snow normal map with micro detail that the tracer can read.
