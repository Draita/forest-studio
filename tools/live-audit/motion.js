// Live camera-motion recorder: frames drawn the way the editor loop draws them while you move the camera, moving pipeline included
// (video.js captures through edSnap, which always forces the settled pipeline, so it never sees the moving one).
// Runs inside the page at /#dev; page.html calls it when run.py gets --motion. Frames land as <round>/<scene>_<seq>/f000.png ... and
// <round>/<scene>_<seq>/meta.json (per frame: moving pipeline on, pixel ratio, canvas width, ms); motion.py scores them.
// Sequences (30 steps = 1 s):
//  hold   settled view, camera still                       -> any change is flicker or a whole-image shift
//  micro  camera nudged 0.2 mm per frame (moving pipeline)  -> the moving pipeline on a view that does not change: jitter, shimmer
//  slow   pan (look around in place) at 1.5 deg/s           -> a slow drag: the image must glide evenly, not step or wobble
//  stop   orbit at 20 deg/s for 15 frames, then still       -> the hand-over to the settled pipeline: pop, shift, blank, re-converge
//  orbit  orbit at 20 deg/s                                 -> shimmer and crawl while moving (warp error)
const OUT = 'http://localhost:8794/';
const sleep = ms => new Promise(r => setTimeout(r, ms));
/* the sink drops a request now and then under a burst of uploads: retry */
const post = async (path, body) => {
 for (let i = 0; ; i++)
  try {
   return await fetch(OUT + path, { method: 'POST', body });
  } catch (e) {
   if (i > 4) throw e;
   await sleep(300 * (i + 1));
  }
};
/* saved width: 960 by default; run.py --capw 0 keeps the canvas size (the downscale averages the output dither and single-pixel edge flicker away, and re-quantizing it can band) */
const W0 = 960;
async function save(blob, path) {
 const W = window.__capW ?? W0;
 if (W === 0) return post(path, blob);
 const im = await createImageBitmap(blob);
 const c = new OffscreenCanvas(W, Math.round((W * im.height) / im.width));
 const x = c.getContext('2d');
 x.imageSmoothingQuality = 'high';
 x.drawImage(im, 0, 0, c.width, c.height);
 await post(path, await c.convertToBlob({ type: 'image/png' }));
}
const D = Math.PI / 180;
/* step k -> orbit angle (rad) and a sideways nudge (m) */
const SEQ = {
 hold: { n: 30, a: () => 0 },
 micro: { n: 40, a: () => 0, nudge: k => (k % 2) * 2e-4 },
 slow: { n: 60, a: k => 0.05 * D * k, pan: true },
 stop: { n: 60, a: k => 0.667 * D * Math.min(k, 15) },
 orbit: { n: 60, a: k => 0.667 * D * k }
};
export async function motion(round, scenes, settle = 60, seqs = Object.keys(SEQ), step = 40) {
 const fs = window.fs;
 const THREE = await import('three');
 const log = [];
 for (const name of scenes) {
  const st = structuredClone(fs.SCENES[name]);
  await fs.setMode('edit');
  fs.applyState(st);
  fs.setView('cam');
  await sleep(3000);
  fs.setLq(true);
  fs.lodNow();
  await sleep(4000);
  if (window.__var) await (0, eval)('(async()=>{' + window.__var + '})()');
  await fs.treesDone();
  await fs.lqReady?.(); /* the Live GI build: no Live frame (nor capture) is drawn while it runs */
  const c = fs.pcam,
   T = fs.ctlC.target,
   p0 = c.position.clone(),
   t0 = T.clone(),
   dev = fs.renderer.backend.device;
  const f = name.replace(/\W+/g, '_');
  /* the editor's own loop would draw frames in between ours (TRAA history, timing): pause it while recording */
  const loop = fs.renderer._animation?.getAnimationLoop?.();
  fs.renderer.setAnimationLoop(null);
  for (const s of seqs) {
   const q = SEQ[s];
   const pose = k => {
    const off = p0.clone().sub(t0).applyAxisAngle(c.up, q.a(k));
    if (q.pan) {
     /* turn in place: the target swings around the camera, every depth shifts alike, so the image should slide by the same px each step */
     c.position.copy(p0);
     T.copy(p0).sub(off);
     c.lookAt(T);
     fs.ctlC.update();
     return c.updateMatrixWorld();
    }
    c.position.copy(t0).add(off);
    if (q.nudge) c.position.add(new THREE.Vector3().crossVectors(off, c.up).normalize().multiplyScalar(q.nudge(k)));
    T.copy(t0);
    c.lookAt(T);
    fs.ctlC.update();
    c.updateMatrixWorld();
   };
   pose(0);
   fs.lodNow();
   /* settle on the start pose through the settled pipeline (no move for > hold ms first) */
   await sleep(400);
   for (let i = 0; i < settle; i++) (fs.frame(), i % 8 || (await dev.queue.onSubmittedWorkDone()));
   await dev.queue.onSubmittedWorkDone();
   await sleep(300);
   /* one capture first, not recorded: the first liveSnap of a scene compiled its capture path (a 15 s stall once), and the stalled frame's pair counted as a
      14-level flicker pop in the hold sequence */
   await fs.liveSnap();
   await dev.queue.onSubmittedWorkDone();
   const meta = [];
   let t = performance.now();
   for (let k = 0; k < q.n; k++) {
    pose(k);
    const b = await fs.liveSnap();
    meta.push({ k, ...fs.lqState(), ms: +(performance.now() - t).toFixed(1) });
    await save(b, `${round}/${f}_${s}/f${String(k).padStart(3, '0')}.png`);
    await dev.queue.onSubmittedWorkDone();
    const w = step - (performance.now() - t);
    if (w > 0) await sleep(w); /* one frame per step ms at most, as a real drag at that frame rate */
    t = performance.now();
   }
   await post(`${round}/${f}_${s}/meta.json`, JSON.stringify(meta));
   log.push(`${name} ${s}: ${q.n} frames, moving ${meta.filter(m => m.moving).length}`);
  }
  c.position.copy(p0);
  T.copy(t0);
  c.lookAt(T);
  fs.renderer.setAnimationLoop(loop ?? null);
  fs.setLq(false);
 }
 await post(`${round}/motion.txt`, log.join('\n'));
 return log;
}
