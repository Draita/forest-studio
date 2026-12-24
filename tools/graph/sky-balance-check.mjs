/* node tools/graph/sky-balance-check.mjs: the sun / sky balance (src/skyBalance.js): every preset unchanged, strong sun darkens a full shadow by 50-65 %, total on flat snow within 10 %. Model: flat snow
   gets 0.8 x sky intensity from an overcast-like sky and I sin(e) / pi from the sun (three's directional light with a Lambert surface). */
import { balance } from '../../src/skyBalance.js';
import { readFileSync } from 'node:fs';
const bad = [], ok = (c, m) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if (!c) bad.push(m); };
const flat = (I, e, k, g) => ({ sky: 0.8 * k, sun: (I * g * Math.sin(e * Math.PI / 180)) / Math.PI });
console.log('snow in sun / in full shadow: darkening of a full shadow, before -> after; total light change');
for (const e of [10, 30, 50]) for (const I of [0, 0.3, 1, 2]) {
 const b = balance(I, e), o = flat(I, e, 1, 1), n = flat(I, e, b.sky, b.sun), d0 = o.sun / (o.sun + o.sky), d1 = n.sun / (n.sun + n.sky), tot = (n.sun + n.sky) / (o.sun + o.sky);
 console.log(`e ${String(e).padStart(2)} I ${String(I).padEnd(3)}  shadow darker ${(d0 * 100).toFixed(1).padStart(5)} % -> ${(d1 * 100).toFixed(1).padStart(5)} %   total x${tot.toFixed(3)}   sky x${b.sky.toFixed(3)} sun x${b.sun.toFixed(3)}`);
 ok(Math.abs(tot - 1) <= 0.1, `e ${e} I ${I}: total within 10 % (x${tot.toFixed(3)})`);
 if (I === 2 && e === 30) ok(d1 >= 0.5 && d1 <= 0.65, `I 2, e 30: shadow ${(d1 * 100).toFixed(1)} % darker (50-65)`);
}
/* presets: scenes (src/scenes.js and its JSON), the sun presets of the random forest, the moods' sun ranges, the state default */
const P = [];
const sc = await import('../../src/scenes.js');
for (const [n, s] of Object.entries(sc.SCENES)) { const S = s.s ?? s; if (S.sun) P.push([`scene ${n}`, S.sun.intensity ?? 0, S.sun.elev ?? 18]); }
const sp = JSON.parse(readFileSync(new URL('../../src/gen/sunPresets.json', import.meta.url)));
for (const [n, v] of Object.entries(sp)) if (v.intensity != null) P.push([`sunPreset ${n}`, v.intensity, v.elev[1]]);
const mo = JSON.parse(readFileSync(new URL('../../src/gen/moods.json', import.meta.url))).moods;
for (const [n, v] of Object.entries(mo)) if (v.sun) P.push([`mood ${n}`, v.sun[1][1], v.sun[0][1]]);
P.push(['state default', 0.35, 18]);
let worst = 0;
for (const [n, I, e] of P) { const b = balance(I, e); worst = Math.max(worst, Math.abs(b.sky - 1), Math.abs(b.sun - 1), ...b.tint.map(v => Math.abs(v - 1))); console.log(n.padEnd(44), 'I', String(I).padEnd(5), 'elev', String(e).padEnd(4), 's', b.s.toFixed(3), 'sky x' + b.sky.toFixed(4), 'sun x' + b.sun.toFixed(4)); }
ok(worst === 0, `${P.length} presets: sky, sun and tint factors exactly 1 (largest deviation ${worst})`);
/* the sink itself: after a change of the sun alone (applySun, also in Render, where no frame corrects it) the sky's share, the sun and the Live sky are at the same balance as after a full apply */
{
 const THREE = await import('three/webgpu'), { apply } = await import('../../src/graph/sinks/sky.js');
 const sun = new THREE.DirectionalLight(), scene = new THREE.Scene(), log = [];
 const ctx = { scene, sun, sky: { update() {} }, bounce: new THREE.HemisphereLight(), BGI: { value: 1 }, LQSKY: { zenith: new THREE.Color(), horizon: new THREE.Color(), k: 1 }, sunU: { value: new THREE.Vector3() }, sunC: { value: new THREE.Color() }, aimSun() {}, tintFog() {}, dirty: k => log.push([k, scene.environmentIntensity]) };
 const env = (I, e) => ({ env: { sky: { top: '#8fa6c0', bottom: '#cfd8e2', exponent: 1, intensity: 1.3 }, sun: [0, Math.sin(e * Math.PI / 180), Math.cos(e * Math.PI / 180)], sunParams: { elev: e, azim: 180, intensity: I, color: '#fff3e2', visible: I > 0, castShadow: I >= 0.3 } } });
 apply(env(1, 50), ctx);
 for (const [I, e] of [[2, 50], [1, 50], [2, 5]]) {
  log.length = 0; apply(env(I, e), ctx, 'sun');
  const b = balance(I, e), want = 1.3 * b.sky, near = (a, c) => Math.abs(a - c) < 1e-9;
  ok(near(scene.environmentIntensity, want) && near(sun.intensity, I * b.sun) && near(ctx.LQSKY.k, want) && log.some(l => l[0] === 'env' && near(l[1], want)), `the sun alone set to I ${I}, e ${e}: sky x${(scene.environmentIntensity / 1.3).toFixed(3)} (${b.sky.toFixed(3)}), sun x${(sun.intensity / I).toFixed(3)} (${b.sun.toFixed(3)}), before the tracer reads them`);
 }
}
/* the Live fog's sky light (its sun is the balanced light itself) */
for (const f of ['froxel', 'gi']) ok(/fogS\.value\.copy\([^\n]*S\.sky\.intensity \* envK\(S\)/.test(readFileSync(new URL(`../../src/live/${f}.js`, import.meta.url), 'utf8')), `live/${f}.js: the fog's sky light carries the balance`);
console.log(bad.length ? 'FAILED: ' + bad.length : 'ALL OK'); process.exit(bad.length ? 1 : 0);
