/* One needle rule for every conifer card (the scene's own trees, saplings, the 10 km map's near trees). Live averages jittered frames, so there a card's alpha is read as partial cover: a threshold per pixel and
   frame inside a band, over a mip one level sharper. The needle atlas is binary up close, but at 8 to 30 m a card already sits on a mip of 32 x 64 texels or less: a fixed cut there grew the twigs into holly
   leaves (0.24: 1.5 times the true cover), and a threshold over the whole 0..1 left small pines past 50 m as grey ghosts. The band keeps the middle of a spray solid and its edge see-through.
   The editor's raster has no such average and keeps the material's own cut, which the mips are made for (lib/tex.js coverTex) */
import { float, fract, frameId, hash, materialReference, mix, positionView, screenCoordinate, smoothstep, texture, uniform, vec4 } from 'three/tsl';
import N from './needleCut.json' with { type: 'json' };

/* a fixed white hash per pixel, and the same stepped by the golden ratio each frame */
export const LQN0 = fract(hash(screenCoordinate.x.add(screenCoordinate.y.mul(4099))));
export const LQN = fract(LQN0.add(float(frameId.mod(4096)).mul(0.6180339887)));
const LIVE = uniform(0);
export const needleLive = on => (LIVE.value = on ? 1 : 0);
export const isNeedle = m => !!m?.map?.userData.needle;
const z = positionView.z.negate(),
 near = smoothstep(N.soft[0], N.soft[1], z),
 far = smoothstep(N.far[0], N.far[1], z),
 band = mix(mix(float(N.near[0]), float(N.near[1]), far), mix(float(N.near[2]), float(N.near[3]), far), LQN);
/* alphaTestNode for a card whose hard cut is `at` */
export const needleCut = at => mix(float(at), mix(float(N.cut), band, near), LIVE);
const tex = map => texture(map).bias(LIVE.mul(N.bias));
/* the colour is read blurrier than the cover (N.cbias mips more): a sharp colour mip put single dark and single light texels (the twig brown, the pale stomata, the shaded sprigs) on a pixel each, near-black and white specks every 3 to 6 px; the cover keeps its sharp band */
const texC = map => texture(map).bias(LIVE.mul(N.bias + N.cbias));
/* the card's own colour (material colour x map) and cover. The cover goes to opacityNode and the colour's alpha stays 1: three multiplies the map's alpha by the colour node's for the shadow map, which squared it */
/* the colour of the material being drawn, or m's own when that has none: the shadow pass draws with a plain material without a colour, and reading it there stopped the whole frame */
const ownColor = m => {
 const r = materialReference('color', 'color');
 r.updateReference = s => (r.reference = s.material?.color ? s.material : m);
 return r;
};
export const needleColor = ownColor;
export const needleRgb = m => ownColor(m).rgb.mul(texC(m.map).rgb);
export const needleNodes = m => ({
 alphaTestNode: needleCut(m.alphaTest || m.userData.at || 0.35),
 colorNode: vec4(needleRgb(m), 1),
 opacityNode: tex(m.map).a
});
