/*
 * legacyParams.js - param descriptors for the legacy.* wrappers: one per key of an S section (state.js DEF / LIM), so migrate.js can put every slider on its node.
 * paramsOf(section, defaults) -> { key: descriptor }   numbers get a slider, booleans a toggle, '#rrggbb' strings a colour, anything else (sculpt strings, riverPath) is a raw value (no widget).
 * RANGE / LABEL copy today's lil-gui panel (main.js) so exposed sliders read the same: same label, range and step.
 * Pure (no three.js): node files may import it.
 */
import { num, bool, color, enumOf } from '../core/define.js';

export const raw = def => ({ param: true, type: 'Any', widget: 'none', default: def, socketable: false });

/* [min, max, step] */
export const RANGE = {
 terrain: { hills: [0, 12, 0.1], drifts: [0, 1.5, 0.05], tex: [0.3, 1.3, 0.05], scale: [0.004, 0.02, 0.001], seed: [1, 99, 1], streamN: [1, 4, 1], riverW: [4, 14, 0.5], shapeH: [0, 80, 1], shapeR: [30, 400, 5], shapeX: [-450, 450, 5], shapeZ: [-450, 450, 5], shapeA: [0, 3.1416, 0.01], lakeX: [-150, 150, 1], lakeZ: [-200, 50, 1], lakeR: [8, 120, 1], mirror: [0.3, 1, 0.01], ripples: [0, 0.8, 0.01], ice: [0, 1, 0.01], reeds: [0, 400, 1] },
 sky: { exponent: [0.6, 3, 0.1], intensity: [0.4, 2, 0.01], sunElev: [-4, 40, 0.5], sunAzim: [0, 360, 1], sunIntensity: [0, 2, 0.01] },
 fog: { density: [0.0001, 0.336, 0.0001] /* 10 km .. 3 m of visibility */, falloff: [0, 1, 0.01], glow: [0.6, 2.2, 0.01], height: [10, 150, 1], aniso: [0.2, 0.85, 0.01], pockets: [0, 12, 1] },
 snowfall: { count: [500, 15000, 100], size: [0.003, 0.015, 0.001], area: [10, 100, 1], streak: [0, 0.6, 0.01], wind: [-45, 45, 1] }
};

export const ENUM = { terrain: { shape: ['none', 'flat', 'rolling', 'round hill', 'ridge', 'valley', 'basin'] } };

export const LABEL = {
 terrain: { hills: 'Hills', drifts: 'Wind drifts', tex: 'Snow texture', scale: 'Hill size', seed: 'Seed', lake: 'Lake', stream: 'Frozen streams', streamN: 'Stream count', river: 'River', riverW: 'River width (m)', riverIce: 'River frozen', shape: 'Landform', shapeH: 'Landform height (m)', shapeR: 'Landform radius (m)', shapeX: 'Landform X', shapeZ: 'Landform Z', shapeA: 'Landform angle', lakeX: 'Lake X', lakeZ: 'Lake Z', lakeR: 'Lake radius (m)', mirror: 'Water mirror', ripples: 'Ripples', ice: 'Shore ice', reeds: 'Shore reeds' },
 sky: { top: 'Zenith', bottom: 'Horizon', exponent: 'Falloff', intensity: 'Brightness', sunElev: 'Elevation °', sunAzim: 'Direction °', sunIntensity: 'Strength', sunColor: 'Colour' },
 fog: { on: 'Mist', density: 'Density', color: 'Colour', glow: 'Brightness', height: 'Height (m)', falloff: 'Ground hugging', aniso: 'Sun glow (forward scatter)', pockets: 'Valley pockets' },
 snowfall: { on: 'On', count: 'Flakes', size: 'Flake size (m)', area: 'Depth (m)', streak: 'Motion streak', wind: 'Wind angle °' }
};

export function paramsOf(sec, defs) {
 const r = RANGE[sec] || {};
 const o = {};
 for (const [k, v] of Object.entries(defs)) {
  const g = r[k];
  if (ENUM[sec]?.[k]) o[k] = enumOf(ENUM[sec][k], v, { socketable: false });
  else if (typeof v === 'number') o[k] = num(v, g ? { min: g[0], max: g[1], step: g[2], socketable: false } : { min: Math.min(0, v * 2), max: Math.max(1, v * 2), step: 0.01, socketable: false });
  else if (typeof v === 'boolean') o[k] = bool(v, { socketable: false });
  else if (typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v)) o[k] = color(v, { socketable: false });
  else o[k] = raw(v);
 }
 return o;
}
