// the art-grade presets (plain data; the home screen's scene list reads them without the engine)
export const ART = {
 'Overcast photo': {
  mono: 0,
  sepia: 0,
  contrast: 1.05,
  bright: 1.03,
  lift: 0.07,
  liftTint: '#9fbbe3',
  tint: '#f3e4cf',
  tintAmt: 0.07,
  paper: 0,
  grain: 0.22,
  vignette: 0.22,
  soft: 0.3,
  ca: 0.6
 },
 'Return Home': { mono: 1, sepia: 0.22, contrast: 1.12, bright: 1.04, lift: 0.07, tint: '#c7b59b', tintAmt: 0.22, paper: 0, grain: 0, vignette: 0 },
 'Snowfall Silver': { mono: 1, sepia: 0, contrast: 1.04, bright: 1.07, lift: 0.1, tint: '#a9b5bd', tintAmt: 0.15, paper: 0, grain: 0, vignette: 0 },
 'Etching': { mono: 1, sepia: 0.08, contrast: 1.6, bright: 1.02, lift: 0.03, tint: '#9a8c74', tintAmt: 0.18, paper: 0, grain: 0, vignette: 0 },
 'Foggy Field': { mono: 0.85, sepia: 0.2, contrast: 0.9, bright: 0.96, lift: 0.12, tint: '#6d7666', tintAmt: 0.3, paper: 0, grain: 0, vignette: 0 },
 'Colour film': { mono: 0, sepia: 0.06, contrast: 1.06, bright: 1.02, lift: 0.04, tint: '#ffffff', tintAmt: 0, paper: 0, grain: 0, vignette: 0 },
 'Clean': { mono: 0, sepia: 0, contrast: 1, bright: 1, lift: 0, tint: '#ffffff', tintAmt: 0, paper: 0, grain: 0, vignette: 0 },
 /* minimal fine-art b&w: full mono through a yellow filter, deep blacks, clean whites (no paper, grain or vignette) */
 'Fog minimal': { mono: 1, filter: 'yellow', sepia: 0, contrast: 2, hiCon: 1.1, pivot: 0.78, bright: 1.02, lift: 0, tint: '#ffffff', tintAmt: 0, paper: 0, grain: 0.1, vignette: 0.15 }
};
for (const k in ART) ART[k].filter ??= 'none';
for (const k in ART) ART[k].pivot ??= 0.5;
for (const k in ART) ART[k].hiCon ??= ART[k].contrast; // contrast above the pivot; = contrast keeps the old symmetric curve // tone the contrast turns about (film.js gradeCurve); .5 = the old curve // lens filter of the b&w (film.js BW); every preset sets it, so switching looks resets it
