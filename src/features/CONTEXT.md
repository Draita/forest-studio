# src/features: optional layers

Reads: registry in `src/features.js`; rules in [architecture.md](../../.agents/skills/forest-studio/references/architecture.md#feature-registry).
Does: one file per layer (floor, frost, plants, tracks, weather, wells, wind, groundEnv) exporting `{ key, defaults, lim, gui, life, pt, early }`. Registry order sets saved key order and GUI row order.
Writes: a state section keyed by `key`; new switches default to off so old scenes do not change.
Check: add the entry to `FEATURES`; avoid top-level reads from `main.js` imports (circular-import TDZ); build passes.
