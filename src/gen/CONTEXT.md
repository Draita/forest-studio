# src/gen: procedural generators

Reads: parameters `p` from `src/state.js`; seed via `mul(p.seed)`.
Does: builds trees, props, plants, life, snow, LOD, people poses, streets and buildings as three.js geometry. Registered as `builders[kind]` in `src/main.js`. `trees.js` is a library (leaf textures, ez-tree, snags), not a graph node.
Writes: meshes and materials only. No state of its own.
Check: deterministic for a fixed seed; place objects with the rendered height `Ht`; `py tools/claude_pipeline.py local`, then a Live visual look.
