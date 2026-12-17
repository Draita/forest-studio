// Live camera-move recorder: each scene's preset camera held still, then strafed, dollied and turned, one Live frame per step.
// Runs inside the page at /#dev (needs window.fs); page.html calls it when run.py gets --video. Frames land as
// <round>/<scene>_<move>/f000.png ... through sink.py; consistency.py turns them into mp4s and flicker / warp-error numbers.
const OUT = 'http://localhost:8794/';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const post = (path, body) => fetch(OUT + path, { method: 'POST', body });
const W = 960; // saved width: enough to see shimmer, small enough for ~900 PNGs a run
async function save(blob, path) {
 const im = await createImageBitmap(blob);
 const c = new OffscreenCanvas(W, Math.round((W * im.height) / im.width));
 c.getContext('2d').drawImage(im, 0, 0, c.width, c.height);
 await post(path, await c.convertToBlob({ type: 'image/png' }));
}
// a move gets the start pose (p = camera, t = target) and the step k, and poses the camera; 30 steps = 1 s of video
const MOVES = {
 still: () => {},
 strafe: (c, p, t, k, THREE) => {
  const r = new THREE.Vector3().subVectors(t, p).cross(c.up).normalize().multiplyScalar(0.05 * k); // 1.5 m/s sideways
  c.position.copy(p).add(r);
  return t.clone().add(r);
 },
 dolly: (c, p, t, k, THREE) => {
  const f = new THREE.Vector3().subVectors(t, p).normalize().multiplyScalar(0.05 * k); // 1.5 m/s forward
  c.position.copy(p).add(f);
  return t.clone().add(f);
 },
 turn: (c, p, t, k, THREE) => {
  const a = THREE.MathUtils.degToRad(0.4 * k); // 12 deg/s pan
  const d = new THREE.Vector3().subVectors(t, p).applyAxisAngle(new THREE.Vector3(0, 1, 0), a);
  c.position.copy(p);
  return p.clone().add(d);
 }
};
export async function video(round, scenes, n = 60, settle = 40, moves = Object.keys(MOVES)) {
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
  await sleep(4000); // GI scene build
  if (window.__var) await (0, eval)('(async()=>{' + window.__var + '})()'); // run.py --var name=js: a variant, e.g. a different Live setting
  const c = fs.pcam;
  const p0 = c.position.clone();
  const t0 = fs.ctlC.target.clone();
  const f = name.replace(/\W+/g, '_');
  for (const m of moves) {
   const pose = k => {
    const t = MOVES[m](c, p0, t0, k, THREE) ?? t0;
    if (m === 'still') c.position.copy(p0);
    fs.ctlC.target.copy(t);
    c.lookAt(t);
    fs.ctlC.update();
   };
   pose(0);
   fs.lodNow();
   for (let i = 0; i < settle; i++) await fs.edSnap(); // GI cache, froxels and TRAA settle on the start pose
   const ts = performance.now();
   for (let k = 0; k < n; k++) {
    pose(k);
    if (k % 15 === 0) fs.lodNow(); // the app's own LOD tick needs requestAnimationFrame
    await save(await fs.edSnap(), `${round}/${f}_${m}/f${String(k).padStart(3, '0')}.png`);
   }
   log.push(`${name} ${m}: ${n} frames, ${((performance.now() - ts) / n).toFixed(0)} ms/frame incl. save`);
  }
  c.position.copy(p0);
  fs.ctlC.target.copy(t0);
  fs.ctlC.update();
  fs.setLq(false);
 }
 await post(`${round}/video.txt`, log.join('\n'));
 return log;
}
