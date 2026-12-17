// Writes every built-in preset of src/scenes.js to scenes/<name>.json (same format as a saved scene; the home screen's Open takes it). Run: node tools/export-scenes.mjs
import { writeFileSync } from 'node:fs';
import { SCENES } from '../src/scenes.js';
for (const [k, v] of Object.entries(SCENES)) writeFileSync(new URL('../scenes/' + k.replace(/[\\/:*?"<>|]+/g, '-') + '.json', import.meta.url), JSON.stringify({ u: 2, ...v }));
