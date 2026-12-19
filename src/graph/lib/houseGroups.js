/*
 * houseGroups.js - the house groups (every src/graph/groups/*.json with a "house" block; the built-in ones written by tools/graph/houseGroups.mjs) as the source of every 'building' layer.
 * The house counterpart of treeGroups.js. Pure (no three.js): migrate.js, the checks and main.js share it.
 *
 *   HOUSES = { key: template graph }  HOUSE_LIST = keys     key = the file name: 'house-cottage'
 *   kindOf(p) -> key                  the layer's group: p.house (a group key) wins over its style's 'house-<style>'
 *   houseParts(p) -> { nodes, links, exposed, name }   the group's nodes with the layer's sliders applied, then its node edits p.gp[nodeId]
 *   growHouse(p, ground) -> BuildingSpec | null       evaluates the group; ground = { sample(x, z) } in the house's own frame (world y), or null
 *   p.fp = [[x, z], ...]               a drawn outline (house-local metres): the fp node becomes building.drawnFootprint (phase 3, main.js 'Draw outline')
 *   editHouse(p, local, key, value)   a panel edit of the layer node (local = null) or of one of its group nodes (p.gp[local][key]); local '@part' = a part card's style dropdown
 *   swapPart(p, slot, style)          take the shape | walls | roof part from another style (null = the layer's own); p.parts = { shape, walls, roof }
 *   slotOf(node) -> slot | null       the part group a node belongs to (ground and out stay in the house group itself)
 *
 * A part swap sets the `style` param of the part's stage nodes (footprint + mass, facade, roof) to the donor style; the spec keeps the layer's style for the mesh, with spec.looks = { walls, roof } for the swapped materials (gen/buildings.js).
 * The layer's own sliders (KIND.building.p: style, shape, w, d, floors, roof, pitch, overhang, party, seed) set the matching node params first, so old layers grow as before; a node edit in p.gp wins.
 */
import { createGraph, add, link } from '../core/graph.js';
import { Evaluator } from '../core/eval.js';
import { registry } from '../core/registry.js';
import { TiledField } from '../core/tiles.js';
import { setExternal } from './externals.js';

let files = {};
try {
 files = import.meta.glob('../groups/*.json', { eager: true, import: 'default' });
} catch {
 /* plain Node: no glob */
 const fs = globalThis.process?.getBuiltinModule?.('node:fs');
 const dir = new URL('../groups/', import.meta.url);
 if (fs) for (const f of fs.readdirSync(dir)) if (f.endsWith('.json')) files[f] = JSON.parse(fs.readFileSync(new URL(f, dir), 'utf8'));
}
export const HOUSES = {};
for (const [f, t] of Object.entries(files)) if (t?.house) HOUSES[f.split('/').pop().slice(0, -5)] = t;
export const HOUSE_LIST = Object.keys(HOUSES);
const clone = o => JSON.parse(JSON.stringify(o));
export const STYLE_OF = k => HOUSES[k]?.house.style;
/* part slot -> its stage nodes (ids of the template) */
const SLOT = { shape: ['fp', 'mass'], walls: ['facade'], roof: ['roof'] };
export const SLOTS = Object.keys(SLOT);
export const slotOf = n => SLOTS.find(sl => SLOT[sl].includes(n.id)) || null;

export const kindOf = p => (p.house && HOUSES[p.house] ? p.house : HOUSES['house-' + p.style] ? 'house-' + p.style : 'house-plasterTown');

/* layer slider -> [node, param, value]; the same defaults as makeBuildingSpec */
const fromLayer = p => [
 ['fp', 'style', p.style || 'plasterTown'],
 ['mass', 'style', p.style || 'plasterTown'],
 ['facade', 'style', p.style || 'plasterTown'],
 ['roof', 'style', p.style || 'plasterTown'],
 ['fp', 'shape', p.shape || 'auto'],
 ['fp', 'w', p.w || 0],
 ['fp', 'd', p.d || 0],
 ['fp', 'seed', p.seed | 0],
 ['mass', 'floors', p.floors || 0],
 ['mass', 'jetty', p.jetty ?? -1],
 ['mass', 'groundH', p.groundH || 0],
 ['mass', 'partyMask', p.party | 0],
 ['roof', 'type', p.roof || 'auto'],
 ['roof', 'pitch', p.pitch || 0],
 ['roof', 'overhang', p.overhang ?? -1]
];

export function houseParts(p = {}) {
 const t = HOUSES[kindOf(p)];
 const gr = Object.values(t.groups)[0];
 const nodes = clone(t.nodes);
 const by = Object.fromEntries(nodes.map(n => [n.id, n]));
 /* a drawn house (p.fp = its outline, house-local [[x, z], ...]): the footprint node is building.drawnFootprint on that ring */
 if (p.fp?.length >= 3 && by.fp) Object.assign(by.fp, { type: 'building.drawnFootprint', params: { style: by.fp.params.style, ring: { pts: p.fp.map(q => [q[0], q[1]]) }, seed: 1 } });
 for (const [id, k, v] of fromLayer(p)) if (by[id] && k in by[id].params) by[id].params[k] = v;
 for (const sl of SLOTS) if (p.parts?.[sl]) for (const id of SLOT[sl]) if (by[id]) by[id].params.style = p.parts[sl];
 for (const n of nodes) Object.assign(n.params, p.gp?.[n.id] || {});
 const own = p.style || 'plasterTown';
 return { nodes: nodes.map(n => ({ ...n, slot: slotOf(n) })), links: clone(t.links), exposed: clone(gr.exposed), name: gr.name, refs: Object.fromEntries(SLOTS.map(sl => [sl, p.parts?.[sl] || own])) };
}

/* the host's sampler as a Field (building.mass checks `instanceof TiledField`); nx 2 so groundRange does not read it as "no ground" */
class HostGround extends TiledField {
 constructor(fn) {
  super({ nx: 2, nz: 2 });
  this.fn = fn;
 }
 sample(x, z) {
  return this.fn(x, z);
 }
}

export function growHouse(p, ground = null) {
 const { nodes, links } = houseParts(p);
 const g = createGraph(p.seed | 0);
 for (const n of nodes) add(g, n.type, { id: n.id, params: n.params, pos: n.pos }, registry);
 for (const l of links) link(g, l.from[0], l.from[1], l.to[0], l.to[1], registry);
 /* ponytail: a fresh evaluator per house (a house is a few ms; main.js caches the result by its settings); keep one per group if edits feel slow */
 setExternal('houseGround', ground ? new HostGround((x, z) => ground.sample(x, z)) : null);
 const r = new Evaluator(g, { reg: registry }).evaluate({ seed: g.seed });
 setExternal('houseGround', null);
 if (Object.keys(r.errors).length) console.warn('house group', r.errors);
 const spec = r.out.get('out')?.spec;
 if (!spec) return null;
 /* the mesh looks of the layer's own style; a swapped walls / roof part brings its own materials */
 spec.style = p.style || 'plasterTown';
 const looks = Object.fromEntries(['walls', 'roof'].filter(sl => p.parts?.[sl]).map(sl => [sl, p.parts[sl]]));
 if (Object.keys(looks).length) spec.looks = looks;
 return spec;
}

export function editHouse(p, local, key, value) {
 if (local === '@part') return swapPart(p, key, value);
 if (!local) {
  p[key] = value;
  return;
 }
 (p.gp ??= {})[local] = { ...(p.gp[local] || {}), [key]: value };
}

export function swapPart(p, slot, style) {
 const o = { ...(p.parts || {}) };
 if (style && style !== 'keep' && style !== (p.style || 'plasterTown') && SLOT[slot]) o[slot] = style;
 else delete o[slot];
 if (Object.keys(o).length) p.parts = o;
 else delete p.parts;
}
