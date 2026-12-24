/* Sun and sky light balance for a sun that is really on. One pure function, read by the editor (graph/sinks/sky.js, main.js), Live (LQSKY, the GI cache's sun and the hemisphere stand-in) and Render
   (the env map's intensity and the sun light), so they cannot differ.
   Physics: a clear sky gives less sky light than an overcast one (and it is bluer), while the sun brings the rest of the light: on snow in the sun the sky is 15-30 % of the total, not 70 %. With the sun at
   intensity I and elevation e a flat surface gets I sin(e) / pi from it against about 0.8 from the overcast sky (k = 1): a full shadow then darkens snow by only ~28 % (clear day: 70-80 %, hazy sun 40-60 %).
   The ramp: nothing up to intensity 1.45 (every preset scene and mood is at most 1.4: they stay the same to the last digit), full at 2 (the cap), and nothing below 10 degrees of elevation, full from 30.
   At full the sky light is x0.629 and bluer, and the sun light x(1 + 0.8 (1 - 0.629) / (I sin e / pi)) so the total on flat snow holds (the exposure holds); the user's sun setting is unchanged, the gain is
   on the light only. */
const sstep = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
export const SKY_FULL = 0.629;
export const balance = (I, elevDeg) => {
 const s = sstep(1.45, 2, I) * sstep(10, 30, elevDeg);
 const sky = 1 - (1 - SKY_FULL) * s;
 const flat = (I * Math.sin(Math.max(0, elevDeg) * Math.PI / 180)) / Math.PI;
 const sun = s > 0 && flat > 1e-3 ? Math.min(2.2, 1 + (0.8 * (1 - sky)) / flat) : 1;
 const t = [1 - 0.06 * s, 1 - 0.02 * s, 1 + 0.07 * s], L = t[0] * 0.2126 + t[1] * 0.7152 + t[2] * 0.0722; /* bluer, same luminance */
 return { s, sky, sun, tint: t.map(v => v / L) };
};
/* the sky light factor for the state S (S.sun), for the places that set scene.environmentIntensity from S.sky.intensity */
export const envK = S => balance(S.sun?.intensity ?? 0, S.sun?.elev ?? 0).sky;
