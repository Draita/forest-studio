// Shadow caster worker: { id, parts, alpha } in, { id, r } out (shadowTree.js; r null: no caster for this tree). Plain module worker, no DOM.
import { shadowTree } from './shadowTree.js';
self.onmessage = ({ data: { id, parts, alpha } }) => {
 let r = null;
 try { r = shadowTree({ parts, alpha }); } catch (e) { console.warn('shadow caster', e); }
 self.postMessage({ id, r }, r ? [r.pos.buffer, r.uv.buffer, r.idx.buffer, r.tex.buffer] : []);
};
