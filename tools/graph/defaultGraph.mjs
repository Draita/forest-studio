/* The "default graph" the golden loop evaluates. For phase 0a: the example nodes. Later phases replace it with the real default world graph. */
export function buildDefaultGraph(G, reg) {
 const g = G.createGraph(7);
 G.add(g, 'field.noise', { id: 'hills', params: { res: 48, scale: 30 }, pos: [0, 0] }, reg);
 G.add(g, 'field.noise', { id: 'detail', params: { res: 48, scale: 6, octaves: 2 }, pos: [0, 200] }, reg);
 G.add(g, 'field.remap', { id: 'shape', params: { outMax: 20, curve: { pts: [[0, 0], [0.5, 0.2], [1, 1]] } }, pos: [250, 0] }, reg);
 G.add(g, 'field.math', { id: 'sum', params: { op: 'add' }, pos: [500, 0] }, reg);
 G.link(g, 'hills', 'field', 'shape', 'field', reg);
 G.link(g, 'shape', 'field', 'sum', 'a', reg);
 G.link(g, 'detail', 'field', 'sum', 'b', reg);
 return g;
}
