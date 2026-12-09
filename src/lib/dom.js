// DOM and localStorage helpers shared by main.js and the ui modules
// element with properties and children
export const mk = (tag, props = {}, kids = []) => {
 const e = Object.assign(document.createElement(tag), props);
 e.append(...kids);
 return e;
};
// a blank canvas, w × h px
export const cvs = (width, height = width) => mk('canvas', { width, height });
// a saved list from localStorage ([] when missing or broken)
export const lsArr = k => {
 try {
  const a = JSON.parse(localStorage.getItem(k) || '[]');
  return Array.isArray(a) ? a.filter(Boolean) : [];
 } catch {
  return [];
 }
};
