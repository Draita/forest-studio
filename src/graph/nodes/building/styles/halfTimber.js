/*
 * styles/halfTimber - medieval timber-framed town house (jettied upper floors, plaster infill, tiled roof). Pure data, no run().
 * Period proportions and ratios are ours, informed by the building_data.js idea of gddickinson/building-gen (MIT). Lengths m, pitch deg.
 */
export default {
 id: 'halfTimber', title: 'Half-timber', era: 'medieval',
 floors: [2, 3], storeyH: 2.7, groundH: 3.0, plinth: 0.5, cornice: 0, jetty: 0.45,
 bay: 2.3, edge: 0.9, winW: 0.9, winH: 1.15, sill: 0.95, doorW: 1.1, doorH: 2.1,
 gableStreet: true, maxSlope: 0.3,
 footprint: { shapes: ['rect', 'rect', 'L'], w: [7, 12], d: [6, 9] },
 facade: { kind: 'timber', frame: 0.14, brace: 0.7 },
 roof: { types: ['gabled', 'gabled', 'hipped', 'halfHipped'], pitch: [46, 56], overhang: 0.5 },
 feat: { shutters: 0.2, dormers: 0.3, chimney: 1, braces: 1, sign: 0.15, flowerbox: 0.3 },
 materials: { wall: 'plaster', trim: 'htimber', roof: 'rtile', base: 'stone', glass: 'wglass', frame: 'htimber' },
 colors: { wall: ['#d9cdb4', '#cfc0a2', '#dcd3c0'], trim: '#3b2a1c', roof: ['#b5654a', '#a85a40'], base: '#8d8a82', frame: '#3b2a1c' }
};
