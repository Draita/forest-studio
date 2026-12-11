/* styles/plasterTown - 18th/19th c. plastered town house, shuttered windows, slate roof. Pure data, no run(). Ratios after the gddickinson/building-gen (MIT) idea. */
export default {
 id: 'plasterTown', title: 'Plaster town house', era: 'baroque',
 floors: [2, 4], storeyH: 3.1, groundH: 3.4, plinth: 0.6, cornice: 0.28, jetty: 0,
 bay: 2.9, edge: 0.9, winW: 1.1, winH: 1.55, sill: 0.85, doorW: 1.2, doorH: 2.3,
 gableStreet: false, maxSlope: 0.2,
 footprint: { shapes: ['rect', 'rect', 'L', 'T'], w: [8, 15], d: [7, 11] },
 facade: { kind: 'punched', brace: 0 },
 roof: { types: ['hipped', 'gabled', 'mansard', 'halfHipped'], pitch: [36, 46], overhang: 0.4 },
 feat: { shutters: 0.8, dormers: 0.6, chimney: 1, braces: 0, sign: 0.1, flowerbox: 0.2 },
 materials: { wall: 'plaster', trim: 'plaster', roof: 'slate', base: 'stone', glass: 'wglass', frame: 'htimber' },
 colors: { wall: ['#e3d6b8', '#d8c6a0', '#c9d2c4', '#d9bfa9', '#e6dcc8'], trim: '#efe9dc', roof: ['#4d5360', '#454a56'], base: '#86837b', frame: '#e9e4d8' }
};
