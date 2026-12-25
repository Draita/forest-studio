/* Screen-space probe final gather (Lumen style) for the Live pipeline, in TSL compute.
 * Ideas: SimLumen (ShawnTSH1229, MIT, https://github.com/ShawnTSH1229/SimLumen): screen probes on depth, octahedral
 *   radiance per probe, structured importance sampling (BRDF x last-frame lighting), spatial filter, SH, per-pixel
 *   integration of the nearby probes. Wright, "Lumen: Real-Time Global Illumination in Unreal Engine 5", SIGGRAPH 2022.
 * Reimplemented from the descriptions; no HLSL copied.
 *
 * Contract (all buffers are those of the frame that was just rendered: call update() AFTER the scene pass):
 *   depthNode / colorNode / velocityNode: TextureNodes of the scene pass; normalNode: node with .sample(uv) -> view-space unit normal in .xyz.
 *   cache.sample(posW, nrmW) -> vec3 world radiance (DDGI); null -> ambient.
 *   cache.far(posW, dir) -> vec3 radiance a ray that met nothing brings back from its end point (optional; default sample(posW, -dir)).
 *   bvhTrace(origin, dir, maxT) -> { hit, t, radiance } (object or TSL struct); null -> skipped.
 *   cache.ofs / cache.traceOfs(): a ray that leaves the screen is queued for the cache's BVH tracer (gi.js dg_ofs) and its texel rewritten with the result (merge).
 *   thinNode: 0..1 per pixel, thin foliage cards: part of their irradiance comes from the other side (cache.u.thin).
 * Rays carry the fog: radiance = T * L_hit + (1 - T) * L_fog (cache.fogT / cache.fogL, the froxel's law), so shadows inside fog get the haze's fill light.
 * node = indirect diffuse radiance per pixel (irradiance / PI): multiply by albedo and add.
 * Per frame: probe every 16 px, 8x8 octahedral radiance, ~32 rays (importance-picked texels), 3x3 probe filter, L1 SH.
 */
import * as THREE from 'three/webgpu';
import {
  Fn, Loop, If, Break, bool, select, float, vec2, vec3, vec4, ivec2, uvec2, uniform, instanceIndex, texture, textureStore, hash,
  getViewPosition, getScreenPosition, screenUV, normalize, dot, max, min, abs, floor, clamp, exp, pow, mix, length, smoothstep, any, uint, atomicAdd, atomicStore
} from 'three/tsl';

const CELL = 16; /* px between screen probes, as Lumen: 8 cost 4x the rays and filter work for the same low-frequency light */
const NT = 64; /* octahedral texels per probe (8x8) */
const RAYS = 64;
const STEPS = 16;
const CW0 = 320;
const CH0 = 180; /* probe-grid capacity: 2560x1440 */
const MAXL = 4; /* firefly cap: lamps and lit windows already light by their own lights, a ray that hits one only adds a soft bounce (24 let one lucky ray flash a whole 16 px cell as a white blob) */
const DW = (4 * Math.PI) / NT; /* texel solid angle (octahedral map is near uniform) */
const Y0 = 0.282095;
const Y1 = 0.488603;

const mkTex = (w, h, type) => {
  const t = new THREE.StorageTexture(w, h);
  t.type = type;
  t.minFilter = t.magFilter = THREE.NearestFilter;
  t.generateMipmaps = false; /* read with load() at level 0 only: three gave every StorageTexture a full mip chain (+33% VRAM) */
  return t;
};
const ld = (t, x, y) => texture(t).load(ivec2(x, y));
const lum = c => dot(c, vec3(0.2126, 0.7152, 0.0722));
const pick = (r, k) => (typeof r.get === 'function' ? r.get(k) : r[k]);
/* octahedral square [0,1]^2 -> unit direction (Cigolle et al. 2014, "A Survey of Efficient Representations for Independent Unit Vectors") */
const octDec = Fn(([e]) => {
  const f = e.mul(2).sub(1);
  const z = float(1).sub(abs(f.x)).sub(abs(f.y));
  const t = max(z.negate(), 0);
  return normalize(vec3(f.x.add(select(f.x.greaterThanEqual(0), t.negate(), t)), f.y.add(select(f.y.greaterThanEqual(0), t.negate(), t)), z));
});
const texC = t => vec2(t.mod(8), floor(t.div(8))).add(0.5).div(8);
const texXY = (t, cx, cy) => [cx.mul(8).add(t.mod(8)), cy.mul(8).add(floor(t.div(8)))];
/* structured importance weight: cosine x last-frame radiance of that direction (floor keeps unseen directions alive) */
const wgt = (cs, h) => max(cs, 0).mul(clamp(lum(h), 0, 4).add(0.3));

export function screenProbes({ renderer, cam, depthNode, normalNode, colorNode, velocityNode, cache = null, bvhTrace = null, thinNode = null, cap = 1, cell = CELL, store = null }) {
  /* store (Live idea 2, shared probes): main.js hands the still and the moving pipeline of one view the same object. The first to build fills it with the probe
     textures and the ping-pong counter, the other uses them, so the probe history carries across a still / moving switch instead of starting cold. That only
     holds when both put their probes on the same screen grid: the moving pipeline passes cell = 16 x its resolution scale (8 at half size), the same probe
     spacing on screen. Its probe work is then the still one's, not a quarter of it (the LQG governor counts it in the moving frame time). The textures go
     with the last user (refs). Capacity: the grid of the buffer at build in cells, never below CW0 x CH0 */
  /* perf-live: cap scales the grid capacity with the pipeline's resolution scale (the moving Live pipeline draws at half size: 2560x1440 x 0.5 is its limit, as 2560x1440 is the full one's); 59 -> 15 MB of radiance textures there */
  /* never below the drawing buffer at build: past the cap the grid stopped at CW x CH and the rest of the frame read the edge probes */
  const bs = renderer.getDrawingBufferSize(new THREE.Vector2());
  const st = store ?? {};
  if (!st.refs) Object.assign(st, { CW: Math.max(Math.ceil(CW0 * (store ? 1 : cap)), Math.ceil(bs.x / cell)), CH: Math.max(Math.ceil(CH0 * (store ? 1 : cap)), Math.ceil(bs.y / cell)), n: 0, tex: null });
  st.refs = (st.refs || 0) + 1;
  const { CW, CH } = st;
  const ofs = cache?.ofs ?? null; /* gi.js: the off-screen ray queue on the cache's BVH tracer */
  const ambient = uniform(new THREE.Color(0.3, 0.38, 0.5));
  const maxT = uniform(24);
  const frame = uniform(0, 'uint');
  /* hash() takes a uint: the seeds are built in uint, where they wrap. As floats (probe * 4 + frame * 100003) they lost their low bits within seconds, so neighbouring
     probes and the x / y / gate draws of one probe shared a seed, and past frame 42 949 (12 min of Live) every seed clamped to 2^32 - 1: one jitter for all probes, never changing */
  const seed = k => instanceIndex.mul(uint(4)).add(frame.mul(uint(100003))).add(uint(k));
  const pw = uniform(1);
  const ph = uniform(1);
  const res = uniform(new THREE.Vector2(1, 1));
  const V = uniform(cam.matrixWorldInverse);
  const P = uniform(cam.projectionMatrix);
  const PI = uniform(cam.projectionMatrixInverse);
  const W = uniform(cam.matrixWorld);
  st.tex ??= {
    meta: [0, 1].map(() => mkTex(CW * 3, CH, THREE.FloatType)) /* per probe: [pos, valid] [nrm, viewDepth] [prevCell.xy, histValid, pdfTotal] */,
    rad: [0, 1].map(() => mkTex(CW * 8, CH * 8, THREE.HalfFloatType)),
    sh: mkTex(CW * 6, CH, THREE.FloatType) /* per probe: 4 SH coeffs (rgb), [pos, valid], [nrm, viewDepth] */
  };
  const { meta, rad, sh } = st.tex;

  const D = uv => depthNode.sample(uv).r;
  const vpos = uv => getViewPosition(uv, D(uv), PI);
  const toW = v => W.mul(vec4(v, 1)).xyz;
  const nW = uv => normalize(W.mul(vec4(normalNode.sample(uv).xyz, 0)).xyz);
  const isSky = d => (renderer.reversedDepthBuffer ? d.lessThan(1e-6) : d.greaterThan(0.999999));
  const probe = () => {
    const i = instanceIndex.toFloat();
    const y = floor(i.add(0.5).div(pw)); /* +0.5: i / pw in f32 can land just under k at exact multiples */
    return [i, i.sub(y.mul(pw)), y];
  };
  const inGrid = (x, y) => x.greaterThanEqual(0).and(y.greaterThanEqual(0)).and(x.lessThan(pw)).and(y.lessThan(ph));

  /* A: place a probe on depth, find its history probe (velocity), build the importance normaliser */
  const passA = (r, w) =>
    Fn(() => {
      const [, px, py] = probe();
      /* fixed sub-cell position per probe (no frame in the seed): a re-rolled spot let a probe at a depth edge land on foliage one frame and snow the next, its history was rejected and it came back as one noisy sample = a one-frame block */
      const pix = vec2(px, py).add(vec2(hash(instanceIndex.mul(uint(4))), hash(instanceIndex.mul(uint(4)).add(uint(1)))).mul(0.8).add(0.1)).mul(cell);
      const uv = min(pix.div(res), vec2(0.9999));
      const ok = pix.x.lessThan(res.x).and(pix.y.lessThan(res.y)).and(isSky(D(uv)).not());
      const vp = vpos(uv);
      const pos = toW(vp);
      const n = nW(uv);
      const vd = vp.z.negate();
      const v = velocityNode.sample(uv).xy;
      const pc = floor(uv.sub(vec2(v.x, v.y.negate()).mul(0.5)).mul(res).div(cell)); /* velocity = ndc(cur) - ndc(prev) */
      const pin = inGrid(pc.x, pc.y);
      const cx = clamp(pc.x, 0, pw.sub(1));
      const cy = clamp(pc.y, 0, ph.sub(1));
      const m0 = ld(meta[r], cx.mul(3), cy);
      const m1 = ld(meta[r], cx.mul(3).add(1), cy);
      const dp = pos.sub(m0.xyz);
      const hv = ok
        .and(pin)
        .and(m0.w.greaterThan(0.5))
        .and(abs(dot(m1.xyz, dp)).lessThan(vd.mul(0.03).add(0.05)))
        .and(dot(n, m1.xyz).greaterThan(0.85))
        .and(length(dp).lessThan(vd.mul(0.06).add(0.1)));
      const tot = float(0).toVar();
      If(hv, () => {
        Loop(NT, ({ i: k }) => {
          const t = k.toFloat();
          const [tx, ty] = texXY(t, cx, cy);
          tot.addAssign(wgt(dot(n, octDec(texC(t))), ld(rad[r], tx, ty).rgb));
        });
      });
      /* w = 0 invalid, else 1 + age in frames (max 8): the gather and filter weight a probe by age, so a fresh one-sample probe barely counts */
      textureStore(meta[w], uvec2(px.mul(3), py), vec4(pos, select(ok, select(hv, min(m0.w, 8).add(1), float(1)), float(0))));
      textureStore(meta[w], uvec2(px.mul(3).add(1), py), vec4(n, vd));
      textureStore(meta[w], uvec2(px.mul(3).add(2), py), vec4(cx, cy, select(hv, float(1), float(0)), tot));
    })();

  /* C: one thread per probe texel: importance-gated ray (screen march -> BVH -> cache), temporal blend with the reprojected history */
  const passC = (r, w) =>
    Fn(() => {
      const g = instanceIndex.toFloat();
      const pi = floor(g.div(NT));
      const t = g.sub(pi.mul(NT));
      const py = floor(pi.add(0.5).div(pw));
      const px = pi.sub(py.mul(pw));
      const m0 = ld(meta[w], px.mul(3), py);
      const m1 = ld(meta[w], px.mul(3).add(1), py);
      const m2 = ld(meta[w], px.mul(3).add(2), py);
      const pos = m0.xyz;
      const n = m1.xyz;
      const vd = m1.w;
      const hv = m2.z.greaterThan(0.5);
      const tc = texC(t);
      const d = octDec(tc.add(vec2(hash(seed(7)), hash(seed(8))).sub(0.5).mul(0.9 / 8)));
      const cs = dot(n, octDec(tc));
      const [hx, hy] = texXY(t, m2.x, m2.y);
      const hr = ld(rad[r], hx, hy).rgb;
      const p = select(hv, clamp(wgt(cs, hr).mul(RAYS).div(max(m2.w, 1e-3)), 0.125, 1), float(1));
      const go = m0.w.greaterThan(0.5).and(cs.greaterThan(0.02)).and(hash(seed(9)).lessThan(p));
      const L = vec3(0).toVar();
      If(go, () => {
        const o = pos.add(n.mul(vd.mul(0.004).add(0.03)));
        const hit = bool(false).toVar();
        const off = bool(false).toVar(); /* left the screen (or passed behind the camera) before it hit: what it meets is not in the frame */
        const huv = vec2(0).toVar();
        const j0 = hash(seed(10));
        Loop(STEPS, ({ i: k }) => {
          /* geometric steps: fine near the surface, coarse far away (cheap stand-in for a depth hierarchy) */
          const tt = float(0.1).mul(pow(maxT.div(0.1), k.toFloat().add(j0).div(STEPS)));
          const vp = V.mul(vec4(o.add(d.mul(tt)), 1)).xyz;
          const uv = getScreenPosition(vp, P);
          If(uv.x.lessThan(0).or(uv.x.greaterThan(1)).or(uv.y.lessThan(0)).or(uv.y.greaterThan(1)).or(vp.z.greaterThan(-0.05)), () => {
            off.assign(true);
            Break();
          });
          const dz = vpos(uv).z.sub(vp.z); /* > 0: ray is behind the visible surface */
          If(dz.greaterThan(0.02).and(dz.lessThan(tt.mul(0.4).add(0.2))).and(dot(nW(uv), d).lessThan(0.2)), () => {
            hit.assign(true);
            huv.assign(uv);
            Break();
          });
        });
        const fogged = (c, b) => {
          if (!cache?.fogT) return c;
          const T = cache.fogT(o, b);
          return c.mul(T).add(cache.fogL(d).mul(T.oneMinus()));
        };
        If(hit, () => {
          L.assign(fogged(colorNode.sample(huv).rgb, toW(vpos(huv))));
        }).Else(() => {
          const e = o.add(d.mul(maxT));
          const far = () => (cache ? fogged(cache.far ? cache.far(e, d) : cache.sample(e, d.negate()), e) : ambient);
          if (bvhTrace) {
            const b = bvhTrace(o, d, maxT);
            If(pick(b, 'hit'), () => {
              L.assign(pick(b, 'radiance'));
            }).Else(() => {
              L.assign(far());
            });
          } else L.assign(far());
          /* off screen: queue the ray for the BVH (gi.js dg_ofs); far() stands in for it until the merge below replaces this texel, and when the queue is full */
          if (ofs)
            If(off, () => {
              const q = atomicAdd(ofs.n.element(0), uint(1));
              If(q.lessThan(uint(ofs.OFS)), () => {
                const [qx, qy] = texXY(t, px, py);
                ofs.req.element(q.mul(3)).assign(vec4(o, qx));
                ofs.req.element(q.mul(3).add(1)).assign(vec4(d, qy));
                ofs.req.element(q.mul(3).add(2)).assign(vec4(hr, select(hv, float(1), float(0))));
              });
            });
        });
        /* luminance clamp (keeps the hue): never above MAXL, and with history at most ~2x it, so new light still builds up over a few frames but a single-ray outlier can't pop */
        const lum = c => dot(c, vec3(0.2126, 0.7152, 0.0722));
        L.assign(select(any(L.notEqual(L)), vec3(0), min(L, vec3(MAXL * 4)))); /* a NaN ray (or an Inf, whose luminance cap below gives Inf x 0) never reaches the history */
        const cap = select(hv, min(lum(hr).mul(2).add(0.15), float(MAXL)), float(MAXL));
        L.mulAssign(min(cap.div(max(lum(L), 1e-4)), 1));
      });
      const out = select(go, select(hv, mix(hr, L, 0.25), L), select(hv.and(cs.greaterThan(0.02)), hr, vec3(0)));
      const [wx, wy] = texXY(t, px, py);
      textureStore(rad[w], uvec2(wx, wy), vec4(out, 1));
    })();

  /* E: 3x3 probe spatial filter (plane + normal weights) folded into the L1 SH projection */
  const passE = w =>
    Fn(() => {
      const [, px, py] = probe();
      const m0 = ld(meta[w], px.mul(3), py);
      const m1 = ld(meta[w], px.mul(3).add(1), py);
      const c = [0, 1, 2, 3].map(() => vec3(0).toVar());
      const ws = float(0).toVar();
      If(m0.w.greaterThan(0.5), () => {
        /* perf-live: the neighbour's meta loads and weight are taken once per neighbour, not once per texel (2 x 576 loads -> 2 x 9 per probe); same sums in the same order */
        for (let nb = 0; nb < 9; nb++) {
          const qx = px.add((nb % 3) - 1);
          const qy = py.add(Math.floor(nb / 3) - 1);
          const cx = clamp(qx, 0, pw.sub(1));
          const cy = clamp(qy, 0, ph.sub(1));
          const a0 = ld(meta[w], cx.mul(3), cy);
          const a1 = ld(meta[w], cx.mul(3).add(1), cy);
          const q = abs(dot(m1.xyz, a0.xyz.sub(m0.xyz))).div(m1.w.mul(0.03).add(0.05));
          const wt = select(inGrid(qx, qy).and(a0.w.greaterThan(0.5)), exp(q.mul(q).negate()).mul(pow(max(dot(m1.xyz, a1.xyz), 0), 8)).mul(a0.w.div(9)), float(0)).toVar();
          ws.addAssign(wt);
          If(wt.greaterThan(0), () => {
            Loop(NT, ({ i: k }) => {
              const t = k.toFloat();
              const [tx, ty] = texXY(t, cx, cy);
              const Lr = ld(rad[w], tx, ty).rgb.mul(wt);
              const d = octDec(texC(t));
              c[0].addAssign(Lr.mul(Y0));
              c[1].addAssign(Lr.mul(Y1).mul(d.y));
              c[2].addAssign(Lr.mul(Y1).mul(d.z));
              c[3].addAssign(Lr.mul(Y1).mul(d.x));
            });
          });
        }
      });
      const k = float(DW).div(max(ws, 1e-4));
      for (let j = 0; j < 4; j++) textureStore(sh, uvec2(px.mul(6).add(j), py), vec4(c[j].mul(k), 0));
      textureStore(sh, uvec2(px.mul(6).add(4), py), m0);
      textureStore(sh, uvec2(px.mul(6).add(5), py), m1);
    })();

  const passes = [0, 1].map(r => [passA(r, 1 - r), passC(r, 1 - r), passE(1 - r)].map(f => f.compute(1)));
  /* the off-screen queue: emptied before pass C fills it; after the cache traced it, each result replaces its texel's provisional value with the same history
     blend and clamps as pass C (the queue carries the history), before pass E filters the probes */
  const ofsReset = ofs && Fn(() => { atomicStore(ofs.n.element(0), uint(0)); })().compute(1);
  const merges =
    ofs &&
    [0, 1].map(r =>
      Fn(() => {
        const i = instanceIndex;
        If(i.lessThan(min(ofs.nR.element(0), uint(ofs.OFS))), () => {
          const a = ofs.req.element(i.mul(3));
          const b = ofs.req.element(i.mul(3).add(1));
          const h = ofs.req.element(i.mul(3).add(2));
          const hv = h.w.greaterThan(0.5);
          const lum = c => dot(c, vec3(0.2126, 0.7152, 0.0722));
          const L = ofs.res.element(i).xyz.toVar();
          L.assign(select(any(L.notEqual(L)), vec3(0), min(L, vec3(MAXL * 4))));
          const cap = select(hv, min(lum(h.xyz).mul(2).add(0.15), float(MAXL)), float(MAXL));
          L.mulAssign(min(cap.div(max(lum(L), 1e-4)), 1));
          textureStore(rad[1 - r], uvec2(a.w, b.w), vec4(select(hv, mix(h.xyz, L, 0.25), L), 1));
        });
      })().compute(ofs.OFS)
    );

  /* per pixel: bilinear over the 4 nearest probes, weighted by plane distance, normal and validity; ev(c0..c3, n) turns a probe's SH into the value
     (node: SH(n) -> irradiance / PI; radiance(d): the L1 radiance towards d) */
  const gather = ev => Fn(() => {
    const uv = screenUV;
    const vp = getViewPosition(uv, D(uv), PI);
    const pos = toW(vp);
    const n = nW(uv).add(1e-6); /* sky pixels: a zero normal would NaN downstream */
    const vd = vp.z.negate();
    /* the store was written after the previous frame's draw, so it is indexed by that frame's screen cells: look up at this pixel's previous position (passA's convention) */
    const v = velocityNode.sample(uv).xy;
    const f = uv.sub(vec2(v.x, v.y.negate()).mul(0.5)).mul(res).div(cell).sub(0.5);
    const b = floor(f);
    const fr = f.sub(b);
    const acc = vec3(0).toVar();
    const ws = float(0).toVar();
    const acc2 = vec3(0).toVar(); /* relaxed set: bilinear x cosine only, so a failed plane test falls back to nearby light, not a fixed colour */
    const ws2 = float(0).toVar();
    Loop(4, ({ i: k }) => {
      const o = vec2(k.toFloat().mod(2), floor(k.toFloat().div(2)));
      const qx = b.x.add(o.x);
      const qy = b.y.add(o.y);
      const cx = clamp(qx, 0, pw.sub(1));
      const cy = clamp(qy, 0, ph.sub(1));
      const a0 = ld(sh, cx.mul(6).add(4), cy);
      const a1 = ld(sh, cx.mul(6).add(5), cy);
      const q = abs(dot(a1.xyz, pos.sub(a0.xyz))).div(vd.mul(0.04).add(0.04));
      const bw = mix(fr.x.oneMinus(), fr.x, o.x).mul(mix(fr.y.oneMinus(), fr.y, o.y));
      const okp = inGrid(qx, qy).and(a0.w.greaterThan(0.5));
      const cs = max(dot(n, a1.xyz), 0);
      const cf = a0.w.div(9); /* age confidence: 1/9 for a probe that restarted this frame, 1 once it has 8 frames */
      const wt = bw.mul(select(okp, exp(q.mul(q).negate()).mul(pow(cs, 4)).mul(cf), float(0)));
      const wt2 = bw.mul(select(okp, cs.mul(cf).mul(exp(q.mul(q).mul(-0.1))), float(0))); /* soft depth weight: bright snow probes must not light dark foliage */
      const c0 = ld(sh, cx.mul(6), cy).rgb;
      const c1 = ld(sh, cx.mul(6).add(1), cy).rgb;
      const c2 = ld(sh, cx.mul(6).add(2), cy).rgb;
      const c3 = ld(sh, cx.mul(6).add(3), cy).rgb;
      const e = max(ev(c0, c1, c2, c3, n), 0);
      acc.addAssign(e.mul(wt));
      ws.addAssign(wt);
      acc2.addAssign(e.mul(wt2));
      ws2.addAssign(wt2);
    });
    const g2 = mix(ambient, acc2.div(max(ws2, 1e-4)), smoothstep(0, 0.05, ws2));
    return mix(g2, acc.div(max(ws, 1e-4)), smoothstep(0, 0.15, ws));
  })();
  /* L1 irradiance / PI: c0*Y0 + 2/3 * sum c1m*Y1m(n); a thin card: (1-k) E(n) + k E(-n) = c0 Y0 + (1-2k) odd */
  const node = gather((c0, c1, c2, c3, n) =>
    c0.mul(Y0).add(c1.mul(n.y).add(c2.mul(n.z)).add(c3.mul(n.x)).mul(Y1 * (2 / 3)).mul(thinNode && cache?.u ? float(1).sub(thinNode.mul(cache.u.thin).mul(2)) : 1))
  );
  /* the probes' radiance towards world direction d (L1: very soft, ~a hemisphere's blur): what a reflection ray that leaves the screen meets, off-screen
     trees and walls included (their rays are BVH traced), where the SSR has nothing (pipe.js) */
  const radiance = d => gather((c0, c1, c2, c3) => c0.mul(Y0).add(c1.mul(d.y).add(c2.mul(d.z)).add(c3.mul(d.x)).mul(Y1)));

  const sz = new THREE.Vector2();
  return {
    node,
    radiance,
    ambient,
    maxT,
    update() {
      if (renderer._initialized === false) return;
      renderer.getDrawingBufferSize(sz);
      res.value.copy(sz);
      const gw = Math.min(CW, Math.ceil(sz.x / cell));
      const gh = Math.min(CH, Math.ceil(sz.y / cell));
      pw.value = gw;
      ph.value = gh;
      frame.value = st.n & 0xffff;
      const [a, c, e] = passes[st.n & 1]; /* shared: the other pipeline's last update is this one's history half */
      a.count = gw * gh;
      c.count = gw * gh * NT;
      e.count = gw * gh;
      if (ofs) {
        renderer.compute([a, ofsReset, c]);
        if (cache.traceOfs()) renderer.compute(merges[st.n & 1]);
        renderer.compute(e);
      } else renderer.compute([a, c, e]);
      st.n++;
    },
    warm: () => st.n > 0 /* the store holds probes (from either pipeline) */,
    dispose() {
      if (!--st.refs) {
        for (const t of [...meta, ...rad, sh]) t.dispose();
        st.tex = null;
      }
      for (const p of [...passes.flat(), ofsReset, ...(merges || [])]) p?.dispose?.();
    }
  };
}
