// ---------- feature registry: optional layers, one file each in src/features/ ----------
// An entry is { key, defaults, lim, gui, life, pt, early }. defaults / lim / gui are keyed by state section (nature, snowfall):
// state.js merges defaults and limits into DEF() / LIM in list order, the GUI adds each section's rows to that folder in list order,
// buildLife calls life({ a, st }) in list order (early ones first; st = the stands context, null without trees-bearing layers on),
// and pt(on) runs when the scene switches to / from the path tracer. A new layer = one file + one line here.
import tracks from './features/tracks.js';
import under from './features/wells.js';
import plants from './features/plants.js';
import floor from './features/floor.js';
import wind from './features/wind.js';
import weather from './features/weather.js';
import frost from './features/frost.js';

export const FEATURES = [tracks, under, plants, floor, wind, weather, frost];
// one section of every entry's defaults or limits, merged (a fresh object)
export const featSec = (part, sec) => Object.assign({}, ...FEATURES.map(f => f[part]?.[sec]));
