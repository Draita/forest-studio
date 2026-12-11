/*
 * budget.js - instance and recursion budgets.
 *
 *   const b = new Budget({ total: 200000, depth: 2 });
 *   const nb = b.forNode(nodeId);   // what a node sees as ctx.budget
 *   nb.left            instances still available
 *   nb.take(n)         returns how many of n you may emit (min(n, left)) and records them
 *   nb.used            this node's share
 *   nb.enter() / nb.exit()   recursion guard for Asset-in-Asset instancing (max b.depth levels); enter() -> false when exhausted
 *   b.charge(n, id)    re-charge a cached node's share; b.shares = Map(nodeId -> used)
 */
export class Budget {
 constructor({ total = 200000, depth = 2 } = {}) {
  this.total = total;
  this.depth = depth;
  this.spent = 0;
  this.shares = new Map();
 }
 get left() { return Math.max(0, this.total - this.spent); }
 charge(n, id) {
  this.spent += n;
  if (id !== undefined) this.shares.set(id, (this.shares.get(id) || 0) + n);
 }
 forNode(id) {
  const root = this;
  let level = 0;
  return {
   total: root.total,
   depth: root.depth,
   used: 0,
   get left() { return root.left; },
   take(n) {
    const k = Math.max(0, Math.min(n | 0, root.left));
    this.used += k;
    root.charge(k, id);
    return k;
   },
   enter() { return level < root.depth ? (level++, true) : false; },
   exit() { level = Math.max(0, level - 1); }
  };
 }
}
