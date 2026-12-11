/* styles/stoneHall - stone manor / guild hall: ashlar walls, steep hipped slate roof, big chimneys. Pure data, no run(). */
export default {
 id: 'stoneHall', title: 'Stone hall', era: 'renaissance',
 floors: [2, 3], storeyH: 3.6, groundH: 4.0, plinth: 0.7, cornice: 0.32, jetty: 0,
 bay: 3.2, edge: 1.1, winW: 1.2, winH: 1.8, sill: 1.0, doorW: 1.5, doorH: 2.8,
 gableStreet: false, maxSlope: 0.2,
 footprint: { shapes: ['rect', 'L', 'U', 'T'], w: [12, 22], d: [8, 12] },
 facade: { kind: 'punched', brace: 0 },
 roof: { types: ['hipped', 'hipped', 'gabled'], pitch: [38, 48], overhang: 0.35 },
 feat: { shutters: 0.3, dormers: 0.4, chimney: 2, braces: 0, sign: 0, flowerbox: 0 },
 materials: { wall: 'stone', trim: 'stone', roof: 'slate', base: 'stone', glass: 'wglass', frame: 'htimber' },
 colors: { wall: ['#b8b2a4', '#aaa597', '#bdb4a2'], trim: '#cfc9ba', roof: ['#4a4f5a', '#3f444f'], base: '#8c887d', frame: '#2f2a24' }
};
