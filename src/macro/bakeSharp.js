/* Render mode's baked ground (tracer.js) is read bilinearly at a texel of about a pixel. That read is a filter of its own: over all places between the texels a wave keeps sinc(f)^2 of its height (f = texels^-1), so 0.41 of one of 2 texels, 0.68 at 3
   and 0.81 at 4, on top of the picture's own pixel. Live draws the same rule at the pixel itself, so the cracks and ledges of 1 to 3 pixels were half as deep in Render. The bake is therefore pre-filtered with the inverse: a texel plus SHARP times what it stands out from its four neighbours. */
export const SHARP = 0.6, LIMIT = 0.3; /* LIMIT: at most this share brighter or darker: a texel of rock beside snow would go to black */
/* c, n: a texel's colour (linear) and normal (-1..1); around: [[colour, normal] of the four neighbours] */
export function sharpRule(c, n, around, k = SHARP) {
 const lum = v => v.x.mul(0.2126).add(v.y.mul(0.7152)).add(v.z.mul(0.0722)), mean = i => around.reduce((q, a) => (q ? q.add(a[i]) : a[i]), null).mul(0.25), l = lum(c).max(1e-4);
 return { color: c.mul(l.sub(lum(mean(0))).div(l).mul(k).clamp(-LIMIT, LIMIT).add(1)).clamp(0, 1), normal: n.add(n.sub(mean(1)).mul(k).clamp(-LIMIT, LIMIT)).normalize() };
}
