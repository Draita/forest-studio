// Realism audit: one isolated scene per part, three fixed views each (close ~1.5 m, mid ~8 m, wide ~40 m).
// Same shape as src/scenes.js presets: s = state overrides, objs = [kind, params, position, rotation].
// Low side sun, no fog and no snowfall unless the part is the atmosphere (round 1 overcast hid flaws).
const base = {
 fog: { on: false },
 snowfall: { on: false },
 sky: { intensity: 0.35 },
 sun: { intensity: 2, elev: 22, azim: 250 }, // low side sun: flat overcast hid flaws in round 1
 cam: { focal: 50, fStop: 8, af: true, aspect: '4:3' },
 art: { preset: 'None' }
};
const S = o => ({ ...base, ...o });
const V = (close, mid, wide) => ({ close, mid, wide });
export const PARTS = {
 ground: {
  s: S({ terrain: { hills: 3, drifts: 1 } }),
  objs: [['trail', { length: 12, walkers: 1, wander: 0.2, seed: 2 }, [0, 0, -2], 0]],
  views: V([0, 1.2, 0, 0, 0, -3], [0, 1.6, 4, 0, 0.5, -10], [0, 3, 10, 0, 0, -40])
 },
 river: {
  s: S({ terrain: { river: true, riverW: 8, riverIce: false, riverPath: [[-80, -14], [-30, -10], [0, -13], [30, -17], [80, -12]] } }), // drawn course across the view
  objs: [],
  views: V([0, 1.2, -6.5, 0, 0, -12], [0, 1.8, 0, 0, 0, -13], [0, 4, 25, 0, 0, -13])
 },
 lake: {
  s: S({ terrain: { hills: 3, lake: true, lakeX: 0, lakeZ: -30, lakeR: 25 } }),
  objs: [['trees', { preset: 'Pine Small', leaves: true, count: 5, width: 50, depth: 8, seed: 3, scale: 0.5 }, [0, 0, -60]]],
  views: V([0, 1.2, -4.5, 0, 0, -9], [0, 1.6, 0, 0, 0.5, -20], [0, 3, 12, 0, 0, -45])
 },
 broadleaf: {
  s: S({}),
  objs: [
   ['trees', { preset: 'Oak Medium', seed: 11, scale: 0.5 }, [0, 0, -10]],
   ['trees', { preset: 'Ash Medium', seed: 12, scale: 0.4 }, [-8, 0, -18]]
  ],
  views: V([0.6, 1.4, -7.8, 0, 1.6, -10], [0, 1.6, 0, 0, 3, -10], [0, 3, 30, 0, 4, -14])
 },
 conifer: {
  s: S({}),
  objs: [
   ['trees', { preset: 'Pine Medium', leaves: true, seed: 21, scale: 0.4 }, [0, 0, -10]],
   ['trees', { preset: 'Pine Small', leaves: true, seed: 22, scale: 0.45 }, [-6, 0, -16]]
  ],
  views: V([0.8, 1.5, -8.2, 0, 1.8, -10], [0, 1.6, 0, 0, 3, -10], [0, 3, 30, 0, 4, -14])
 },
 spruce: {
  s: S({}),
  objs: [
   ['trees', { preset: 'Pine Small', leaves: true, seed: 42, scale: 1 }, [0, 0, -9]],
   ['trees', { preset: 'Pine Medium', leaves: true, seed: 43, scale: 0.6 }, [5, 0, -16]],
   ['trees', { preset: 'Pine Small', leaves: true, seed: 44, scale: 1.2 }, [-5, 0, -13]]
  ],
  views: V([-1.5, 2.2, -4, 0, 2.6, -9], [0, 2.2, 2, 0, 3.5, -10], [0, 3, 20, 0, 5, -12])
 },
 undergrowth: {
  s: S({ terrain: { reeds: 150 } }),
  objs: [
   ['scatter', { type: 'dry grass', count: 160, width: 12, depth: 10, seed: 31, scale: 1.1, snow: 0.3, color: '#4f4536' }, [0, 0, -5]],
   ['scatter', { type: 'branches', count: 30, width: 10, depth: 8, seed: 32, scale: 0.8, snow: 0.5, color: '#4a3f35' }, [0, 0, -5]]
  ],
  views: V([0, 0.7, -1, 0, 0.1, -3.5], [0, 1.6, 3, 0, 0.3, -6], [0, 3, 20, 0, 0.5, -10])
 },
 people: {
  s: S({}),
  objs: [
   ['group', { variant: 'Parent and child walking', tone: 0.95 }, [0, 0, -6], Math.PI],
   ['trail', { length: 10, walkers: 2, wander: 0.15 }, [0, 0, -4], 0]
  ],
  views: V([1.5, 1.6, 0, 0, 1, -6], [0, 1.6, 6, 0, 0.9, -6], [0, 3, 34, 0, 1, -6]) // from round 3 people are judged from a distance only (6 m, 12 m, 40 m)
 },
 props: {
  s: S({}),
  objs: [
   ['prop', { type: 'fallen log', seed: 1, scale: 1, snow: 0.6 }, [0, 0, -5], 0.3],
   ['prop', { type: 'split-rail fence', seed: 2, scale: 1, snow: 0.6 }, [-4, 0, -9], 0],
   ['prop', { type: 'bench', seed: 3, scale: 1, snow: 0.6 }, [3.5, 0, -8], -0.4],
   ['prop', { type: 'hunting hut', seed: 4, scale: 1, snow: 0.6 }, [0, 0, -22], 0]
  ],
  views: V([0, 1.1, -2.6, 0, 0.3, -5], [0, 1.6, 2, 0, 0.8, -9], [0, 3, 32, 0, 1.5, -14])
 },
 street: {
  s: S({ sun: { intensity: 1.2, elev: 6, azim: 250 }, sky: { top: '#2b3a58', bottom: '#d9a27c', intensity: 0.5 }, art: { preset: 'Clean', grain: 0.04, vignette: 0.1 } }), // dusk: lit lamps against a low sun
  objs: [
   ['streets', { era: 'old', layout: 'cross', seed: 4, snow: 0.8, lamps: true, furniture: true, light: true, houses: true }, [0, 0, 0], 0],
   ['trees', { preset: 'Pine Medium', leaves: true, count: 14, width: 200, depth: 30, vary: 0.4, seed: 5, scale: 0.45 }, [0, 0, -100]],
   ['trees', { preset: 'Pine Medium', leaves: true, count: 14, width: 200, depth: 30, vary: 0.4, seed: 6, scale: 0.45 }, [100, 0, 0], 1.5708],
   ['trees', { preset: 'Pine Small', leaves: true, count: 14, width: 200, depth: 30, vary: 0.4, seed: 7, scale: 0.5 }, [-100, 0, 0], 1.5708]
  ],
  views: V([-3, 1.5, 6, 0, 1.5, -6], [0.8, 1.7, 18, 0, 2.6, -10], [-40, 14, 50, 0, 0, 0])
 },
 town: {
  s: S({ terrain: { hills: 2, shape: 'basin', shapeH: 60, shapeR: 360 }, sky: { top: '#7f93ad', bottom: '#e3d6c4', exponent: 1.1, intensity: 0.45 }, fog: { on: true, density: 0.0035, color: '#cdd3dc', glow: 1.5 }, sun: { intensity: 2, elev: 12, azim: 230 }, art: { preset: 'Clean', grain: 0.04, vignette: 0.1 } }), // flat floor under the walls, a rim of forested hills outside, hazy sky; low winter sun over the roofs; town seed shifts each round, so views look in from above (no camera lands inside a house)
  objs: [
   ['town', { seed: 3, radius: 160, cells: 110, wall: true, gates: 4 }, [0, 0, 0], 0],
   ['trees', { preset: 'Pine Medium', leaves: true, count: 40, width: 430, depth: 30, vary: 0.4, seed: 5, scale: 0.45 }, [0, 0, -215]],
   ['trees', { preset: 'Pine Medium', leaves: true, count: 40, width: 430, depth: 30, vary: 0.4, seed: 6, scale: 0.45 }, [215, 0, 0], 1.5708],
   ['trees', { preset: 'Pine Small', leaves: true, count: 40, width: 430, depth: 30, vary: 0.4, seed: 7, scale: 0.5 }, [-215, 0, 0], 1.5708]
  ],
  views: V([18, 24, 40, 0, 4, -10], [-60, 38, 95, 0, 2, 0], [0, 70, 260, 0, 0, 0])
 },
 atmosphere: {
  preset: 'Fog Grove',
  views: V([0, 1.6, 8, 0, 5, -40], [-14, 1.7, -6, 6, 3, -40], [0, 4, 30, 0, 5, -60]) // mid from a side spot: same framing x2 read as "fog layered on one photo"
 }
};
