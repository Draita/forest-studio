/*
 * externals.js - named Fields the host (main.js) hands to a graph, e.g. the rendered terrain height and the river mask.
 * setExternal(name, field, rev) stores a TiledField; node `city.input` reads it. `rev` is a number or hash that changes whenever the Field
 * content does (it is a param of the node, so it is part of the node's cache key).
 */
const store = new Map();
export const setExternal = (name, field) => store.set(name, field);
export const getExternal = name => store.get(name);
export const clearExternals = () => store.clear();
