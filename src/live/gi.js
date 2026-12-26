// DDGI: a dynamic world radiance cache for the live preview. Reimplements "Dynamic Diffuse Global Illumination with Ray-Traced Irradiance Fields"
// (Majercik, Guertin, Nowrouzezahrai, McGuire, JCGT 2019): probe grids, octahedral irradiance + depth-moment maps, Chebyshev visibility, hysteresis, infinite bounce.
// Rays run on the path tracer's own BVH and material buffers, using three-mesh-bvh's WGSL traversal (MIT, Garrett Johnson) through vendor/gpt's
// PathtracerBVHComputeData. Not verified in a browser yet (code-only commit).
//
// Layout: 3 camera-snapped cascades of 16x8x16 probes (spacing 2 / 8 / 32 m), toroidal addressing so scrolling moves no data (probes scrolled in are
// re-initialised: stamp != seen). A probe is stored as 8x8 octahedral irradiance (cosine-weighted mean radiance = E/pi, so `albedo * sample()` is the
// diffuse bounce) and 16x16 depth moments (mean, mean^2). The 1-texel border is emulated by a mirrored fetch in the bilinear tap, so no border pass is needed.
//
// Wiring (main.js):
//   const gi = ddgi({ renderer, scene, sun, sky })           // sun: THREE.DirectionalLight (or { dir, color, intensity }); sky: { zenith, horizon, k } colours, optional
//   each frame, after pt has a built scene:  gi.update(editCam, pt)    // pt = the WebGPUPathTracer; reads pt._bvhData and pt._shadingModel (main.js ensurePT, `pt = new WebGPUPathTracer`)
//   in a material: colorNode = ... .add(albedo.mul(gi.sample(positionWorld, normalWorld, cameraPosition.sub(positionWorld).normalize())))
import * as THREE from 'three/webgpu';
import { storage, uniform, globalId, Fn, float, exp, dot, abs, max, mix, smoothstep } from 'three/tsl';
import { wgslTagFn as W, contextProxy, contextProxyFn, rayStruct } from 'three-mesh-bvh/webgpu';
import { ComputeKernel } from 'gpt/webgpu/compute/ComputeKernel.js';
import { hitRecordStruct } from 'gpt/webgpu/nodes/structs.wgsl.js';
import { rngInit } from 'gpt/webgpu/nodes/random.wgsl.js';
import { FOGD, FKK, FB0, FTOP, FOGC } from '../fog.js';
import { fogDk, ambT, fxA, FXT } from './froxel.js';
import { S } from '../state.js';
import { envK } from '../skyBalance.js';
import { MF } from '../macro/field.js';

const DX = 16,
 DY = 8,
 DZ = 16,
 PP = DX * DY * DZ /* probes per cascade */,
 NC = 3,
 NP = PP * NC,
 RAYS = 128,
 IRN = 8,
 DPN = 16,
 SP = [2, 8, 32],
 HYST = 0.97,
 ROUND = 16 /* the bake is the dearest pass of a Live frame: 1/16 of the probes a frame keeps it to a few ms */,
 BAKE = ROUND * 80 /* frames of unchanged lighting until the probes freeze: with the running mean after a change (u.ramp) 80 rounds leave as little of the old light as 120 at a flat HYST */,
 FRESH = 16 /* traces a probe scrolled in by a camera move gets (a running mean) before it joins the normal rate, on consecutive frames when few came in */,
 HOLD = 24 /* rounds of a bake after which a moving camera puts the rest of it off */,
 FILL = 512 /* fresh probes traced a frame at most, about: the first fill of the whole grid is spread out instead of tracing every probe for 16 frames */,
 AMB = 0.05 /* the fog's ambient share follows the camera height: a smaller change than this does not start a new bake */,
 DEPTH_SHARP = 50,
 MAXD = 2.5 /* depth clamp, in probe spacings */,
 OFS = 65536 /* off-screen screen-probe rays traced a frame (dg_ofs) */;

export function ddgi({ renderer, scene, sun, sky, ground = null }) {
 const mk = (n, w, T = Float32Array) => new THREE.StorageBufferAttribute(new T(n * w), w);
 const irrA = mk(NP * IRN * IRN, 4),
  depA = mk(NP * DPN * DPN, 2),
  rayA = mk(NP * RAYS, 4),
  stampA = mk(NP, 1, Uint32Array),
  seenA = mk(NP, 1, Uint32Array),
  deadA = mk(NP, 1, Uint32Array) /* 1: buried below the terrain, never traced */,
  ageA = mk(NP, 1, Uint32Array) /* traces since the probe was scrolled in, up to 255 */,
  ofsReqA = mk(OFS * 3, 4) /* the screen probes' off-screen ray queue (dg_ofs): [org, texel x] [dir, texel y] [history rgb, history valid] */,
  ofsResA = mk(OFS, 4) /* its traced radiance, hit distance */,
  ofsNA = mk(1, 1, Uint32Array) /* rays queued this frame (atomic; may run past OFS) */;
 stampA.array.fill(1);
 const bind = (a, t, name, rw) => {
  const n = storage(a, t, a.count);
  n.setName(name);
  return rw ? n : n.toReadOnly();
 };
 const irrRW = bind(irrA, 'vec4', 'dg_irrW', 1),
  irrRO = bind(irrA, 'vec4', 'dg_irr'),
  depRW = bind(depA, 'vec2', 'dg_depW', 1),
  depRO = bind(depA, 'vec2', 'dg_dep'),
  raysRW = bind(rayA, 'vec4', 'dg_raysW', 1),
  raysRO = bind(rayA, 'vec4', 'dg_rays'),
  stampRO = bind(stampA, 'uint', 'dg_stamp'),
  seenRO = bind(seenA, 'uint', 'dg_seen'),
  seenRW = bind(seenA, 'uint', 'dg_seenW', 1),
  deadRO = bind(deadA, 'uint', 'dg_dead'),
  ageRO = bind(ageA, 'uint', 'dg_age'),
  ageRW = bind(ageA, 'uint', 'dg_ageW', 1),
  ofsReqRO = bind(ofsReqA, 'vec4', 'dg_ofsReq'),
  ofsResRW = bind(ofsResA, 'vec4', 'dg_ofsResW', 1),
  ofsNRO = bind(ofsNA, 'uint', 'dg_ofsN');
 /* the queue as the screen probes' TSL passes bind it (the same buffers) */
 const ofs = {
  OFS,
  req: storage(ofsReqA, 'vec4', ofsReqA.count),
  res: storage(ofsResA, 'vec4', ofsResA.count).toReadOnly(),
  n: storage(ofsNA, 'uint', 1).toAtomic(),
  nR: storage(ofsNA, 'uint', 1).toReadOnly()
 };
 const u = {
  cas: SP.map(s => uniform(new THREE.Vector4(0, 0, 0, s))) /* w starts at the spacing: 0 divided before the first update */ /* xyz: min-corner cell of the cascade, w: spacing */,
  batch: uniform(0, 'uint'),
  frame: uniform(0, 'uint'),
  rot: uniform(new THREE.Matrix3()),
  sunD: uniform(new THREE.Vector3(0, 1, 0)),
  sunL: uniform(new THREE.Vector3()),
  skyZ: uniform(new THREE.Color()),
  skyH: uniform(new THREE.Color()),
  fog: uniform(new THREE.Vector4()) /* FOGD, FKK, FB0, FTOP copied from fog.js: render-group uniforms don't update inside compute */,
  fogS: uniform(new THREE.Color()) /* the fog's sky-ambient in-scatter colour (froxel.js fogS x fxA x ambT): FOGC's light level without the sun's share */,
  fogA: uniform(new THREE.Color()) /* FOGC without tintFog's light level: the fog's albedo tint, for the sun term (froxel.js fogA) */,
  thin: uniform(0.4) /* share of a thin card's light that comes through from the other side */,
  on: uniform(1),
  round: uniform(ROUND, 'uint') /* a probe is retraced every round-th frame */,
  vp: uniform(new THREE.Matrix4()) /* camera view-projection: probes in view rebake first */,
  cp: uniform(new THREE.Vector3()),
  ramp: uniform(HYST) /* history weight cap: a running mean over the first rounds after a light change, then HYST */,
  fq: uniform(1, 'uint') /* a fresh probe is traced every fq-th frame */,
  fb: uniform(0, 'uint'),
  win: uniform(1e5) /* half size of the traced ground (the 450 m window) while the macro world is on */,
  slow: uniform(0, 'uint') /* which quarter of the out-of-view probes rebakes this round */
 };

 // ---------- WGSL helpers ----------
 const cas = W`
  fn dg_cas( c: u32 ) -> vec4f {
   if ( c == 0u ) { return ${u.cas[0]}; }
   if ( c == 1u ) { return ${u.cas[1]}; }
   return ${u.cas[2]};
  }
 `;
 const pos = W`
  fn dg_pos( p: u32 ) -> vec3f {
   let c = p / ${PP}u;
   let s = p % ${PP}u;
   let k = ${cas}( c );
   let b = vec3i( k.xyz );
   let d = vec3i( ${DX}, ${DY}, ${DZ} );
   let sl = vec3i( i32( s % ${DX}u ), i32( ( s / ${DX}u ) % ${DY}u ), i32( s / ${DX * DY}u ) );
   let m = ( ( sl - b ) % d + d ) % d;
   return vec3f( b + m ) * k.w;
  }
 `;
 const dueF = (name, seen, age) => W`
  fn ${name}( p: u32 ) -> bool {
   if ( ${deadRO}[ p ] != 0u ) { return false; }
   if ( ${stampRO}[ p ] != ${seen}[ p ] ) { return ( p % ${u.fq} ) == ${u.fb}; } /* the first trace is budgeted like the later fresh ones, else a teleport or the first fill traces the whole grid in one frame */
   if ( ${age}[ p ] < ${FRESH}u ) { return ( p % ${u.fq} ) == ${u.fb}; }
   if ( ( p % ${u.round} ) != ${u.batch} ) { return false; }
   /* probes in view (a widened frustum) or near the camera rebake every round, the rest every 4th round */
   let x = ${pos}( p );
   let s = ${cas}( p / ${PP}u ).w;
   let q = ${u.vp} * vec4f( x, 1.0 );
   let inView = distance( x, ${u.cp} ) < 3.0 * s || ( q.w > -s && all( abs( q.xy ) < vec2f( q.w * 1.3 + s ) ) );
   return inView || ( ( p / ${u.round} ) % 4u ) == ${u.slow};
  }
 `;
 const due = dueF('dg_due', seenRO, ageRO),
  dueW = dueF('dg_dueW', seenRW, ageRW) /* for the kernel that writes both */;
 const dir = W`
  fn dg_dir( r: u32 ) -> vec3f {
   let z = 1.0 - ( 2.0 * f32( r ) + 1.0 ) / ${RAYS}.0;
   let ph = 6.2831853 * f32( r ) * 0.6180339887;
   let q = sqrt( max( 0.0, 1.0 - z * z ) );
   return normalize( ${u.rot} * vec3f( q * cos( ph ), z, q * sin( ph ) ) );
  }
 `;
 const oe = W`
  fn dg_oe( v: vec3f ) -> vec2f {
   let l = abs( v.x ) + abs( v.y ) + abs( v.z );
   var e = v.xz / l;
   if ( v.y < 0.0 ) { e = ( 1.0 - abs( e.yx ) ) * select( vec2f( -1.0 ), vec2f( 1.0 ), e >= vec2f( 0.0 ) ); }
   return e;
  }
 `;
 const od = W`
  fn dg_od( e: vec2f ) -> vec3f {
   var v = vec3f( e.x, 1.0 - abs( e.x ) - abs( e.y ), e.y );
   if ( v.y < 0.0 ) {
    let xz = ( 1.0 - abs( v.zx ) ) * select( vec2f( -1.0 ), vec2f( 1.0 ), v.xz >= vec2f( 0.0 ) );
    v.x = xz.x;
    v.z = xz.y;
   }
   return normalize( v );
  }
 `;
 // bilinear tap of an n x n octahedral map; a tap past an edge reads the mirrored texel, which is what a stored border would hold
 const bil = (name, buf, T, sw) => W`
  fn ${name}( base: u32, e: vec2f, n: i32 ) -> ${T} {
   let t = ( e * 0.5 + 0.5 ) * f32( n ) - 0.5;
   let i0 = vec2i( floor( t ) );
   let f = fract( t );
   var acc = ${T}( 0.0 );
   for ( var k = 0; k < 4; k = k + 1 ) {
    var c = i0 + vec2i( k & 1, k >> 1 );
    if ( c.x < 0 ) { c = vec2i( 0, n - 1 - c.y ); } else if ( c.x >= n ) { c = vec2i( n - 1, n - 1 - c.y ); }
    if ( c.y < 0 ) { c = vec2i( n - 1 - c.x, 0 ); } else if ( c.y >= n ) { c = vec2i( n - 1 - c.x, n - 1 ); }
    c = clamp( c, vec2i( 0 ), vec2i( n - 1 ) );
    let w = select( 1.0 - f.x, f.x, ( k & 1 ) == 1 ) * select( 1.0 - f.y, f.y, ( k >> 1 ) == 1 );
    acc = acc + w * ${buf}[ base + u32( c.y * n + c.x ) ]${sw};
   }
   return acc;
  }
 `;
 const bilI = bil('dg_bilI', irrRO, 'vec3f', '.xyz'),
  bilD = bil('dg_bilD', depRO, 'vec2f', '');
 // trilinear over the 8 probes around the biased point, weighted by facing, Chebyshev visibility and a crush of low weights (the paper's section 3.2)
 const sc = W`
  fn dg_sc( c: u32, p: vec3f, n: vec3f, v: vec3f ) -> vec4f {
   let k = ${cas}( c );
   let s = k.w;
   let b = vec3i( k.xyz );
   let d = vec3i( ${DX}, ${DY}, ${DZ} );
   let pb = p + ( n * 0.5 + v * 0.5 ) * 0.2 * s;
   let r = pb / s - vec3f( b );
   let i0 = vec3i( floor( r ) );
   let a = r - floor( r );
   var sum = vec3f( 0.0 );
   var ws = 0.0;
   var tv = 0.0; /* share of the 8 corners that hold light: after a scroll the fresh slice is empty for some frames */
   for ( var q = 0; q < 8; q = q + 1 ) {
    let o = vec3i( q & 1, ( q >> 1 ) & 1, q >> 2 );
    let cell = b + clamp( i0 + o, vec3i( 0 ), d - vec3i( 1 ) );
    let sl = ( ( cell % d ) + d ) % d;
    let pid = c * ${PP}u + u32( sl.x + sl.y * ${DX} + sl.z * ${DX * DY} );
    if ( ${stampRO}[ pid ] != ${seenRO}[ pid ] ) { continue; } /* not traced since it was scrolled in (or buried): its texels are stale or empty */
    /* a buried probe is never traced: a slot that scrolled in dead still holds the old cell's light and depth */
    if ( ${deadRO}[ pid ] != 0u ) { continue; }
    let pp = vec3f( cell ) * s;
    let tw = select( 1.0 - a.x, a.x, o.x == 1 ) * select( 1.0 - a.y, a.y, o.y == 1 ) * select( 1.0 - a.z, a.z, o.z == 1 );
    let tp = normalize( pp - p );
    let bf = ( dot( tp, n ) + 1.0 ) * 0.5;
    var w = bf * bf + 0.2;
    let bp = pp - pb;
    let bd = length( bp );
    let m = ${bilD}( pid * ${DPN * DPN}u, ${oe}( -bp / max( bd, 1e-4 ) ), ${DPN} );
    if ( bd > m.x ) {
     let vr = abs( m.x * m.x - m.y );
     let dv = bd - m.x;
     w = w * max( pow( vr / ( vr + dv * dv ), 3.0 ), 0.0 );
    }
    w = max( w, 1e-6 );
    if ( w < 0.2 ) { w = w * w * w * 25.0; }
    w = w * tw;
    tv = tv + tw;
    sum = sum + w * ${bilI}( pid * ${IRN * IRN}u, ${oe}( n ), ${IRN} );
    ws = ws + w;
   }
   /* w: how far to trust it. With every corner empty the sum is 0 (a black patch while the camera moves); with one or two left, a probe behind a wall decides alone */
   return vec4f( sum / max( ws, 1e-4 ), smoothstep( 0.0, 0.5, tv ) );
  }
 `;
 // the finest cascade that holds the point one cell inside its edge, faded into the next coarser one over the last 2 cells
 const smp = W`
  fn dg_sample( pos: vec3f, n: vec3f, view: vec3f ) -> vec3f {
   /* the macro ground is not in the BVH, so probes past the window sit under or over ground they never hit and gave dirty blotches: open sky there, as past the last cascade */
   let out = smoothstep( ${u.win} - 20.0, ${u.win} + 5.0, max( abs( pos.x ), abs( pos.z ) ) );
   let open = mix( ${u.skyH}, ${u.skyZ}, sqrt( clamp( n.y, 0.0, 1.0 ) ) ) * ( 0.75 + 0.25 * n.y );
   if ( out >= 1.0 ) { return open; }
   var c = 2u;
   var f = 1.0;
   var mo = 0.0;
   for ( var i = 0u; i < 3u; i = i + 1u ) {
    let k = ${cas}( i );
    let r = pos / k.w - floor( k.xyz );
    let m = min( min( r.x, ${DX - 1}.0 - r.x ), min( min( r.y, ${DY - 1}.0 - r.y ), min( r.z, ${DZ - 1}.0 - r.z ) ) );
    mo = m;
    if ( m >= 1.0 ) {
     c = i;
     f = smoothstep( 1.0, 3.0, m );
     break;
    }
   }
   let o4 = ${sc}( c, pos, n, view );
   var o = o4.xyz;
   /* a cascade whose probes here are not filled yet hands over to the next coarser one, and that one to the open sky */
   if ( c < 2u ) {
    let g = f * o4.w;
    if ( g < 1.0 ) {
     let b4 = ${sc}( c + 1u, pos, n, view );
     o = mix( mix( open, b4.xyz, b4.w ), o, g );
    }
   } else { o = mix( open, o, o4.w ); }
   /* past the coarsest cascade (the 10 km world's far terrain, ~250 m+ out) no probe holds the point: fade to the open sky's irradiance for this normal instead of clamped edge probes (black) */
   if ( c == 2u ) { o = mix( open, o, smoothstep( -1.0, 1.0, mo ) ); }
   return mix( o, open, out );
  }
 `;
 // transmittance of the height-falloff fog between two points: fog.js fogOD (mean of exp(-k (y - base)) over the y span, clamped to the layer) x length x FOGD
 const fog = W`
  fn dg_fog( a: vec3f, b: vec3f ) -> f32 {
   let f = ${u.fog};
   let m = ( a.y + b.y ) * 0.5;
   let hh = max( abs( b.y - a.y ) * 0.5, 0.5 );
   let lo = clamp( m - hh, f.z, f.w );
   let hi = clamp( m + hh, f.z, f.w );
   let x = max( ( hi - lo ) * f.y, 1e-5 );
   let od = exp( -( lo - f.z ) * f.y ) * ( hi - lo ) * ( 1.0 - exp( -x ) ) / x / ( hh * 2.0 );
   return exp( -length( b - a ) * f.x * od );
  }
 `;
 // fog in-scatter radiance per unit extinction, along a ray that travels in direction d: froxel.js pass 1 (ambient 4 pi * 1/(4 pi) = 1, sun x dual-lobe HG summed over 3 multi-scatter octaves) x FOGC
 const hg = W`
  fn dg_hg( c: f32, g: f32 ) -> f32 {
   return ( 1.0 - g * g ) / pow( max( 1.0 + g * g - 2.0 * g * c, 1e-3 ), 1.5 ) * 0.0795775;
  }
 `;
 const fogL = W`
  fn dg_fl( d: vec3f ) -> vec3f {
   let c = dot( d, ${u.sunD} );
   var s = 0.0;
   var f = 1.0;
   for ( var i = 0; i < 3; i = i + 1 ) {
    s = s + f * ( 0.7 * ${hg}( c, 0.7 * f ) + 0.3 * ${hg}( c, -0.3 * f ) );
    f = f * 0.5;
   }
   return ${u.fogS} + ${u.fogA} * ${u.sunL} * ${Math.PI} * s;
  }
 `;
 const skyF = W`
  fn dg_sky( d: vec3f ) -> vec3f {
   return mix( ${u.skyH}, ${u.skyZ}, sqrt( clamp( d.y, 0.0, 1.0 ) ) ) * select( 1.0, 0.6, d.y < 0.0 );
  }
 `;

 // ---------- kernels ----------
 const objs = contextProxy('bvhData.storage.objects'),
  mats = contextProxy('shadingModel.storage.materials'),
  rcOut = contextProxy('bvhData.fns.raycastFirstHit.outputType'),
  rcFirst = contextProxyFn('bvhData.fns.raycastFirstHit'),
  rcShadow = contextProxyFn('bvhData.fns.raycastShadow'),
  stp = contextProxyFn('bvhData.fns.sampleTrianglePoint'),
  gsr = contextProxyFn('shadingModel.fns.getSurfaceRecord');
 /* the radiance a ray brings back from the scene, and its hit distance (ms on a miss or a thin card): closest hit, albedo x (sun with a shadow ray + last frame's
    irradiance at the hit = infinite bounce) + emission, fog attenuated. Shared by the probe rays (dg_trace) and the screen probes' off-screen rays (dg_ofs) */
 const hitF = W`
  fn dg_hit( org: vec3f, dir: vec3f, ms: f32 ) -> vec4f {
   var ray: ${rayStruct};
   ray.origin = org;
   ray.direction = dir;
   ray.maxDist = 0.0;
   var hr: ${rcOut};
   var rad = vec3f( 0.0 );
   var dist = ms;
   if ( ${rcFirst}( ray, &hr ) ) {
    let hp = org + dir * hr.dist;
    var hit: ${hitRecordStruct};
    hit.barycoord = hr.barycoord;
    hit.objectIndex = i32( hr.objectIndex );
    hit.normal = hr.normal;
    hit.side = hr.side;
    hit.indices = hr.indices.xyz;
    hit.dist = hr.dist;
    hit.bounce = 0u;
    let oi = ${objs}[ hit.objectIndex ];
    let mi = ${mats}[ oi.materialIndex ];
    var vd = ${stp}( hit.barycoord, hit.indices, oi.attributesOffset );
    vd.normal = normalize( transpose( oi.inverseMatrixWorld ) * vec4f( vd.normal.xyz, 0.0 ) );
    vd.tangent = vec4f( ( oi.matrixWorld * vec4f( vd.tangent.xyz, 0.0 ) ).xyz, vd.tangent.w );
    vd.position = ( oi.matrixWorld * vec4f( vd.position, 1.0 ) ).xyz;
    let sf = ${gsr}( mi, oi.color, vd, hit, -dir, 0.0 );
    var n = normalize( hr.normal );
    if ( dot( n, dir ) > 0.0 ) { n = -n; }
    let nl = max( dot( n, ${u.sunD} ), 0.0 );
    var vis = 0.0;
    if ( nl > 0.0 ) {
     var sr: ${rayStruct};
     sr.origin = hp + n * ( 0.02 + hr.dist * 0.002 );
     sr.direction = ${u.sunD};
     sr.maxDist = 0.0;
     var sh: ${rcOut};
     if ( ! ${rcShadow}( sr, &sh ) ) { vis = ( 1.0 - sh.occlusion ) * ${fog}( hp, hp + ${u.sunD} * 300.0 ); }
    }
    var gi = ${smp}( hp, n, -dir );
    let tr = clamp( sf.transmission, 0.0, 1.0 );
    if ( tr > 0.02 ) { gi = mix( gi, ${smp}( hp, -n, -dir ), ${u.thin} * min( tr * 5.0, 1.0 ) ); } /* a thin card is lit from both sides */
    rad = sf.color * ( 1.0 - sf.metalness ) * ( ${u.sunL} * ( nl * vis ) + gi ) + sf.emission;
    let tf = ${fog}( org, hp );
    rad = rad * tf + ( 1.0 - tf ) * ${fogL}( dir );
    dist = select( min( hr.dist, ms ), ms, tr > 0.02 ); /* thin cards don't occlude the probe's visibility (Chebyshev), else every probe inside a crown is shut and the cards go dark */
   } else {
    let tf = ${fog}( org, org + dir * 600.0 );
    rad = ${skyF}( dir ) * tf + ( 1.0 - tf ) * ${fogL}( dir );
   }
   return vec4f( min( rad, vec3f( 64.0 ) ), dist );
  }
 `;
 // one thread per ray of a due probe
 const traceF = W`
  fn dg_trace( globalId: vec3u ) -> void {
   let idx = globalId.x;
   if ( idx >= ${NP * RAYS}u ) { return; }
   let p = idx / ${RAYS}u;
   if ( ! ${due}( p ) ) { return; }
   let r = idx % ${RAYS}u;
   ${rngInit}( 0u, vec2u( p & 0xffffu, r ), ${u.frame}, 0u );
   ${raysRW}[ idx ] = ${hitF}( ${pos}( p ), ${dir}( r ), ${cas}( p / ${PP}u ).w * ${MAXD} );
  }
 `;
 /* off-screen rays of the screen probes (screenprobes.js): a probe ray that leaves the screen before it hits anything was shaded with the cache at its far end,
    which knows nothing of the wall or tree just outside the frame. The probe pass queues it here instead (ofs: origin.xyz + dest texel x, dir.xyz + texel y,
    history; ofsN counts them, atomically), this kernel traces the queue on the BVH as the probe rays are, and the screen probes write the results into their
    radiance after it (screenprobes.js merge). Queue capacity OFS rays a frame: the rest keep the cache value, and as the importance pick differs every frame
    each texel gets its traced ray every few frames */
 const ofsF = W`
  fn dg_ofs( globalId: vec3u ) -> void {
   let i = globalId.x;
   if ( i >= min( ${ofsNRO}[ 0 ], ${OFS}u ) ) { return; }
   ${rngInit}( 0u, vec2u( i & 0xffffu, 0xfffeu ), ${u.frame}, 0u );
   ${ofsResRW}[ i ] = ${hitF}( ${ofsReqRO}[ i * 3u ].xyz, ${ofsReqRO}[ i * 3u + 1u ].xyz, 1e4 );
  }
 `;
 // one thread per texel of a due probe (64 irradiance + 256 depth): weighted sum over the 64 rays, hysteresis blend (none for a fresh probe)
 const blendF = W`
  fn dg_blend( globalId: vec3u ) -> void {
   let t = globalId.x;
   if ( t >= ${NP * (IRN * IRN + DPN * DPN)}u ) { return; }
   let p = t / ${IRN * IRN + DPN * DPN}u;
   if ( ! ${due}( p ) ) { return; }
   let k = t % ${IRN * IRN + DPN * DPN}u;
   let age = f32( ${ageRO}[ p ] );
   let h = select( min( ${u.ramp}, ( age + 1.0 ) / ( age + 2.0 ) ), 0.0, ${stampRO}[ p ] != ${seenRO}[ p ] ); /* a fresh probe averages its first traces evenly */
   let h0 = h == 0.0; /* a fresh probe takes res as is: mix( res, old, 0 ) kept a NaN of the old texel */
   var e = ( vec2f( f32( k % ${IRN}u ), f32( k / ${IRN}u ) ) + 0.5 ) * ${2 / IRN} - 1.0;
   var ex = 1.0;
   if ( k >= ${IRN * IRN}u ) {
    let j = k - ${IRN * IRN}u;
    e = ( vec2f( f32( j % ${DPN}u ), f32( j / ${DPN}u ) ) + 0.5 ) * ${2 / DPN} - 1.0;
    ex = ${DEPTH_SHARP}.0;
   }
   let td = ${od}( e );
   let ms = ${cas}( p / ${PP}u ).w * ${MAXD};
   var a = vec3f( 0.0 );
   var ws = 0.0;
   for ( var r = 0u; r < ${RAYS}u; r = r + 1u ) {
    let w = pow( max( dot( td, ${dir}( r ) ), 0.0 ), ex );
    let rv = ${raysRO}[ p * ${RAYS}u + r ];
    let d = min( rv.w, ms );
    a = a + select( vec3f( d, d * d, 0.0 ), rv.xyz, k < ${IRN * IRN}u ) * w;
    ws = ws + w;
   }
   var res = a / max( ws, 1e-4 );
   if ( any( res != res ) ) {
    if ( !h0 ) { return; }
    /* a slot that just scrolled in must not keep the old cell's texel: dark and open instead */
    res = select( vec3f( ms, ms * ms, 0.0 ), vec3f( 0.0 ), k < ${IRN * IRN}u );
   }
   if ( k < ${IRN * IRN}u ) {
    let i = p * ${IRN * IRN}u + k;
    ${irrRW}[ i ] = vec4f( select( mix( res, ${irrRW}[ i ].xyz, h ), res, h0 ), 1.0 );
   } else {
    let i = p * ${DPN * DPN}u + k - ${IRN * IRN}u;
    ${depRW}[ i ] = select( mix( res.xy, ${depRW}[ i ], h ), res.xy, h0 );
   }
  }
 `;
 const seenF = W`
  fn dg_seen( globalId: vec3u ) -> void {
   let i = globalId.x;
   if ( i < ${NP}u && ${dueW}( i ) ) {
    ${ageRW}[ i ] = select( min( ${ageRW}[ i ] + 1u, 255u ), 0u, ${stampRO}[ i ] != ${seenRW}[ i ] );
    ${seenRW}[ i ] = ${stampRO}[ i ];
   }
  }
 `;
 const kBlend = new ComputeKernel(blendF({ globalId })),
  kSeen = new ComputeKernel(seenF({ globalId }));
 let kTrace = null,
  kOfs = null,
  curB = null,
  curS = null,
  curE = null,
  on = true,
  frame = 0;
 const base = SP.map(() => new THREE.Vector3(1e9, 1e9, 1e9)),
  _p = new THREE.Vector3(),
  _e = new THREE.Euler(),
  _m = new THREE.Matrix4(),
  _c = new THREE.Color();

 // snap each cascade to the camera; the slots whose cell was outside the old box (the scrolled-in slices) get a new stamp, so they are rebuilt without hysteresis
 /* probes buried deeper than 1.5 spacings under the terrain (lowest of 5 heights around) are switched off, as DDGI's probe classification does: no point above
    ground has one among its 8 surrounding probes, so none of their light is ever used. On Forest Path that is about a third of the grid */
 let dead = 0;
 const wrap = (v, b, d) => b + ((((v - b) % d) + d) % d) /* the world cell that slot v holds in a box whose min corner is b */,
  colH = new Float64Array(DX * DZ) /* lowest ground around each probe column: one lookup for the DY probes above each other; NaN = not read yet */;
 /* slot i of cascade c holds the cell (cx, cy, cz) */
 const buryAt = (c, i, cx, cy, cz) => {
  const s = SP[c],
   col = (i % DX) + DX * Math.floor(i / (DX * DY));
  if (colH[col] !== colH[col]) {
   const x = cx * s,
    z = cz * s;
   colH[col] = Math.min(ground(x, z), ground(x - s, z - s), ground(x + s, z - s), ground(x - s, z + s), ground(x + s, z + s));
  }
  const d = +(cy * s < colH[col] - 1.5 * s);
  if (!d && deadA.array[c * PP + i]) (stampA.array[c * PP + i]++, (work += FRESH), (stampA.needsUpdate = true)); /* dead -> alive: its texels hold the old scene's light and passed the filled test, so restamp and trace it fresh */
  dead += d - deadA.array[c * PP + i];
  deadA.array[c * PP + i] = d;
 };
 const bury = c => {
  if (!ground) return;
  const b = base[c];
  colH.fill(NaN);
  for (let i = 0; i < PP; i++) buryAt(c, i, wrap(i % DX, b.x, DX), wrap(Math.floor(i / DX) % DY, b.y, DY), wrap(Math.floor(i / (DX * DY)), b.z, DZ));
  deadA.needsUpdate = true;
 };
 /* a probe that stays inside the box keeps its place in the world, so only the scrolled-in ones get a new stamp and a new ground test (the old scroll tested
    all 2048 probes of the cascade against the ground, 10 240 height lookups for each 2 m the camera moved, and uploaded the stamps on every frame) */
 const scroll = pc => {
  let moved = false;
  for (let c = 0; c < NC; c++) {
   const s = SP[c],
    ob = base[c],
    nx = Math.floor(pc.x / s) - DX / 2,
    ny = Math.floor(pc.y / s) - DY / 2,
    nz = Math.floor(pc.z / s) - DZ / 2,
    ox = ob.x,
    oy = ob.y,
    oz = ob.z;
   if (nx === ox && ny === oy && nz === oz) continue;
   colH.fill(NaN);
   for (let i = 0; i < PP; i++) {
    const cx = wrap(i % DX, nx, DX),
     cy = wrap(Math.floor(i / DX) % DY, ny, DY),
     cz = wrap(Math.floor(i / (DX * DY)), nz, DZ);
    if (cx >= ox && cx < ox + DX && cy >= oy && cy < oy + DY && cz >= oz && cz < oz + DZ) continue;
    stampA.array[c * PP + i]++;
    work += FRESH;
    if (ground) buryAt(c, i, cx, cy, cz);
   }
   ob.set(nx, ny, nz);
   u.cas[c].value.set(nx, ny, nz, s);
   moved = true;
  }
  if (!moved) return;
  scrolled = true;
  stampA.needsUpdate = true;
  if (ground) deadA.needsUpdate = true;
 };

 let still = 0,
  fresh = 0,
  scrolled = false,
  work = NP * FRESH /* fresh traces still to do: the whole grid is unfilled at the start */,
  fqs = 1 /* fresh-probe spread, held for the length of a backlog so the per-frame count stays near FILL */,
  amb = 0,
  since = 0 /* frames since the light or the geometry changed */,
  lastSig = '',
  sigA = new Float64Array(24).fill(NaN),
  _sa = [0, 0, 0, 0],
  stillB = null,
  skip = 0,
  roundFix = false /* set by fixRound: a fixed rate for timing */;
 return {
  update(cam, bd, mv = false) {
   const bvh = bd?.bvhData ?? bd?._bvhData,
    sm = bd?.shadingModel ?? bd?._shadingModel;
   if (!on || !renderer._initialized || !bvh?.bvh || !bvh.fns?.raycastFirstHit || !sm) return false;
   const ev = sm.materialGraphs?.evaluateFn ?? null;
   /* rebuilt when the tracer rebuilds its own kernels too (new material graphs, WebGPUPathTracer.updateMaterials): the old kernel kept the old evaluateFn and graph indices */
   if (bvh !== curB || sm !== curS || ev !== curE) {
    kTrace?.dispose();
    kOfs?.dispose();
    const ctx = { bvhData: bvh, shadingModel: sm, camera: bd._cameraUniforms ?? bd.cameraUniforms };
    kTrace = new ComputeKernel(traceF({ globalId }), { context: ctx });
    kOfs = new ComputeKernel(ofsF({ globalId }), { context: ctx });
    curB = bvh;
    curS = sm;
    curE = ev;
   }
   /* mv: the camera moves. Once the bake is past HOLD rounds the rest of it waits until the camera stops, and only the probes the move scrolls in are traced, on
      every 4th frame: a dispatch lasts as long as its slowest ray (Forest Path: 3.6 ms for 1/64 of the probes and for 1/16, 5.1 ms for 1/8), so few full ones
      beat many small ones. Before that the whole update runs on every other frame */
   const hold = mv && !roundFix && since > ROUND * HOLD;
   if (mv && ++skip % (hold ? 4 : 2)) return true;
   scroll(cam.getWorldPosition(_p));
   if (sun?.isDirectionalLight) {
    u.sunD.value.copy(sun.position).sub(sun.target.position).normalize();
    u.sunL.value.set(sun.color.r, sun.color.g, sun.color.b).multiplyScalar((sun.intensity * (sun.userData?.giK ?? 1)) / Math.PI);
   } else if (sun?.dir) {
    u.sunD.value.copy(sun.dir).normalize();
    u.sunL.value.set(sun.color?.r ?? 1, sun.color?.g ?? 1, sun.color?.b ?? 1).multiplyScalar((sun.intensity ?? 1) / Math.PI);
   }
   const k = sky?.k ?? 1;
   u.skyZ.value.copy(_c.set(sky?.zenith ?? (scene.background?.isColor ? scene.background : 0x9fb4c8))).multiplyScalar(k);
   u.skyH.value.copy(_c.set(sky?.horizon ?? 0xc9d3dc)).multiplyScalar(k);
   u.fog.value.set(FOGD.value * fogDk(), FKK.value, FB0.value, FTOP.value); /* the same extinction and fog light as the Live fog (pipe.js), so the cache sees what the pixels see */
   const at = ambT((base[0].y + DY / 2) * SP[0]);
   /* the snapped cascade-0 centre height, not the camera's: a vertical camera move changes it only when the grid scrolls, so it doesn't thaw the bake */
   const gl = Math.min(1, S.fog.glow * 1.4);
   u.fogA.value.copy(FOGC.value).multiplyScalar(FXT.L / Math.max(1e-3, (S.sky.intensity * 0.8 + S.sun.intensity * 0.57) * gl)); /* as froxel.js: FOGC's light level already holds the sun (.57), which dg_fl adds as its own term */
   u.fogS.value.copy(u.fogA.value).multiplyScalar(S.sky.intensity * envK(S) * 0.8 * gl * fxA() * at);
   /* a fresh quasi-random rotation of the ray set each frame (golden-ratio sequence): the probes see different directions over time */
   u.rot.value.setFromMatrix4(_m.makeRotationFromEuler(_e.set(frame * 2.399963, frame * 1.618034, frame * 0.754878)));
   /* bake, freeze, rebake (as baked probe volumes in games, with Lumen-style budgeted updates on change): with HYST 0.97 a probe settles in about 100 updates,
      so after BAKE frames of unchanged sun, sky, fog and geometry the probes are left as they are and nothing is traced. A change bakes again at the normal rate
      (1/ROUND of the probes a frame); probes a camera move scrolls in are traced at once and FRESH times after (dg_due), even when baked; in-view probes rebake 4x as often as the rest. Moving figures sample the
      frozen probes but don't change them until something rebakes */
   /* perf-live: the change test on the 3-digit values, compared in place (it built ~50 arrays and strings a frame, frozen or not) */
   let j = 0,
    chg = false;
   for (const v of [u.sunD.value, u.sunL.value, u.skyZ.value, u.skyH.value, u.fog.value, u.fogS.value, u.fogA.value])
    for (let k = 0, n = v.isVector4 ? 4 : 3; k < n; k++) {
     const x = v.toArray(_sa)[k],
      r = x ? Math.round(x * 10 ** (2 - Math.floor(Math.log10(Math.abs(x))))) * 10 ** (Math.floor(Math.log10(Math.abs(x))) - 2) : 0;
     if (sigA[j] !== r) (sigA[j] = r), (chg = true);
     j++;
    }
   if (bvh !== stillB) SP.forEach((s, c) => bury(c)); /* a new BVH: the terrain may have changed */
   if (chg || bvh !== stillB) (lastSig = sigA.join()), (stillB = bvh), (still = since = 0);
   if (Math.abs(at - amb) > AMB * amb) (amb = at), (still = 0); /* a small shift of the same light: a new bake, but no running mean */
   work = Math.min(work, (NP - dead) * FRESH);
   if (scrolled || work > 0) (scrolled = false), (fresh = 0); /* the FRESH frames after the spread fill trace every frame, for the probes it left short */
   fresh++;
   if (!hold) still++, since++;
   if (!roundFix && (hold || still > BAKE) && fresh > FRESH + 1) return true; /* frozen: the cache is valid as it is */
   /* baked: only the probes a camera move brought in are traced (batch matches no probe) */
   u.batch.value = !hold && (roundFix || still <= BAKE) ? frame % u.round.value : 0xffffffff;
   const fqn = Math.min(12, Math.max(1, Math.ceil(work / FRESH / FILL)));
   u.fq.value = fqs = work > 0 ? Math.max(fqs, fqn) : fqn;
   u.fb.value = frame % u.fq.value;
   work = Math.max(0, work - Math.max(FILL, work / FRESH / u.fq.value));
   const n = Math.floor(since / u.round.value) + 4;
   u.ramp.value = Math.min(HYST, n / (n + 1));
   u.slow.value = Math.floor(frame / u.round.value) % 4;
   u.vp.value.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
   u.cp.value.copy(_p);
   u.win.value = MF.M ? 450 : 1e5;
   u.frame.value = frame++;
   renderer.compute(kTrace.kernel, [Math.ceil((NP * RAYS) / 64), 1, 1]);
   renderer.compute(kBlend.kernel, [Math.ceil((NP * (IRN * IRN + DPN * DPN)) / 64), 1, 1]);
   renderer.compute(kSeen.kernel, [Math.ceil(NP / 64), 1, 1]);
   return true;
  },
  /* a new scene: restamp every probe, so none keeps the old scene's light or depth (dg_blend takes the first traces without hysteresis) */
  reset() {
   for (let i = 0; i < NP; i++) stampA.array[i]++;
   stampA.needsUpdate = true;
   still = 0;
   (work = NP * FRESH), (scrolled = true); /* as the first fill: spread over FILL a frame instead of all probes due at once for ~16 frames */
  },
  /* bake again at the normal rate (a change the signature does not see) */
  thaw() {
   still = 0;
  },
  u,
  ofs,
  /* trace the screen probes' queued off-screen rays (after their probe pass, before their merge): false while the BVH kernels aren't built */
  traceOfs() {
   if (!on || !kOfs) return false;
   renderer.compute(kOfs.kernel, [OFS / 64, 1, 1]);
   return true;
  },
  frozen: () => still > BAKE && fresh > FRESH + 1,
  still: () => ({ still, fresh, frozen: still > BAKE && fresh > FRESH + 1, dead, sig: lastSig, bvh: stillB === curB }) /* bake state (console: fs.lqDbg().gi.still()) */,
  fixRound(n) {
   roundFix = !!n;
   u.round.value = n || ROUND;
  },
  /* TSL twins of dg_fog / dg_fl for the screen probes: T between two world points, and the in-scatter radiance for light travelling along d (u.fog etc. are mirrored, so they update inside compute) */
  fogT: Fn(([a, b]) => {
   const f = u.fog;
   const m = a.y.add(b.y).mul(0.5);
   const hh = b.y.sub(a.y).abs().mul(0.5).max(0.5);
   const lo = m.sub(hh).clamp(f.z, f.w);
   const hi = m.add(hh).clamp(f.z, f.w);
   const x = hi.sub(lo).mul(f.y).max(1e-5);
   const od = exp(lo.sub(f.z).mul(f.y).negate()).mul(hi.sub(lo)).mul(float(1).sub(exp(x.negate())).div(x)).div(hh.mul(2));
   return exp(b.sub(a).length().negate().mul(f.x).mul(od));
  }),
  fogL: Fn(([d]) => {
   const c = dot(d, u.sunD);
   const hgT = (g) => float(1 - g * g).div(float(1 + g * g).sub(c.mul(2 * g)).max(1e-3).pow(1.5)).mul(0.0795775);
   let s = float(0);
   for (let i = 0; i < 3; i++) {
    const k = Math.pow(0.5, i);
    s = s.add(hgT(0.7 * k).mul(0.7).add(hgT(-0.3 * k).mul(0.3)).mul(k));
   }
   return u.fogS.add(u.fogA.mul(u.sunL).mul(Math.PI).mul(s));
  }),
  /* TSL: (posW, nrmW, viewW = nrmW) -> vec3, the mean incoming radiance (E / pi): multiply by albedo only */
  sample: (p, n, v) => smp({ pos: p, n, view: v ?? n }).mul(u.on),
  /* what a screen probe's ray that met nothing brings back from its end point p, travelling along d: the cache, and past the macro window (no probe there knows the ground) the sky along d, or going down the land below:
     snow and forest (mean albedo 0.6) under that sky, whose cosine mean is 0.2 horizon + 0.8 zenith. Without it steep slopes, which face the valley, went grey */
  far: (p, d) => {
   const open = smoothstep(u.win.sub(20), u.win.add(5), max(abs(p.x), abs(p.z)));
   const land = mix(u.skyH, u.skyZ, 0.8).mul(0.6);
   /* macro world: the ray met nothing, so it brings the light arriving along d; the lookup facing back (-d) gave upward rays the ground below and turned the window's hills grey. Elsewhere the look is tuned on -d */
   const n = d.mul(u.win.lessThan(1e4).select(1, -1));
   return mix(smp({ pos: p, n, view: n }), mix(land, skyF({ d }), smoothstep(-0.05, 0.1, d.y)), open).mul(u.on);
  },
  setEnabled(v) {
   on = !!v;
   u.on.value = on ? 1 : 0;
  },
  dispose() {
   kTrace?.dispose();
   kOfs?.dispose();
   kBlend.dispose();
   kSeen.dispose();
   /* r187 Attributes listens for an attribute's 'dispose' event and destroys its GPU buffer (StorageBufferAttribute has no dispose()) */
   [irrA, depA, rayA, stampA, seenA, deadA, ageA, ofsReqA, ofsResA, ofsNA].forEach(a => a.dispatchEvent({ type: 'dispose' }));
  }
 };
}
