/*
 * astar.js - A* / Dijkstra on an implicit graph (pure).
 *   astar({ n, starts:[i..], goal:i=>bool, nbrs:i=>[[j,cost]..], h?:i=>number }) -> { path:[i..], cost } | null
 *   dijkstraAll({ n, sources:[i..], nbrs }) -> { d:Float64Array, parent:Int32Array }   (multi-source distances, parent -1 at sources)
 * Binary heap; h must be admissible (default 0 = Dijkstra).
 */
class Heap {
 constructor() {
  this.k = [];
  this.v = [];
 }
 get size() { return this.k.length; }
 push(key, val) {
  const k = this.k;
  const v = this.v;
  let i = k.length;
  k.push(key);
  v.push(val);
  while (i > 0) {
   const p = (i - 1) >> 1;
   if (k[p] <= key) break;
   k[i] = k[p];
   v[i] = v[p];
   i = p;
  }
  k[i] = key;
  v[i] = val;
 }
 pop() {
  const k = this.k;
  const v = this.v;
  const top = v[0];
  const lk = k.pop();
  const lv = v.pop();
  const n = k.length;
  if (n) {
   let i = 0;
   for (;;) {
    let c = 2 * i + 1;
    if (c >= n) break;
    if (c + 1 < n && k[c + 1] < k[c]) c++;
    if (k[c] >= lk) break;
    k[i] = k[c];
    v[i] = v[c];
    i = c;
   }
   k[i] = lk;
   v[i] = lv;
  }
  return top;
 }
}
export function astar({ n, starts, goal, nbrs, h = () => 0 }) {
 const g = new Float64Array(n).fill(Infinity);
 const par = new Int32Array(n).fill(-1);
 const done = new Uint8Array(n);
 const heap = new Heap();
 for (const s of starts) {
  g[s] = 0;
  heap.push(h(s), s);
 }
 while (heap.size) {
  const u = heap.pop();
  if (done[u]) continue;
  done[u] = 1;
  if (goal(u)) {
   const path = [];
   for (let x = u; x !== -1; x = par[x]) path.push(x);
   return { path: path.reverse(), cost: g[u] };
  }
  for (const [w, c] of nbrs(u)) {
   const t = g[u] + c;
   if (t < g[w]) {
    g[w] = t;
    par[w] = u;
    heap.push(t + h(w), w);
   }
  }
 }
 return null;
}
export function dijkstraAll({ n, sources, nbrs }) {
 const d = new Float64Array(n).fill(Infinity);
 const parent = new Int32Array(n).fill(-1);
 const done = new Uint8Array(n);
 const heap = new Heap();
 for (const s of sources) {
  d[s] = 0;
  heap.push(0, s);
 }
 while (heap.size) {
  const u = heap.pop();
  if (done[u]) continue;
  done[u] = 1;
  for (const [w, c] of nbrs(u)) {
   const t = d[u] + c;
   if (t < d[w]) {
    d[w] = t;
    parent[w] = u;
    heap.push(t, w);
   }
  }
 }
 return { d, parent };
}
