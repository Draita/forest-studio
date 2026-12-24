/*
 * signText - the words of the modern shop signs (data: styles/modernLook.json "sign"). Plain module (no three.js, no canvas) so geometry code and the node checks can use it;
 * propmats.js draws the atlas from SIGN_WORDS. Cell k of the atlas holds word k: white capitals on transparent, left aligned, cap height capK x the cell height,
 * so a quad's uv range follows from the word's advance width (the `adv` table, em fractions of the bold sans capitals).
 */
import ML from '../graph/nodes/building/styles/modernLook.json' with { type: 'json' };

const S = ML.sign;
/* every word of every shop type, in atlas order: { t: type name, w: text } */
export const SIGN_WORDS = Object.entries(S.words).flatMap(([t, L]) => L.map(w => ({ t, w })));
export const SIGN_ATLAS = { w: S.cellW, h: S.cellH * SIGN_WORDS.length, cell: S.cellH, capK: S.capK, pad: S.pad, font: S.font };
/* advance width of a text in em */
export const signEm = text => [...text].reduce((a, c) => a + (S.adv[c] ?? S.adv._), 0);
/* shop type name -> word indices */
const BY = {};
SIGN_WORDS.forEach((x, i) => (BY[x.t] ||= []).push(i));
/* em width of word k, box padding included */
export const wordEm = k => signEm(SIGN_WORDS[k].w) + 2 * S.pad;
/* word index of shop type `t` for a hash draw r in [0,1), only words up to maxEm wide (default any) */
export const signWord = (t, r, maxEm = 99) => {
 const L0 = BY[t] || BY[Object.keys(BY)[0]];
 const L = L0.filter(k => wordEm(k) <= maxEm);
 const l = L.length ? L : L0;
 return l[Math.min(l.length - 1, Math.floor(r * l.length))];
};
/* a quad showing word k with capital height cap (m): { w, h (m), u1, v0, v1 } = size in metres and the uv box of the word (u 0..u1, v v0..v1; canvas y runs down, texture flipY) */
export function signQuad(k, cap) {
 const em = cap / 0.716;
 const pxEm = (S.cellH * S.capK) / 0.716;
 const wEm = wordEm(k);
 const H = SIGN_WORDS.length;
 return { w: wEm * em, h: (S.cellH * em) / pxEm, u1: (wEm * pxEm) / S.cellW, v0: 1 - (k + 1) / H, v1: 1 - k / H };
}
