/* styles/church - village church: tall nave (+ transept on T), arched windows, steep slate gable roof. Pure data, no run(). */
export default {
 id: 'church', title: 'Church', era: 'gothic',
 floors: [1, 1], storeyH: 8.5, groundH: 8.5, plinth: 0.6, cornice: 0.2, jetty: 0,
 bay: 4.2, edge: 1.6, winW: 1.0, winH: 3.6, sill: 2.4, doorW: 1.8, doorH: 3.2,
 gableStreet: true, maxSlope: 0.25,
 footprint: { shapes: ['T', 'rect', 'T'], w: [14, 18], d: [9, 11] },
 facade: { kind: 'punched', brace: 0, arched: true },
 roof: { types: ['gabled'], pitch: [50, 56], overhang: 0.3 },
 feat: { shutters: 0, dormers: 0, chimney: 0, braces: 0, sign: 0, flowerbox: 0 },
 materials: { wall: 'stone', trim: 'stone', roof: 'slate', base: 'stone', glass: 'wglass', frame: 'htimber' },
 colors: { wall: ['#b4ae9f', '#a9a496'], trim: '#c8c2b3', roof: ['#454a55'], base: '#85817a', frame: '#2f2a24' }
};
