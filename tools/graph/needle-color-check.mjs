/* The needle cards' colour (live/needleCut.js) must exist in every pass: the shadow pass swaps in a material without a colour. Usage: node tools/graph/needle-color-check.mjs */
import * as THREE from 'three/webgpu';
import { needleColor } from '../../src/live/needleCut.js';
const m = new THREE.MeshStandardNodeMaterial({ color: 0x336633 }), clone = new THREE.MeshStandardNodeMaterial({ color: 0x112233 }), shadow = new THREE.NodeMaterial(), bad = [];
const ok = (c, t) => (console.log((c ? 'ok   ' : 'FAIL ') + t), c || bad.push(t));
const val = material => { const r = needleColor(m); r.updateReference({ material }); r.setNodeType?.('color'); r.updateValue(); return r.node.value; };
ok(shadow.color === undefined, 'the shadow material has no colour (the case under test)');
ok(val(shadow)?.equals?.(m.color), 'shadow pass: the card\'s own colour');
ok(val(clone)?.equals?.(clone.color), 'a clone keeps its own colour');
process.exit(bad.length ? 1 : 0);
