/*
 * styles/curtainWall - glass office tower on a podium (phase 2b). Pure data, no run(). Shape follows the R11 style data.
 * `bay` is the mullion pitch; the facade is one glazed grid with spandrel strips at floor level instead of punched windows.
 * Lengths in metres, pitch in degrees.
 */
export default {
 id: 'curtainWall',
 title: 'Curtain wall tower',
 era: 'modern',
 floors: [10, 36],
 /* floor index from which a party wall carries glazing like the open walls (a tower rises above its neighbours, a blank 30-storey slab reads as a monolith) */
 partyFrom: 2,
 storeyH: 3.9,
 groundH: 7,
 plinth: 0.2,
 cornice: 0,
 bay: 1.5,
 edge: 0,
 winW: 1.5,
 winH: 2.9,
 sill: 0,
 gableStreet: false,
 maxSlope: 0.12,
 footprint: { shapes: ['rect', 'rect', 'L', 'T'], w: [24, 48], d: [20, 34] },
 facade: { kind: 'curtain', glazing: 0.88, spandrelH: 0.9, mullionW: 0.07, transomW: 0.06, lobbyGlass: true, entrance: 'canopy', canopy: { w: 9, d: 2.6, clear: 4.6 } },
 setbacks: { mode: 'podiumTower', podiumFloors: 3, stepEvery: 12, stepDepth: 2.2, towerInset: 3.5, jitter: 0.25 },
 roof: { types: ['parapetFlat'], pitch: 0, overhang: 0, parapet: 1.1, parapetT: 0.2, sawtooth: null },
 balcony: { chance: 0, every: 0, depth: 0 },
 rooftop: { density: 0.011, kinds: { hvac: 3, lift: 2, antenna: 2, tank: 1, solar: 0, mech: 2, cooling: 1, vent: 2 } },
 materials: { wall: 'wglass', trim: 'metal', roof: 'bitumen', glass: 'wglass', frame: 'metal', spandrel: 'metal' },
 colors: { wall: ['#5f7f8f', '#4d6b7a', '#6e8a96'], trim: '#c9ccce', frame: '#8c9296', spandrel: '#3a4650' },
 mods: { ribbon: 0, canopy: 2, rooftop: 2, balcony: 0, curtain: 6 }
};
