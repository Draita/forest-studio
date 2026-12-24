/*
 * styles/brickApartment - mid-century brick apartment block with balconies and a set-back top floor (phase 2b). Pure data, no run().
 * Shape follows the R11 style data. Lengths in metres, pitch in degrees.
 */
export default {
 id: 'brickApartment',
 title: 'Brick apartment block',
 era: 'modern',
 floors: [4, 8],
 /* party wall opens above a lower neighbour's roof only (city.lotSpecs wall.nbH); 99 = no fixed floor fallback */
 partyFrom: 99,
 storeyH: 3.0,
 groundH: 3.5,
 plinth: 0.6,
 cornice: 0.3,
 bay: 3.3,
 edge: 0.7,
 winW: 1.35,
 winH: 1.55,
 sill: 0.9,
 gableStreet: false,
 maxSlope: 0.15,
 footprint: { shapes: ['rect', 'rect', 'L', 'U'], w: [18, 40], d: [10, 14] },
 facade: { kind: 'punched', ribbonChance: 0, mullionEvery: 0, panelBands: false, soldierCourse: true, entrance: 'canopy' },
 setbacks: { mode: 'stepped', podiumFloors: 0, stepEvery: 6, stepDepth: 1.6, jitter: 0.1, atticFloors: 1 },
 roof: { types: ['parapetFlat'], pitch: 0, overhang: 0.15, parapet: 0.6, parapetT: 0.3, sawtooth: null },
 balcony: { chance: 0.55, every: 2, depth: 1.5, from: 1, railing: ['bar', 'solid', 'glass'] },
 rooftop: { density: 0.012, kinds: { hvac: 2, stair: 2, tank: 1, solar: 1, antenna: 1, vent: 3 } },
 materials: { wall: 'brick', trim: 'concrete', roof: 'bitumen', glass: 'wglass', frame: 'metal' },
 colors: { wall: ['#8a4b3a', '#7c4636', '#95593f', '#a2614a'], trim: '#b9b4a8', frame: '#e8e6e0' },
 mods: { ribbon: 0, canopy: 1, rooftop: 1, balcony: 4, curtain: 0 }
};
