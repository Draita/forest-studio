/* styles/cottage - small rural cottage: 1-2 low storeys, stone base, plaster walls, steep gable roof, big chimney. Pure data, no run(). */
export default {
 id: 'cottage', title: 'Cottage', era: 'rural',
 floors: [1, 2], storeyH: 2.5, groundH: 2.6, plinth: 0.45, cornice: 0, jetty: 0,
 bay: 2.4, edge: 0.8, winW: 0.8, winH: 1.0, sill: 0.9, doorW: 0.95, doorH: 1.95,
 gableStreet: false, maxSlope: 0.35,
 footprint: { shapes: ['rect', 'rect', 'L'], w: [5.5, 8.5], d: [4.5, 6.5] },
 facade: { kind: 'punched', brace: 0 },
 roof: { types: ['gabled', 'gabled', 'halfHipped', 'hipped'], pitch: [42, 54], overhang: 0.35 },
 feat: { shutters: 0.6, dormers: 0.15, chimney: 1, braces: 0, sign: 0, flowerbox: 0.5 },
 materials: { wall: 'plaster', trim: 'htimber', roof: 'rtile', base: 'stone', glass: 'wglass', frame: 'htimber' },
 colors: { wall: ['#e0d4bb', '#d6c9ac', '#cdbf9f'], trim: '#4a3626', roof: ['#9c5a43', '#8c5039'], base: '#8f8b82', frame: '#4a3626' }
};
