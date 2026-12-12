/*
 * species.js - the tree species: every src/graph/groups/<key>.json with a "species" block is one. Dropping in such a file is all a new species needs
 * (see src/graph/groups/TREES.md, "Adding a species"). Pure, runs in Node too (no import.meta.glob there: the folder is read with node:fs).
 *
 *   TPL = { key: template graph }          SPECIES = { key: species block with defaults }
 *   speciesOf(preset) -> key | null         'Elm Large' -> 'elm', 'Bush 2' -> 'bush', 'Trellis' -> 'trellis'
 *   isConifer(preset)                       needle foliage (the species' "conifer")
 *   SPECIES_PRESETS                         'Name Large / Medium / Small' of every species with "heights" (the pickers add the ones they lack)
 *   SPECIES_REAL = { preset: m }            those presets' heights
 *
 * The block, all fields optional:
 *   name         'Oak'      the preset word (default: the key, capitalised)
 *   conifer      false      needle cards, conifer snow and materials
 *   heights      { Large, Medium, Small } m at scale 1; gives the species its three presets (without it the species is only a part / p.species option)
 *   twig         name       whose shoot spray texture the cards use (default: the name; an unknown one draws untextured cards)
 *   tint         [r, g, b]  card tint (default cool grey)
 *   spray        exponent   leaf spray size grows with (height / preset height) ^ spray (none: fixed size)
 *   cardArea     [a, b, c]  card area factors at .35, .6, 1.6 x the preset height (twig fit vs legacy)
 *   fewTips      false      keep the spray count on trees below the preset height
 *   heightBoost  .1         extra trunk height (x 1 + boost) on trees over ~9 m, the legacy crown overshoot (0 for shrubs)
 *   twigSnow     9          snow tufts on twigs grow up to x twigSnow on trees over 9 m
 *   limbSnow     0          snow rate on limbs grows by x 1 + limbSnow on trees over 9 m
 *   fork         { chance, above, leaders: [a, b], height: [base, span], angle, bend: [base, span], bendFrom: [h0, h1] }
 *                           a share of trees over `above` m split into co-dominant leaders (the oak); their upper limbs then reach out level
 */
let files = {};
try {
 files = import.meta.glob('../groups/*.json', { eager: true, import: 'default' });
} catch {
 /* plain Node: no glob */
 const fs = globalThis.process?.getBuiltinModule?.('node:fs');
 const dir = new URL('../groups/', import.meta.url);
 if (fs) for (const f of fs.readdirSync(dir)) if (f.endsWith('.json')) files[f] = JSON.parse(fs.readFileSync(new URL(f, dir), 'utf8'));
}

export const TPL = {};
export const SPECIES = {};
for (const [f, t] of Object.entries(files)) {
 if (!t?.species) continue;
 const key = f.split('/').pop().slice(0, -5);
 TPL[key] = t;
 SPECIES[key] = { name: key[0].toUpperCase() + key.slice(1), conifer: false, fewTips: false, heightBoost: 0.1, twigSnow: 9, limbSnow: 0, ...t.species };
 SPECIES[key].twig ??= SPECIES[key].name;
}
/* by preset word: 'Elm' -> 'elm' */
const BY_NAME = Object.fromEntries(Object.entries(SPECIES).map(([k, s]) => [s.name, k]));
export const speciesOf = preset => {
 const w = String(preset || '').split(' ')[0];
 return BY_NAME[w] ?? (SPECIES[w.toLowerCase()] ? w.toLowerCase() : null);
};
export const isConifer = preset => !!SPECIES[speciesOf(preset)]?.conifer;
/* a broadleaf tree with presets (not a shrub): the layers grow juvenile variants of it */
export const isBroadleaf = preset => {
 const s = SPECIES[speciesOf(preset)];
 return !!(s?.heights && !s.conifer);
};
export const SPECIES_REAL = {};
for (const s of Object.values(SPECIES)) for (const [z, h] of Object.entries(s.heights || {})) SPECIES_REAL[`${s.name} ${z}`] = h;
export const SPECIES_PRESETS = Object.keys(SPECIES_REAL);
