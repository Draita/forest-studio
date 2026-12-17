/*
 * viz - live sketches on node cards: every module in this folder default-exports { nodeType: params -> SVG markup (viewBox 0 0 200 80) }.
 * Drawn from the params alone (no graph run), so a sketch follows every slider tick. Hidden per node type, remembered in localStorage.
 */
const mods = Object.values(import.meta.glob(['./*.js', '!./index.js'], { eager: true }));
const reg = Object.assign({}, ...mods.map(m => m.default || {}));
const KEY = 'fs.vizOff';
const off = new Set(JSON.parse((typeof localStorage !== 'undefined' && localStorage.getItem(KEY)) || '[]'));
export const hasViz = type => !!reg[type];
export const vizShown = type => !!reg[type] && !off.has(type);
export const vizToggle = type => {
 off.has(type) ? off.delete(type) : off.add(type);
 try { localStorage.setItem(KEY, JSON.stringify([...off])); } catch {}
};
/* optional drag on a sketch: a module's named export drag { nodeType: (params at pointer-down, x, y, x0, y0) -> { param: value } } in viewBox units */
const drg = Object.assign({}, ...mods.map(m => m.drag || {}));
export const hasDrag = type => !!drg[type];
export const vizDrag = (type, p, x, y, x0, y0) => {
 try { return drg[type]?.(p || {}, x, y, x0, y0) || null; } catch { return null; }
};
export const vizOf = (type, params) => {
 try { return reg[type]?.(params || {}) || ''; } catch { return ''; }
};
