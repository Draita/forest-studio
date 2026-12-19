// Shared by Inspire and the forest generator, and free of engine imports (the New scene dialog loads this before the engine): seeded-draw helpers, and the sky palettes, tree pools and mood table of moods.json.
import D from './moods.json' with { type: 'json' };
export const rg = (r, [a, b]) => a + (b - a) * r(), ri = (r, v) => Math.round(rg(r, v)), pk = (r, a) => a[r() * a.length | 0], f1 = (x, n = 2) => +x.toFixed(n);
export const SKY = D.sky; // top, horizon, fog
export const { CON, BIR, MIX, BRD, SHORE } = D.pools;
// per mood: ranges are [min, max], all inside LIM. exp: render exposure (optional; drawn last, so the other moods keep their draws). sh: subject tree height (m, default [16, 22]). tsn: subject tree snow (default [.2, .45]; more plasters the trunk and banks its foot). clouds: [cover, dark, streak] ranges (optional, drawn after exp). bare: no rock scatter or stump/log prop (their dice still roll). nat: nature amount (ground life: debris, stumps, ferns). con: share of conifer stands, br: broadleaf pool (a pools name or a species list); dens: tree count factor; gap: half-width of the middle gap as a share of the visible half-width
export const M = Object.fromEntries(Object.entries(D.moods).map(([k, m]) => [k, typeof m.br === 'string' ? { ...m, br: D.pools[m.br] } : m]));
export const MOODS = Object.keys(M);
