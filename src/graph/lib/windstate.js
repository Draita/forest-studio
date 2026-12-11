/*
 * windstate.js - the world's current wind (the atmosphere.windField output), for everything that reacts to wind outside the tree shader: snowfall, blown snow, grass, fog drift.
 * Pure, no three.js. sinks/windsway.js setWind() writes it; consumers read windNow() (amp 1 and the default direction until a wind is set) or windAt(x, z, t), the same f(x, z, t) the tree shader and a path tracer sample.
 */
import { WIND_DEFAULT, windSig, windMask } from './windfn.js';

/* until a wind is set: the S.wind defaults (30 deg, strength 1), what the editor shows */
let cur = { ...WIND_DEFAULT(), dir: [Math.cos(Math.PI / 6), Math.sin(Math.PI / 6)] };
export const setWindNow = w => void (cur = { ...WIND_DEFAULT(), ...w });
export const windNow = () => cur;
/* amp at (x, z) with the Region / leeward shelter applied: what snowfall and weather scale their drift by (tree and grass shaders apply the same windMask) */
export const ampAt = (x, z) => cur.amp * windMask(cur, x, z);
export const windAt =(x, z, t) => windSig(cur, x, z, t);
