/* styles/barn - timber barn: one tall bay, board walls, big double door, shallow gable roof. Pure data, no run(). */
export default {
 id: 'barn', title: 'Barn', era: 'rural',
 floors: [1, 1], storeyH: 5.2, groundH: 5.2, plinth: 0.5, cornice: 0, jetty: 0,
 bay: 5.5, edge: 1.5, winW: 0.8, winH: 0.9, sill: 3.2, doorW: 3.4, doorH: 3.6,
 gableStreet: true, maxSlope: 0.3,
 footprint: { shapes: ['rect'], w: [9, 12], d: [16, 26] },
 facade: { kind: 'board', brace: 0 },
 roof: { types: ['gabled', 'gambrel'], pitch: [28, 36], overhang: 0.45 },
 feat: { shutters: 0, dormers: 0, chimney: 0, braces: 0, sign: 0, flowerbox: 0 },
 materials: { wall: 'htimber', trim: 'htimber', roof: 'slate', base: 'stone', glass: 'wglass', frame: 'htimber' },
 colors: { wall: ['#7a4b34', '#6e4430', '#8a5a40'], trim: '#e8e0d0', roof: ['#5d4a3c', '#4f4d4c'], base: '#8a867d', frame: '#3a2a20' }
};
