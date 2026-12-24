// the art-grade presets (plain data in art.json; the home screen's scene list reads them without the engine)
// looks: the slider values of each look. 'Fog minimal' = minimal fine-art b&w: full mono through a yellow filter, deep blacks, clean whites (no paper, grain or vignette)
// lens: per-look film/lens factors outside the sliders (film.js film): lens 0 = no lens (halation, soft corners), halation = its strength scale (default 1 each)
// bw: the b&w lens filters (film.js BW): grey = r·wr + g·wg + b·wb
import DATA from './art.json' with { type: 'json' };
export const ART = DATA.looks,
 LENS = DATA.lens,
 BW = DATA.bw;
for (const k in ART) ART[k].filter ??= 'none'; // lens filter of the b&w (film.js BW); every preset sets it, so switching looks resets it
for (const k in ART) ART[k].pivot ??= 0.5; // tone the contrast turns about (film.js gradeCurve); .5 = the old curve
for (const k in ART) ART[k].hiCon ??= ART[k].contrast; // contrast above the pivot; = contrast keeps the old symmetric curve
