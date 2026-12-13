/*
 * define.js - defineNode() and the parameter helpers (pure, no three.js).
 *
 * Parameter helpers (each returns a descriptor { param:true, type, widget, default, socketable, ...limits }):
 *   num(def, { min, max, step, unit, log, socketable })      widget 'slider'   type Number
 *   int(def, { min, max, unit, socketable })                 widget 'slider'   type Number, int:true
 *   enumOf(options, def = options[0], { socketable })        widget 'select'   type Enum
 *   bool(def, { socketable })                                widget 'toggle'   type Bool
 *   color(def = '#ffffff', { socketable })                   widget 'color'    type Color
 *   stroke()   widget 'draw' (type Stroke)   curve1d(pts)  widget 'curve' (Curve1D)   region(def)  widget 'ring' (Region)
 *   asset(def)  widget 'picker' (type Asset)
 *   rules()  widget 'rules' (type Rules { list: [{ on, name, by: 'height'|'dir', from, to, soft, lift, length, density, strength }] }): range adjustments of the limbs (lib/curves.js ruleW)
 *   every helper also takes an optional `label` (plain-words UI label; the table in ../labels.js is the fallback)
 *   `socketable` (default true except stroke/curve1d/region) means the parameter can also be turned into an input socket.
 *
 * defineNode({ id, title, domain, version = 1, cost = 'fast'|'slow'|'view'|'gpu', inputs, outputs, run(i, ctx), migrate?, examples?, time? })
 *   inputs   name -> T.Type (a socket) or a parameter helper result
 *   outputs  name -> T.Type;  run returns { outputName: value, ... }
 *   migrate(oldParams, oldVersion) -> newParams   called when a saved node has v < version
 *   examples [{ params, inputs?, expect(outputs) -> true | string }]   extra L2 test cases
 *   time     true for wind/sway nodes: ctx.time is set and part of the cache key
 *   tiled    true | halo in metres (true = 2): the node reads ctx.tile ({ x0, z0, x1, z1 } world rect) and only emits what lies inside it. Its cache key then
 *            holds the tile and only the Field cells of its inputs within the tile + halo, so a sculpt elsewhere leaves this tile cached (eval.js evaluateTiles)
 * Returns a frozen def with: id title domain version cost run migrate examples time
 *   ins  name -> { name, type:'Field', param:bool, desc }     params  name -> param descriptor     sockets  name -> T.Type
 *   outs name -> T.Type
 * ctx (see eval.js): { rng, seed, nodeId, budget, tile, time }
 */
import { T } from './types.js';

export const COST = ['fast', 'slow', 'view', 'gpu'];
const P = (type, widget, def, o) => ({ param: true, type, widget, default: def, socketable: true, ...o });
export const num = (def, o = {}) => P('Number', 'slider', def, { min: Math.min(0, def), max: Math.max(1, def * 2), step: 0.01, ...o });
export const int = (def, o = {}) => P('Number', 'slider', def, { min: Math.min(0, def), max: Math.max(10, def * 2), ...o, step: 1, int: true });
export const enumOf = (options, def = options[0], o = {}) => P('Enum', 'select', def, { options: [...options], ...o });
export const bool = (def = false, o = {}) => P('Bool', 'toggle', def, o);
export const color = (def = '#ffffff', o = {}) => P('Color', 'color', def, o);
export const stroke = (o = {}) => P('Stroke', 'draw', { pts: [] }, { socketable: false, ...o });
export const curve1d = (pts = [[0, 0], [1, 1]], o = {}) => P('Curve1D', 'curve', { pts }, { socketable: false, ...o });
export const region = (def = T.Region.default, o = {}) => P('Region', 'ring', def, { socketable: false, ...o });
export const rules = (o = {}) => P('Rules', 'rules', { list: [] }, { socketable: false, ...o });
export const asset = (def = T.Asset.default, o = {}) => P('Asset', 'picker', def, o);

const isType = v => v && typeof v.id === 'string' && typeof v.check === 'function' && !v.param;

export function defineNode(d) {
 if (!d || typeof d.id !== 'string' || !d.id) throw new Error('defineNode: id required');
 const where = `defineNode(${d.id})`;
 if (typeof d.run !== 'function') throw new Error(`${where}: run() required`);
 const cost = d.cost || 'fast';
 if (!COST.includes(cost)) throw new Error(`${where}: cost must be one of ${COST}`);
 const ins = {};
 const params = {};
 const sockets = {};
 for (const [name, v] of Object.entries(d.inputs || {})) {
  if (v && v.param === true) {
   params[name] = v;
   ins[name] = { name, type: v.type, param: true, desc: v };
  } else if (isType(v)) {
   sockets[name] = v;
   ins[name] = { name, type: v.id, param: false, desc: v };
  } else throw new Error(`${where}: input '${name}' must be a T.Type or a param helper`);
 }
 const outs = {};
 for (const [name, v] of Object.entries(d.outputs || {})) {
  if (!isType(v)) throw new Error(`${where}: output '${name}' must be a T.Type`);
  outs[name] = v;
 }
 return Object.freeze({
  id: d.id,
  title: d.title || d.id,
  domain: d.domain || d.id.split('.')[0],
  version: d.version || 1,
  cost,
  time: !!d.time,
  tiled: d.tiled === true ? 2 : +d.tiled || 0,
  ins,
  params,
  sockets,
  outs,
  run: d.run,
  migrate: d.migrate || null,
  examples: d.examples || []
 });
}

/* default parameter values of a def (fresh copies) */
export const defaultParams = def => {
 const o = {};
 for (const [k, p] of Object.entries(def.params)) o[k] = JSON.parse(JSON.stringify(p.default));
 return o;
};
