/*
 * labels.js - plain-word labels for node parameters (no raw keys in the UI). Units in brackets, '°' for degrees.
 *
 * labelOf(type, param, p?)   type = a node type ('atmosphere.fog'), a node id ('fog') or null; p = the param descriptor (its own `label` wins)
 * labelFor(g, nodeId, param, p?)   the same, looking the node's type up in graph g
 * isRad(param, p)  true when the stored value is in radians (shown in degrees by sliders: radToDeg / degToRad)
 * Lookup order: 'type.param', 'lastSegmentOfType.param', 'param', then a humanised camelCase.
 */
export const radToDeg = 180 / Math.PI;
export const degToRad = Math.PI / 180;

const T = {
 /* terrain + landform + sculpt */
 hills: 'Hill height (m)', scale: 'Size', 'terrain.scale': 'Hill frequency', 'noise.scale': 'Hill frequency', seed: 'Random seed', drifts: 'Wind drifts', tex: 'Snow texture strength',
 lake: 'Lake', lakeX: 'Lake position X (m)', lakeZ: 'Lake position Z (m)', lakeR: 'Lake radius (m)',
 shape: 'Landform', shapeH: 'Landform height (m)', shapeR: 'Landform radius (m)', shapeX: 'Landform position X (m)', shapeZ: 'Landform position Z (m)', shapeA: 'Landform angle (°)',
 sculpt: 'Sculpted strokes', water: 'Painted water', frozen: 'Painted ice',
 /* water */
 stream: 'Frozen streams', streamN: 'Number of streams', river: 'River', riverW: 'River width (m)', riverIce: 'Frozen river', riverPath: 'River path',
 mirror: 'Water reflection', ripples: 'Ripples', ice: 'Ice cover', reeds: 'Number of reeds',
 /* sky + sun */
 top: 'Sky colour (top)', bottom: 'Sky colour (horizon)', exponent: 'Sky gradient sharpness', intensity: 'Brightness',
 'sky.intensity': 'Sky brightness', 'sun.intensity': 'Sun strength', 'sun.color': 'Sun colour', elev: 'Sun height (°)', azim: 'Sun direction (°)',
 sunElev: 'Sun height (°)', sunAzim: 'Sun direction (°)', sunIntensity: 'Sun strength', sunColor: 'Sun colour',
 /* fog */
 'fog.on': 'Fog', 'fog.color': 'Fog colour', density: 'Density', glow: 'Fog brightness', height: 'Height (m)', 'fog.height': 'Fog height (m)', 'fog.density': 'Fog thickness',
 aniso: 'Glow toward sun', falloff: 'Fade with height', pockets: 'Valley pockets',
 /* snowfall */
 'snowfall.on': 'Falling snow', count: 'Count', 'snowfall.count': 'Number of flakes', size: 'Size (m)', 'snowfall.size': 'Flake size (m)', area: 'Area (m)', 'snowfall.area': 'Snowfall depth (m)',
 streak: 'Motion streaks', 'snowfall.wind': 'Wind slant (°)',
 /* weather, wind, frost, ground life */
 blow: 'Blowing snow', drift: 'Snow drifts', gust: 'Gust strength', 'windPlaster.wind': 'Wind-plastered snow', windAmt: 'Wind-plaster amount', rime: 'Rime frost',
 amount: 'Amount', reroll: 'Re-roll variation', floor: 'Forest floor', tracks: 'Animal tracks', trackN: 'Number of tracks', under: 'Tree wells', underAmt: 'Tree-well amount', plants: 'Plants', plantAmt: 'Plant amount',
 strength: 'Strength', direction: 'Wind direction (°)', frequency: 'Frequency', gusts: 'Gust strength', gustFrequency: 'Gust frequency', speed: 'Speed (m/s)', sway: 'Tree sway',
 /* tree layer */
 vary: 'Size variation', lean: 'Lean (°)', 'trunk.lean': 'Trunk lean', twigs: 'Twig density', branches: 'Branch density', snow: 'Snow', leaves: 'Leaves', leaf: 'Leaf colour', bark: 'Bark colour', preset: 'Species preset',
 width: 'Width (m)', depth: 'Depth (m)', well: 'Tree well', trees: 'Number of trees', treeVar: 'Tree variation',
 /* forest generator */
 mix: 'Species mix', clearings: 'Clearings', weather: 'Weather', sun: 'Sun', wSpruce: 'Spruce share', wBeech: 'Beech share', wHornbeam: 'Hornbeam share', wBirch: 'Birch share', wAlder: 'Alder share',
 /* common node params */
 res: 'Resolution (cells)', level: 'Level', mode: 'Mode', step: 'Step (m)', length: 'Length (m)', wander: 'Wander', spacing: 'Spacing (m)', radius: 'Radius (m)', angle: 'Angle (°)',
 segment: 'Segment length (m)', jitter: 'Randomness', offset: 'Offset (m)', gravity: 'Gravity', feather: 'Edge softness (m)', thickness: 'Thickness (m)', yaw: 'Random turn (°)', tilt: 'Tilt (°)',
 'silhouette.top': 'Crown from above', bend: 'Branch curve', bendK: 'Follow branch curve', 'branchLevel.rules': 'Branch adjustments', tuft: 'Top tuft', reach: 'Side shoots', rot: 'Rotation (°)', pitch: 'Roof pitch (°)', tipUp: 'Upward tip bend', forkAngle: 'Fork angle (°)', angleJitter: 'Angle randomness (°)', angleTop: 'Top angle (°)', flare: 'Root flare', flareHeight: 'Root flare height (m)', roots: 'Root buttresses', rootSpread: 'Buttress spread', rootHeight: 'Buttress height (m)', tile: 'Bark photo size (m)', relief: 'Bark relief (m)', reliefStep: 'Relief ring spacing (m)', zone: 'Relief height (m)', oval: 'Trunk out of round', blend: 'Bark scale blend (m)', hf: 'Relief photo',
 tip: 'Tip radius (m)', topBend: 'Top bend', leaderBend: 'Leader bend', tipFloor: 'Tip stiffness', trunk: 'Trunk radius (m)', crown: 'Crown radius (m)', wellWidth: 'Well width (m)', maxDist: 'Reach (m)',
 maxSlope: 'Steepest slope', minDist: 'Minimum distance (m)', useMask: 'Use mask', useRegion: 'Use region', variants: 'Variants', on: 'On', enabled: 'Enabled', color: 'Colour', iterations: 'Iterations', octaves: 'Detail layers',
 hardness: 'Hardness', blend: 'Blend', fade: 'Fade', clamp: 'Clamp', min: 'Minimum', max: 'Maximum', lo: 'Low', hi: 'High', floors: 'Floors', name: 'Name', kind: 'Kind', type: 'Type', style: 'Style'
};

const human = s => {
 s = String(s).replace(/([a-z0-9])([A-Z])/g, '$1 $2').toLowerCase();
 return s.charAt(0).toUpperCase() + s.slice(1);
};

export function labelOf(type, param, p) {
 if (p?.label) return p.label;
 const seg = type ? String(type).split('.').pop() : '';
 return (type && T[type + '.' + param]) || (seg && T[seg + '.' + param]) || T[param] || human(param);
}

export function labelFor(g, nodeId, param, p) {
 return labelOf(g?.nodes?.find(n => n.id === nodeId)?.type || nodeId, param, p);
}

/* stored in radians (Landform angle, Wander): sliders show degrees */
export const isRad = (param, p) => p?.unit === 'rad' || param === 'shapeA';
export const unitOf = (param, p) => (isRad(param, p) || p?.unit === 'deg' ? '°' : p?.unit);
