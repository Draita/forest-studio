# src/macro: 10 km macro world

Reads: [docs/giant-forest-plan.md](../../docs/giant-forest-plan.md) (the design and phase list); `src/terrainField.js` for the detail-window height field.
Does: chunked macro terrain (`chunkgrid`, `chunks`, `height`, `field`, `sample`), the million-tree forest (`forest`, `forestCore`, `trees`, workers), shadows and the wiring into the app (`wire`, `world`).
Writes: height and tree data for the detail window around the camera. Workers are lazy; keep `postMessage` payloads structured-cloneable.
Check: Live mode only (slow PC): open `#dev`, look at the Quick render, no console errors. No path-traced checks.
