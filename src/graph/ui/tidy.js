// Tidy up the shown level of the node graph: columns follow the links (a node sits right of everything feeding it),
// each column stacks its cards by their measured height, so no card covers another. One undo step (moveNodes).
import { store, groupChain, moveNodes } from './store.svelte.js';

const GX = 60, GY = 28;
/* the card's own size (offset sizes ignore the canvas zoom); Svelte Flow's measured size, else a guess, before it is on screen */
const size = n => {
 const el = document.querySelector(`.svelte-flow__node[data-id="${CSS.escape(n.id)}"]`);
 return el?.offsetWidth ? [el.offsetWidth, el.offsetHeight] : [n.measured?.width ?? n.width ?? 240, n.measured?.height ?? n.height ?? 120];
};

/* true when two shown cards cover each other (a little touch is fine) */
export function overlaps(nodes) {
 const r = nodes.filter(n => !n.hidden).map(n => [n.position.x, n.position.y, ...size(n)]);
 for (let i = 0; i < r.length; i++)
  for (let j = i + 1; j < r.length; j++) {
   const [ax, ay, aw, ah] = r[i], [bx, by, bw, bh] = r[j];
   if (ax < bx + bw - 8 && bx < ax + aw - 8 && ay < by + bh - 8 && by < ay + ah - 8) return true;
  }
 return false;
}

export function tidy(nodes, edges) {
 const vis = nodes.filter(n => !n.hidden);
 if (vis.length < 2) return;
 const ids = new Set(vis.map(n => n.id)),
  ins = new Map(vis.map(n => [n.id, []]));
 for (const e of edges) if (ids.has(e.source) && ids.has(e.target) && e.source !== e.target) ins.get(e.target).push(e.source);
 /* column = longest path from a source; cycles stop after N passes */
 const col = new Map(vis.map(n => [n.id, 0]));
 for (let k = 0, ch = true; ch && k < vis.length; k++) {
  ch = false;
  for (const n of vis) for (const s of ins.get(n.id)) if (col.get(s) + 1 > col.get(n.id)) col.set(n.id, col.get(s) + 1), (ch = true);
 }
 const cols = [];
 for (const n of vis) (cols[col.get(n.id)] ??= []).push(n);
 const x0 = Math.min(...vis.map(n => n.position.x)),
  y0 = Math.min(...vis.map(n => n.position.y)),
  at = new Map();
 let x = x0;
 for (const c of cols.filter(Boolean)) {
  /* keep the order the user sees, nudged toward the cards that feed each one */
  const key = n => {
   const s = ins.get(n.id).filter(id => at.has(id));
   return s.length ? s.reduce((a, id) => a + at.get(id)[1], 0) / s.length : n.position.y;
  };
  c.sort((a, b) => key(a) - key(b));
  let y = y0;
  for (const n of c) at.set(n.id, [x, y]), (y += size(n)[1] + GY);
  x += Math.max(...c.map(n => size(n)[0])) + GX;
 }
 /* group cards move all their members by the same offset */
 const moves = [];
 for (const n of vis) {
  const [tx, ty] = at.get(n.id), dx = tx - n.position.x, dy = ty - n.position.y;
  if (!dx && !dy) continue;
  if (n.id.startsWith('g:')) {
   const g = n.id.slice(2);
   for (const m of store.g.nodes) if (groupChain(m.group).includes(g)) moves.push([m.id, m.pos[0] + dx, m.pos[1] + dy]);
  } else moves.push([n.id, tx, ty]);
 }
 moves.length && moveNodes(moves);
}
