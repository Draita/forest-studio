// Animation timeline: scene time t (seconds) + a registry of systems that follow it. S.anim = { fps, dur, t, keys } is saved with the scene.
// Defaults leave scenes static: nothing runs until anim.set(t) is called (scrub, play or render), and t = 0 with no keys changes nothing.
// camera key: { t, pos: [x,y,z], target: [x,y,z], focal, focus, ease? }. Position and target follow a Catmull-Rom spline through the keys, eased in and out per segment.
export const animDef = () => ({ fps: 24, dur: 10, t: 0, keys: [] });
const ease = u => u * u * (3 - 2 * u), lerp = (a, b, u) => a + (b - a) * u;
// per-key interpolation into the next key (k.ease, optional; old saves have none = smooth): smooth eases in and out, linear keeps the speed, hold jumps at the next key
export const EASE = { smooth: ease, linear: u => u, hold: () => 0 };
const cr = (p0, p1, p2, p3, u) => p1 + .5 * (u * (p2 - p0) + u * u * (2 * p0 - 5 * p1 + 4 * p2 - p3) + u * u * u * (3 * (p1 - p2) + p3 - p0));
// camera pose at time t from the keys (sorted by t), or null with no keys. Holds the first / last key outside their range.
export function camAt(keys, t) {
 const K = [...keys].sort((a, b) => a.t - b.t), n = K.length; if (!n) return null;
 if (t <= K[0].t) return K[0]; if (t >= K[n - 1].t) return K[n - 1];
 let i = 0; while (K[i + 1].t < t) i++;
 const a = K[i], b = K[i + 1], u = (EASE[a.ease] ?? ease)((t - a.t) / (b.t - a.t)), p0 = K[Math.max(0, i - 1)], p3 = K[Math.min(n - 1, i + 2)], sp = k => [0, 1, 2].map(j => cr(p0[k][j], a[k][j], b[k][j], p3[k][j], u));
 return { t, pos: sp('pos'), target: sp('target'), focal: lerp(a.focal, b.focal, u), focus: lerp(a.focus, b.focus, u) };
}
// store-only zip (PNG is already compressed): files = [{ name, blob }]
export async function zip(files) {
 const crcT = Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ n >>> 1 : n >>> 1; return n >>> 0; }), parts = [], cd = []; let off = 0;
 for (const f of files) {
  const d = new Uint8Array(await f.blob.arrayBuffer()), nm = new TextEncoder().encode(f.name); let c = ~0; for (const x of d) c = crcT[(c ^ x) & 255] ^ c >>> 8; c = ~c >>> 0;
  const h = new DataView(new ArrayBuffer(30)); [[0, 0x04034b50, 4], [4, 20, 2], [14, c, 4], [18, d.length, 4], [22, d.length, 4], [26, nm.length, 2]].forEach(([o, v, s]) => s === 4 ? h.setUint32(o, v, true) : h.setUint16(o, v, true));
  const e = new DataView(new ArrayBuffer(46)); [[0, 0x02014b50, 4], [4, 20, 2], [6, 20, 2], [16, c, 4], [20, d.length, 4], [24, d.length, 4], [28, nm.length, 2], [42, off, 4]].forEach(([o, v, s]) => s === 4 ? e.setUint32(o, v, true) : e.setUint16(o, v, true));
  parts.push(h, nm, d); cd.push(e, nm); off += 30 + nm.length + d.length;
 }
 const sz = cd.reduce((a, x) => a + (x.byteLength ?? x.length), 0), end = new DataView(new ArrayBuffer(22)); end.setUint32(0, 0x06054b50, true); end.setUint16(8, files.length, true); end.setUint16(10, files.length, true); end.setUint32(12, sz, true); end.setUint32(16, off, true);
 return new Blob([...parts, ...cd, end], { type: 'application/zip' });
}
// frames (PNG blobs) -> WebM, played back into a canvas at fps and recorded in real time
export async function webm(frames, fps) {
 const bm = await createImageBitmap(frames[0]), c = Object.assign(document.createElement('canvas'), { width: bm.width, height: bm.height }), x = c.getContext('2d'), mime = ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'].find(m => MediaRecorder.isTypeSupported(m));
 if (!mime) throw new Error('This browser cannot record WebM');
 const rec = new MediaRecorder(c.captureStream(fps), { mimeType: mime, videoBitsPerSecond: Math.min(60e6, bm.width * bm.height * fps * .4) }), out = [], done = new Promise(r => rec.onstop = r); rec.ondataavailable = e => e.data.size && out.push(e.data); rec.start();
 try { for (const f of frames) { const b = await createImageBitmap(f), t = performance.now(); x.drawImage(b, 0, 0); b.close(); await new Promise(r => setTimeout(r, Math.max(0, 1000 / fps - (performance.now() - t)))); } } finally { if (rec.state !== 'inactive') rec.stop(); }
 await done; return new Blob(out, { type: 'video/webm' });
}
export const anim = {
 S: () => null, fns: new Map(), playing: false, loop: true, geo: false, prev: 0, busy: false, on: () => { }, /* on(): called after every time change (UI refresh) */
 init(getS) { this.S = getS; },
 register(name, fn) { this.fns.set(name, fn); }, unregister(name) { this.fns.delete(name); },
 set(t) { const A = this.S(); this.prev = A.t; A.t = Math.min(A.dur, Math.max(0, t)); this.geo = false; this.fns.forEach(f => f(A.t)); this.on(); return A.t; },
 play() {
  const A = this.S(); if (this.playing) return; this.playing = true; const tk = this.tk = (this.tk | 0) + 1; if (A.t >= A.dur) this.set(0); let last = performance.now(), acc = A.t;
  const tick = now => { if (!this.playing || this.tk !== tk) return; acc += (now - last) / 1000; last = now; if (acc > A.dur && !this.loop) { this.set(A.dur); return this.pause(); } if (acc > A.dur) acc %= A.dur || 1; const q = Math.floor(acc * A.fps) / A.fps; if (q !== A.t) this.set(q); requestAnimationFrame(tick); };
  requestAnimationFrame(tick); this.on();
 },
 pause() { this.playing = false; this.on(); },
 // render every frame: setFrame(i, t) positions the tracer and resolves when the frame is finished; grab() returns its PNG blob. Returns the file blob.
 async renderSeq({ fmt, setFrame, grab, progress, cancelled }) {
  const A = this.S(), n = Math.max(1, Math.round(A.dur * A.fps)), t0 = A.t, frames = []; this.busy = true;
  try {
   for (let i = 0; i < n; i++) { if (cancelled()) return null; progress(i, n); this.set(i / A.fps); await setFrame(i, i / A.fps); frames.push(await grab()); }
   progress(n, n, 'Encoding…'); const ext = fmt === 'webm' ? 'webm' : 'zip';
   return { ext, blob: fmt === 'webm' ? await webm(frames, A.fps) : await zip(frames.map((blob, i) => ({ name: `frame_${String(i + 1).padStart(4, '0')}.png`, blob }))) };
  } finally { this.busy = false; this.set(t0); }
 },
};
