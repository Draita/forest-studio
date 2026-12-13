/*
 * viz - live sketches on node cards: every module in this folder default-exports { nodeType: params -> SVG markup (viewBox 0 0 200 80) }.
 * Drawn from the params alone (no graph run), so a sketch follows every slider tick. Hidden per node type, remembered in localStorage.
 */
const mods = import.meta.glob(['./*.js', '!./index.js'], { eager: true, import: 'default' });
const reg = Object.assign({}, ...Object.values(mods).map(m => m || {}));
const KEY = 'fs.vizOff';
const off = new Set(JSON.parse((typeof localStorage !== 'undefined' && localStorage.getItem(KEY)) || '[]'));
export const hasViz = type => !!reg[type];
export const vizShown = type => !!reg[type] && !off.has(type);
export const vizToggle = type => {
 off.has(type) ? off.delete(type) : off.add(type);
 try { localStorage.setItem(KEY, JSON.stringify([...off])); } catch {}
};
export const vizOf = (type, params) => {
 try { return reg[type]?.(params || {}) || ''; } catch { return ''; }
};
