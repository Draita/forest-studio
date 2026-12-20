/*
 * styles/concreteBlock - modern low-rise concrete block (office, school, warehouse). Pure data, no run(), so the node registry ignores it.
 * Shape follows the R11 style data (docs/city-generator.md): period proportions, storey heights, window ratios, roof pitch.
 * Proportions are ours.
 * Lengths in metres, pitch in degrees. `weights` are relative chances used with ctx.rng.
 */
export default {
 id: 'concreteBlock',
 title: 'Concrete block',
 era: 'modern',
 floors: [3, 7],
 /* party wall opens above a lower neighbour's roof only (city.lotSpecs wall.nbH); 99 = no fixed floor fallback */
 partyFrom: 99,
 storeyH: 3.4,
 groundH: 4.2,
 plinth: 0.35,
 cornice: 0,
 bay: 4.2,
 edge: 0.9,
 winW: 2.2,
 winH: 1.55,
 sill: 0.95,
 gableStreet: false,
 maxSlope: 0.18,
 footprint: { shapes: ['rect', 'rect', 'L'], w: [16, 44], d: [11, 22] },
 facade: { kind: 'punched', ribbonChance: 0.35, ribbonH: 1.5, mullionEvery: 2.4, panelBands: true, entrance: 'canopy' },
 setbacks: { mode: 'none', podiumFloors: 0, stepEvery: 0, stepDepth: 0, jitter: 0 },
 roof: { types: ['parapetFlat', 'parapetFlat', 'sawtooth'], pitch: 0, overhang: 0, parapet: 0.55, parapetT: 0.25, sawtooth: { span: 6, rise: 1.8 } },
 balcony: { chance: 0, every: 0, depth: 0 },
 rooftop: { density: 0.014, kinds: { hvac: 5, stair: 1, tank: 1, solar: 1, antenna: 0.3, vent: 3, cooling: 1 } },
 materials: { wall: 'cpanel', trim: 'concrete', roof: 'bitumen', glass: 'wglass', frame: 'metal' },
 colors: { wall: ['#9a9a95', '#a8a69f', '#8d8f8c'], trim: '#7c7d7a', frame: '#3b4045' },
 /* module weights consumed by buildingMods placement (see styles/modernModules.js) */
 mods: { ribbon: 3, canopy: 1, rooftop: 1, balcony: 0, curtain: 0 }
};
