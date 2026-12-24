# Photo-realism audit checklist

Every item below must pass a Live-mode check against real reference photos at **day, dusk and night**, at **three distances** (close: 1–3 m, street: 10–30 m, overview: 100 m+).

A pass means nothing in the image gives the render away.

Status:
- ✅ fixed and seen in Live
- 🟡 fixed, not yet seen in Live
- 🔍 being audited now (round 3)
- ⬜ not audited yet

## 1. Light and atmosphere
| Item | Status |
|---|---|
| Sun and sky colour at day / dusk / night (blue cast, pink haze) | 🟡 blue cast fixed earlier; haze flat (audit r2) |
| Fog density and colour, depth falloff | 🔍 |
| Exposure and tone mapping; snow not blown out, shadows not crushed | 🔍 |
| Shadow colour (neutral, not blue) | ✅ |
| Ambient / GI bounce on snow and walls, no probe blotches or fireflies | 🟡 |
| Contact shadows and AO; no smearing | ✅ |
| Bloom and halos: size and strength | 🔍 |
| Depth of field and focus | ⬜ |
| Moving-camera quality (half-res drop) | ⬜ |
| Weather: falling snow, wind, frost | ⬜ |

## 2. Light sources: intensity, colour, spread
| Item | Status |
|---|---|
| Mercury-vapour street lamp (cobra head): bulb, pool, halo, no leak upward | ✅ |
| Mismatched lamps (sodium / mercury mix) | 🟡 |
| Old lanterns (post, wall, hanging, plaza): glass, glow, pool on cobbles | 🔍 |
| Lit windows against the sky; warm against cool street light | 🔍 |
| Shop fronts and signs at night | ⬜ |
| Car head and tail lights (warm, not LED blue) | 🟡 |
| Traffic-signal lenses | 🟡 |
| String lights, garlands, Christmas tree | ⬜ |
| Lamp-light spread on snow vs asphalt vs wet road; streak reflections | 🟡 |

## 3. Old-town buildings
| Item | Status |
|---|---|
| Half-timber: timber pattern, braces, plaster between, weathering | 🔍 |
| Plaster town houses: colours, render texture, dirt at the base | 🔍 |
| Stone hall / civic building | ⬜ |
| Church: nave, tower, spire, buttresses, stone texture, doors, windows | 🔍 |
| Cottages and barns (outskirts) | ⬜ |
| Roofs: tiles / slate, pitch, ridge, eaves overhang, chimneys, dormers | 🔍 |
| Roof snow: thickness, cornice lip, slide-off, bare patches near chimneys | 🔍 |
| Icicles: length, placement, translucency | 🔍 |
| Windows: frames, glazing bars, reflections, curtains, depth in the wall | 🔍 |
| Shutters, doors, doorsteps, door lights | 🔍 |
| Party walls and fire walls between terraces | ⬜ |
| Plinths on slopes (no floating, no sinking) | ⬜ |
| Town wall, towers and gates | 🔍 |
| Overall street wall: irregularity, jetties, rhythm, not cloned | ⬜ |

## 4. Modern buildings
| Item | Status |
|---|---|
| Curtain-wall towers: glass tone, mullions, reflection, height gradient | ✅ |
| Lit office floors: share, warmth, blinds, far falloff | ✅ |
| Concrete blocks: panel joints, staining, balconies | ⬜ |
| Brick apartments: brick scale, mortar, windows, balconies | ⬜ |
| Ground floors: shop fronts, signage, entrances, awnings | 🔍 (flat, audit r2) |
| Flat roofs: parapet, coping, rooftop units, snow on top | ⬜ |
| Snow on ledges, sills and balconies | 🔍 (missing, audit r2) |
| Facade variety: no clones next to each other | ⬜ |

## 5. Streets and ground
| Item | Status |
|---|---|
| Asphalt: even tone, wet wheel tracks, small puddles | ✅ |
| Road snow: slush between tracks, kerb windrows, no cut-out blobs | 🟡 (one pale patch left) |
| Road markings: centre line, crossings, stop lines, worn under snow | 🔍 (chopped, audit r2) |
| Kerbs, gutters, drains, manholes | ⬜ |
| Pavements / sidewalks: paving, snow, footprints | ⬜ |
| Cobbles: stone size, joints, snow in the joints | 🔍 |
| Plaza: paving, footprints, cleared paths | 🔍 |
| Snow sparkle (no confetti, fine glints) | ✅ day / ⬜ under lamps at night |
| Terrain snow beyond the town; town edge blends into the landscape | ⬜ |
| Junctions: corner shapes, crossings, snow piles | 🟡 |

## 6. Street furniture and props
| Item | Status |
|---|---|
| Traffic lights (one slim head, poles per corner) | 🟡 |
| Street signs, signposts, name plaques | ⬜ |
| Benches (old, modern, snowed) | ⬜ |
| Bins: wheelie, recycle, grit, litter | ⬜ |
| Bollards (old cast, modern), hydrants, parking meters | ⬜ |
| Bus shelter, news boxes, bike racks, bicycles | ⬜ |
| Market stalls: canvas, goods, lights | 🔍 |
| Fountain and well (frozen look, snow) | 🔍 |
| Barrels, crates, handcart, woodpiles, sleds, shovel, broom | ⬜ |
| Planters, flower boxes, fir tubs, wreaths, garlands | ⬜ |
| A-frames and shop signs | ⬜ |
| Overhead wires and wire spans | ⬜ |

## 7. Vehicles and people
| Item | Status |
|---|---|
| Car shapes, scale and paint (modern, older) | 🔍 (tiny dark blobs, audit r2) |
| Snow on cars (capped, dusted), dirt and slush on the lower body | ⬜ |
| Car reflections on wet roads | ⬜ |
| Parked-car spacing and parking bays | ⬜ |
| Pedestrians: present, clothing, poses, scale, grouping | 🔍 (none seen, audit r2) |
| Footprint trails matching people paths | ⬜ |

## 8. Nature in town
| Item | Status |
|---|---|
| Street trees: bare winter trees, snow on branches | ⬜ |
| Hedges, shrubs, grass verges under snow | ⬜ |
| Birds | ⬜ |

## 9. Whole-scene checks (per preset)
Run each preset as a whole: Snowy old town, Mixed town, Modern city, Dusk.
| Check | Status |
|---|---|
| Overview: skyline, density, no grid look, no repetition | ⬜ |
| Eye-level walk along a main street | 🔍 |
| Eye-level walk along an old lane | 🔍 |
| Night version of each preset | 🔍 |
| Scale cues: doors 2.1 m, storeys 3 m, cars 4.5 m | ⬜ |
| Performance stays usable (Live settles in under 2 s) | ⬜ |

Done when every row is ✅ at all times of day, with no flaw worse than minor.
