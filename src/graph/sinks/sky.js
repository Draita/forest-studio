/*
 * sinks/sky.js - applies the legacy.sky Env to the scene: sky texture callback, sun light, hemisphere bounce, Live GI sky colours, env intensity.
 * skyGen / applySky / applySun are moved here from main.js (lines 2894-3005) with the S.sky / S.sun reads replaced by the Env values
 * (outputs.env.sky, outputs.env.sunParams, outputs.env.sun); the maths is unchanged.
 *
 * ctx (from main.js): sky (SkyTexture), sun (DirectionalLight), bounce (HemisphereLight), scene, BGI (uniform), LQSKY, sunU, sunC (uniforms),
 *   aimSun, tintFog, dirty
 * apply(outputs, ctx, part = 'both')   part 'sky' = applySky, 'sun' = applySun, 'both' = sun then sky (one skyGen)
 */
import * as THREE from 'three/webgpu';
import { D2R } from '../../lib/util.js';
import { balance } from '../../skyBalance.js';
import SL from '../../gen/skyLook.json' with { type: 'json' };
import SW from '../../lib/skyWarm.json' with { type: 'json' };

const lumC = c => c.r * 0.2126 + c.g * 0.7152 + c.b * 0.0722;
const _sd = new THREE.Vector3();

function skyGen(env, ctx) {
 const { sky, sun, bounce, LQSKY } = ctx;
 const k = env.sky;
 const sp = env.sunParams;
 const bal = balance(sp.visible === false ? 0 : sp.intensity, sp.elev); /* the shared sun / sky balance (skyBalance.js): 1 everywhere except a strong, high sun */
 const tc = new THREE.Color(bal.tint[0], bal.tint[1], bal.tint[2]);
 const t = new THREE.Color(k.top);
 const b = new THREE.Color(k.bottom);
 const e = k.exponent;
 const o = new THREE.Color();
 let E = 0;
 for (let i = 0.5; i < 32; i++) {
  const y = i / 32;
  E += (lumC(o.lerpColors(b, t, ((y + 1) / 2) ** e)) * y) / 32;
 }
 const Lz = (E * 18) / 7;
 const tn = t.clone().multiplyScalar(1 / (lumC(t) || 1));
 const bn = b.clone().multiplyScalar(1 / (lumC(b) || 1));
 const d = sun.userData.dir;
 const sc = new THREE.Color(sp.color);
 const si = d && sp.intensity > 0 ? sp.intensity / k.intensity : 0;
 const sD = 0.01745;
 const sG = 0.0873;
 const sB = 0.26;
 const pD = (0.12 * si) / (6.2832 * sD * sD);
 const pG = (0.25 * si) / (6.2832 * sG * sG * 1.04);
 const pB = (0.08 * si) / (6.2832 * sB * sB * 0.7);
 const Rv = d && new THREE.Vector3(d.z, 0, -d.x).normalize();
 const Uv = d && new THREE.Vector3().crossVectors(d, Rv);
 const dh = d ? Math.hypot(d.x, d.z) || 1 : 1;
 const wt = 0.025 + 0.025 * Math.min(1, sp.intensity / 0.35);
 /* low sun: the extra horizon warmth (lib/skyWarm.json), smoothstep from fadeElev (0) down to lowElev (1) */
 const lk = Math.min(1, Math.max(0, (SW.fadeElev - sp.elev) / (SW.fadeElev - SW.lowElev)));
 const wb = SW.warm * lk * lk * (3 - 2 * lk);
 /* the cloud-lit sky: warmer toward the sun's azimuth, cooler opposite and at the zenith; sun through cloud: ~1 deg disc, ~5 deg aureole, faint ~15 deg glow (see main.js history) */
 sky.generationCallback = (polar, uv, coord, c) => {
  const sn = Math.sin(polar.phi);
  _sd.set(sn * Math.cos(polar.theta), Math.cos(polar.phi), sn * Math.sin(polar.theta));
  const y = Math.max(0, _sd.y);
  c.lerpColors(bn, tn, y ** (e / 1.5)).multiply(tc).multiplyScalar((Lz * (1 + 2 * y)) / 3);
  if (d) {
   const w = wt * (((_sd.x * d.x + _sd.z * d.z) / dh / (Math.hypot(_sd.x, _sd.z) || 1)) * (1 - y) ** 1.5 - 0.4 * y);
   const az = (_sd.x * d.x + _sd.z * d.z) / dh / (Math.hypot(_sd.x, _sd.z) || 1);
   const w2 = wb * (az > 0 ? az : az * SW.away) * (1 - y) ** SW.band; /* warm toward the sun, a little cool opposite */
   const L = lumC(c);
   c.r *= 1 + w + w2;
   c.g *= 1 + 0.3 * (w + w2);
   c.b *= 1 - 1.1 * (w + w2);
   c.multiplyScalar(L / (lumC(c) || 1));
  }
  if (si && _sd.y > -0.02) {
   const f = _sd.dot(d);
   const ax = Math.atan2(_sd.dot(Rv), f);
   const ay = Math.atan2(_sd.dot(Uv), f);
   const ph = Math.atan2(ay, ax);
   const gx = ax - 0.25 * sG;
   const w =
    (pD * Math.exp(-(ax * ax + ay * ay) / (2 * sD * sD)) +
     pG * (1 + 0.22 * Math.sin(2 * ph + 0.7) + 0.14 * Math.sin(3 * ph + 2.1)) * Math.exp(-((gx * gx) / 1.69 + (ay * ay) / 0.64) / (2 * sG * sG)) +
     pB * Math.exp(-((ax + 0.3 * sB) ** 2 + (ay + 0.15 * sB) ** 2 / 0.49) / (2 * sB * sB))) *
    Math.min(1, (_sd.y + 0.02) / 0.04);
   c.r += sc.r * w;
   c.g += sc.g * w;
   c.b += sc.b * w;
  }
 };
 sky.update();
 /* editor only: snow bounce hemisphere light (the tracer bounces for real) */
 const Es = Math.PI * Lz * k.intensity * bal.sky * 0.351;
 const Eu = sp.intensity * bal.sun * Math.max(0, Math.sin(sp.elev * D2R)) * 1.45 * 0.88;
 const g = bn
  .clone()
  .lerp(tn, 0.5)
  .multiplyScalar(Es / (lumC(bn.clone().lerp(tn, 0.5)) || 1))
  .add(sc.clone().multiplyScalar(Eu / (lumC(sc) || 1)))
  .multiply(new THREE.Color(0.965, 0.973, 0.98));
 LQSKY.zenith.copy(tn).multiply(tc).multiplyScalar(Lz);
 LQSKY.horizon.copy(bn).multiply(tc).multiplyScalar(Lz / 3);
 LQSKY.k = k.intensity * bal.sky;
 bounce.intensity = lumC(g);
 bounce.groundColor.copy(g.multiplyScalar(1 / (bounce.intensity || 1)));
}

const setSun = (env, ctx) => {
 const { sun } = ctx;
 const sp = env.sunParams;
 sun.userData.dir = new THREE.Vector3(...env.sun);
 ctx.aimSun();
 const bal = balance(sp.visible === false ? 0 : sp.intensity, sp.elev);
 sun.intensity = sp.intensity * bal.sun; /* the light carries the balance's gain, the setting stays what the user set */
 sun.color.set(sp.color);
 sun.visible = sp.visible;
 ctx.sunU.value.copy(sun.userData.dir);
 ctx.sunC.value.copy(sun.color).multiplyScalar(sp.intensity * bal.sun);
 sun.castShadow = sp.castShadow;
};

export function apply(outputs, ctx, part = 'both') {
 const env = outputs.env;
 if (part !== 'sky') setSun(env, ctx);
 skyGen(env, ctx);
 /* on a sun change too: the sky's share follows the sun, and Render reads it here only (no pass() sets it there) */
 ctx.scene.environmentIntensity = env.sky.intensity * balance(env.sunParams?.visible === false ? 0 : env.sunParams?.intensity ?? 0, env.sunParams?.elev ?? 0).sky;
 if (part !== 'sun') { ctx.scene.backgroundIntensity = env.sky.intensity; const si = env.sky.intensity; ctx.BGI.value = si * (si < SL.thr ? Math.min(SL.cap, SL.min / si) : 1); } /* dim ambient, brighter visible sky: gen/skyLook.json */
 ctx.tintFog();
 ctx.clouds?.();
 if (part !== 'sky') ctx.dirty('lights');
 ctx.dirty('env');
}

export function dispose() {
 /* sky texture, lights and uniforms belong to main.js */
}
