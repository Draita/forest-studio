// Quick render: a still from Live. Warm-up frames settle the history buffers, then sub-pixel jittered frames (Halton 2,3) are averaged in linear light
// in a float target and go through the output transform once. The pipeline runs without TRAA (q.traa false), which would overwrite the jitter.
import * as THREE from 'three/webgpu';
import { texture, uniform } from 'three/tsl';
import LQ from './quality.json' with { type: 'json' }; /* quality tiers: quick presets, the slow-PC drop set and its gates, Live tuning */

/* on: the pipeline variant and the PRT hook in main.js's pass() are active; rec: frames are being added; q: pipe overrides (slow-PC fallback); n: frames added */
export const QK = { on: false, rec: false, q: {}, k: '', n: 0 };
/* s: size vs the canvas now; Final is capped at 2560x1440 by the screen-probe grid (screenprobes.js CH = 180) */
const PRESETS = LQ.quick.presets;
const SLOW = LQ.quick.slow; /* what the still drops when one Live frame takes over 250 ms (slowMs): GI, froxel (volFog stands in), SSGI */
const halton = (i, b) => {
 let f = 1;
 let r = 0;
 for (i++; i > 0; i = Math.floor(i / b)) {
  f /= b;
  r += f * (i % b);
 }
 return r;
};
let goodMs = 0; /* last Good run: Final is only offered after a Good that finished in under 60 s (finalGateMs); 0 = no Good run yet = not offered */
const [FW, FH] = LQ.quick.finalMax;
export const finalOk = () => goodMs > 0 && goodMs <= LQ.quick.finalGateMs;
/* 1+ Final: the size factor for a still from a cw x ch canvas. Capped by finalMax, by the device's largest 2D texture (every Live target is one) and by a
   GPU-memory estimate: finalBpp bytes per pixel over all the Live targets at that size (G-buffer MRT, history, froxel-free targets, SSGI, screen probes),
   kept under finalMemMB. The screen-probe grid is sized from the drawing buffer when the Final pipeline is built (screenprobes.js), so it grows with it */
export const stillScale = (preset, cw, ch, maxTex = 8192, w = 0, h = 0) => {
 const P = PRESETS[preset];
 const want = w ? w / cw : h ? h / ch : preset === 'final' ? Math.min(P.s, FW / cw, FH / ch) : P.s;
 const mem = Math.sqrt((LQ.quick.finalMemMB * 2 ** 20) / (LQ.quick.finalBpp * cw * ch));
 const s = Math.min(want, maxTex / cw, maxTex / ch, mem);
 return { s, w: Math.round(cw * s), h: Math.round(ch * s), mb: Math.round((LQ.quick.finalBpp * cw * ch * s * s) / 2 ** 20), capped: s < want - 1e-6 };
};

export function quickSetup({ renderer, PRT, S, pcam, overlay, canvas, pass, layout, compose, hud, wake, pre, ready, fog }) {
 const acc = new THREE.RenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false });
 const k = uniform(1);
 const quad = node => new THREE.QuadMesh(Object.assign(new THREE.MeshBasicNodeMaterial({ depthTest: false, depthWrite: false, transparent: true }), { colorNode: node }));
 const addQ = quad(texture(PRT.texture).mul(k));
 const outQ = quad(texture(acc.texture));
 /* the first frame replaces, the rest add (no clear needed): each is already scaled by 1/N */
 QK.add = () => {
  /* the first frame sizes the target; a later size change (resize, pane change) would mix two views */
  if (!QK.n) acc.setSize(PRT.width, PRT.height);
  else if (acc.width !== PRT.width || acc.height !== PRT.height) throw new Error('quick: the view changed');
  Object.assign(addQ.material, QK.n ? { blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneFactor } : { blending: THREE.NoBlending });
  renderer.setRenderTarget(acc);
  addQ.render(renderer);
  renderer.setRenderTarget(null);
  QK.n++;
 };
 return async function quick({ preset = 'good', w, h } = {}) {
  const P = PRESETS[preset];
  if (!P) throw new Error('quick: preset is draft, good or final');
  if (QK.on) throw new Error('quick: already running');
  if (preset === 'final' && !finalOk()) throw new Error(goodMs ? 'quick: Good took over 60 s here, Final is not offered' : 'quick: Final is offered after a Good render that finishes in under 60 s');
  const dev = renderer.backend.device;
  let moved = false; /* pre(): the shot camera's macro chunks and forest still changed */
  let stream = true; /* false after the settle loop: chunks and forest stay frozen through warm-up and accumulation */
  let stop = false;
  /* every loop (settle, probe, ready, warm-up, frames) runs through frame, so Esc cancels any of them */
  const frame = async () => {
   if (stop) throw new Error('quick: cancelled');
   moved = stream && !!pre?.();
   pass();
   await dev.queue.onSubmittedWorkDone();
  };
  const res0 = S.render.res;
  const shutter0 = S.cam.shutter;
  const asp0 = pcam.aspect; /* setViewOffset sets aspect = buffer w/h: put the pane's back after */
  const ov0 = overlay.visible;
  /* input is blocked while the still renders: every key is swallowed, Esc cancels */
  const onKey = e => {
   e.stopPropagation();
   e.preventDefault();
   if (e.key === 'Escape') stop = true;
  };
  const step = async (label, i, n) => {
   if (stop) throw new Error('quick: cancelled');
   hud(`Quick render ${preset}: ${label} ${i}/${n} (Esc cancels)`);
   await frame();
  };
  addEventListener('keydown', onKey, true);
  const t0 = performance.now();
  QK.on = true;
  QK.q = {};
  QK.k = '';
  QK.n = 0;
  try {
   S.cam.shutter = 0; /* camFx motion blur would read the jitter as motion */
   overlay.visible = false; /* the lin output mixes the overlay in */
   layout(); /* sets the ratio Live draws at rest (dpr, res, LOW): the buffer itself may sit at the half-size move scale */
   const rest = renderer.getDrawingBufferSize(new THREE.Vector2());
   const cw = rest.x;
   const ch = rest.y;
   const sz = stillScale(preset, cw, ch, dev.limits.maxTextureDimension2D, w, h);
   const s = sz.s;
   if (sz.capped) console.warn(`quick ${preset}: capped at ${sz.w}x${sz.h} (device max texture ${dev.limits.maxTextureDimension2D}, ~${sz.mb} MB of targets)`);
   S.render.res = res0 * s;
   layout();
   await frame(); /* builds the pipeline variant */
   /* the world streams around this camera first: until nothing is pending for 3 frames in a row, or 20 s (__streamMs: the audit tools run throttled, a second a frame, and need longer) */
   const ts = performance.now();
   for (let idle = 0; idle < 3 && performance.now() - ts < (globalThis.__streamMs ?? 20000); ) {
    await frame();
    idle = moved ? 0 : idle + 1;
   }
   stream = false;
   const t1 = performance.now();
   for (let i = 0; i < 3; i++) await frame();
   const ms = (performance.now() - t1) / 3;
   if (ms > (globalThis.__slowMs ?? LQ.quick.slowMs)) { /* __slowMs: the audit tools run throttled and still want the full picture */
    QK.q = SLOW;
    QK.k = 'slow';
    fog?.(); /* the editor haze (scene fog) stands in for the froxel fog */
    hud(`Slow GPU (${ms | 0} ms per frame): the still drops GI, fog volume and SSGI`);
    await frame();
   }
   await ready?.(frame); /* every tree grown, every impostor baked */
   for (let i = 0; i < P.warm; i++) await step('warm-up', i + 1, P.warm);
   const z = renderer.getDrawingBufferSize(new THREE.Vector2());
   k.value = 1 / P.n;
   QK.rec = true;
   for (let i = 0; i < P.n; i++) {
    pcam.setViewOffset(z.x, z.y, halton(i, 2) - 0.5, halton(i, 3) - 0.5, z.x, z.y);
    await step('frame', i + 1, P.n);
   }
   if (QK.n !== P.n) throw new Error('quick: the view changed');
   const v = renderer.getSize(new THREE.Vector2());
   renderer.setRenderTarget(null);
   renderer.setViewport(0, 0, v.x, v.y);
   renderer.setScissorTest(false);
   outQ.render(renderer); /* one output transform (tone map, encode) */
   await globalThis.__fsSync?.(); /* the no-browser renderer (tools/headless) copies the frame to the CPU here; in a browser this is one microtask, still the same task */
   const c = compose(canvas, true); /* same task: the canvas still holds the frame */
   const blob = await new Promise(r => c.toBlob(r, 'image/png'));
   const dt = performance.now() - t0;
   if (preset === 'good') goodMs = dt;
   console.log(`quick ${preset}: ${z.x}x${z.y}, ${P.warm}+${P.n} frames, ${(dt / 1000).toFixed(1)} s`);
   blob.ms = dt;
   blob.frameMs = ms | 0;
   blob.slow = !!QK.k;
   return blob;
  } finally {
   removeEventListener('keydown', onKey, true);
   QK.on = QK.rec = false;
   QK.q = {};
   QK.k = '';
   fog?.();
   pcam.clearViewOffset();
   pcam.aspect = asp0;
   pcam.updateProjectionMatrix();
   renderer.setRenderTarget(null);
   S.cam.shutter = shutter0;
   overlay.visible = ov0;
   S.render.res = res0;
   layout();
   hud('');
   wake();
  }
 };
}
