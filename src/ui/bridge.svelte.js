// main.js owns the editor state; panels re-read it whenever main.js bumps `ui.v` (or sets a status field)
export const ui = $state({ v: 0, view: '', xy: '', hint: '', sp: false, saves: [], toast: null });
