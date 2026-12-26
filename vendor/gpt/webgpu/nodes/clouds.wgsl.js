import { ClampToEdgeWrapping, DataTexture, HalfFloatType, LinearFilter, RGBAFormat, RepeatWrapping, Vector4 } from 'three/webgpu';
import { sampler, texture, uniform } from 'three/tsl';
import { wgslTagFn } from 'three-mesh-bvh/webgpu';

// forest-studio: the low-cloud band of the 10 km map in front of whatever a camera ray meets, ground or sky. "map" holds the
// band's optical depth from the camera for every direction at 8 distances, built on the processor by src/macro/cloudVeil.js
// (two tiles of W x H directions above each other, 4 distances each); its light is the same law as Live's fog grid
// (src/live/froxel.js): the sun through a two-lobe phase in three scattering orders, plus the sky from all sides. Where none of it
// is near the camera Live's grid is empty and the far clouds have the fog's own colour (farFog), so "haze" here.
// The main height fog of the 10 km map stands in front of camera rays the same way ("fog"): density s e^( - k ( y - base ) ) in a layer that
// follows the broad land, whose height above the camera's own (128 x 128 over 10 km) lies in the map's last rows. Its twin in plain
// JavaScript is cloudVeil.js fogOD
const W = 512;
const H = 256;
const VN = 128;
const FOGN = 32;
const map = new DataTexture( new Uint16Array( W * ( 2 * H + VN ) * 4 ), W, 2 * H + VN, RGBAFormat, HalfFloatType );
map.minFilter = map.magFilter = LinearFilter;
map.wrapS = RepeatWrapping;
map.wrapT = ClampToEdgeWrapping;
map.generateMipmaps = false;
map.needsUpdate = true;

//   band = ( the height the map was made at, the lowest and highest the band can be, 0 ), sky = ( the sky's part of the cloud's radiance, on ), haze = ( the far clouds' radiance, 0 ), sun = ( sun radiance x tint, 0 ), dir = ( toward the sun, 0 )
//   fog = ( density at the base, falloff k, base y0, top y1 ), land = ( scene to map xz, the land's height that is 0, how much fog above dims the sky ), reach = ( the lowest and highest the land lifts the layer ), haze.w and air = the glow of the air before the far ring: ( tint, distance )
export const cloudVeil = {
	map,
	band: uniform( new Vector4( 0, 1, 2, 0 ) ),
	sky: uniform( new Vector4( 0, 0, 0, 0 ) ),
	haze: uniform( new Vector4() ),
	sun: uniform( new Vector4() ),
	dir: uniform( new Vector4( 0, 1, 0, 0 ) ),
	fog: uniform( new Vector4( 0, 1, 0, 0 ) ),
	land: uniform( new Vector4() ),
	reach: uniform( new Vector4() ),
	air: uniform( new Vector4( 1, 1, 1, 30000 ) ),
};
const mapNode = texture( map );
const mapSampler = sampler( mapNode );

// the band's optical depth from the camera to distance "t", linear between the 8 distances: s0 + ( s1 - s0 ) ( k / 8 )^2 along the
// part of the ray that can meet the band ( cloudVeil.js nodeT )
const cloudDepthFn = wgslTagFn/* wgsl */`

	fn cloudDepth( a: vec4f, b: vec4f, span: vec2f, t: f32 ) -> f32 {

		if ( span.y <= span.x ) {

			return 0.0;

		}

		let q = 8.0 * sqrt( saturate( ( t - span.x ) / max( span.y - span.x, 1.0 ) ) );
		var v = array<f32, 9>( 0.0, a.x, a.y, a.z, a.w, b.x, b.y, b.z, b.w );
		let k = min( u32( q ), 7u );
		return mix( v[ k ], v[ k + 1u ], q - f32( k ) );

	}

`;

const cloudHgFn = wgslTagFn/* wgsl */`

	fn cloudHg( c: f32, g: f32 ) -> f32 {

		return ( 1.0 - g * g ) / pow( max( 1.0 + g * g - 2.0 * g * c, 1e-3 ), 1.5 ) * 0.0795775;

	}

`;

// the main fog layer's optical depth between "t0" and "t1" along a ray, and that depth times the share of the sky's light that gets down to it:
// the part of the ray that can meet the layer in FOGN pieces, short ones first, each with the exact mean density over its heights and the land at its middle
const fogDepthFn = wgslTagFn/* wgsl */`

	fn fogDepth( origin: vec3f, d: vec3f, t0: f32, t1: f32 ) -> vec2f {

		let s = ${ cloudVeil.fog }.x;
		let k = ${ cloudVeil.fog }.y;
		let y0 = ${ cloudVeil.fog }.z;
		let y1 = ${ cloudVeil.fog }.w;
		if ( s <= 0.0 || t1 <= t0 ) {

			return vec2f( 0.0 );

		}

		let dy = select( d.y, select( 1e-5, - 1e-5, d.y < 0.0 ), abs( d.y ) < 1e-5 );
		let u0 = ( y0 + ${ cloudVeil.reach }.x - origin.y ) / dy;
		let u1 = ( y1 + ${ cloudVeil.reach }.y - origin.y ) / dy;
		let a = max( min( u0, u1 ), t0 );
		let e = min( max( u0, u1 ), t1 );
		if ( e <= a ) {

			return vec2f( 0.0 );

		}

		let top = exp( - k * ( y1 - y0 ) );
		var sum = vec2f( 0.0 );
		var p = a;
		for ( var i = 1u; i <= ${ FOGN }u; i ++ ) {

			let f = f32( i ) / ${ FOGN }.0;
			let q = a + ( e - a ) * f * sqrt( f );
			let m = origin + d * ( ( p + q ) * 0.5 );
			let x = clamp( ( m.xz + ${ cloudVeil.land }.xy ) / 10000.0 * ${ VN }.0, vec2f( 0.5 ), vec2f( ${ VN }.0 - 0.5 ) );
			let up = textureSampleLevel( ${ mapNode }, ${ mapSampler }, vec2f( x.x / ${ W }.0, ( ${ 2 * H }.0 + x.y ) / ${ 2 * H + VN }.0 ), 0 ).x - ${ cloudVeil.land }.z;
			let h = max( abs( d.y ) * ( q - p ) * 0.5, 0.5 );
			let lo = clamp( m.y - h - up - y0, 0.0, y1 - y0 );
			let hi = clamp( m.y + h - up - y0, 0.0, y1 - y0 );
			let od = s * ( exp( - k * lo ) - exp( - k * hi ) ) / ( k * 2.0 * h ) * ( q - p );
			let above = s * ( exp( - k * ( clamp( m.y, y0, y1 ) - y0 ) ) - top ) / k;
			sum += vec2f( od, od / ( 1.0 + ${ cloudVeil.land }.w * above ) );
			p = q;

		}

		return sum;

	}

`;

// the cloud and the fog between "t0" and "t1" along a ray from the camera: their light toward the camera, and what they let through. The sky has
// the fog of Live's grid only (1500 m)
export const getCloudVeilFn = wgslTagFn/* wgsl */`

	fn getCloudVeil( origin: vec3f, direction: vec3f, t0: f32, t1: f32, isSky: bool ) -> vec4f {

		if ( ${ cloudVeil.sky }.w < 0.5 ) {

			return vec4f( 0.0, 0.0, 0.0, 1.0 );

		}

		let d = normalize( direction );
		let el = asin( clamp( d.y, - 1.0, 1.0 ) ) / 1.5707963;
		let u = atan2( d.z, d.x ) / 6.2831853 + 0.5;
		let v = clamp( 0.5 + 0.5 * sign( el ) * sqrt( abs( el ) ), 0.5 / ${ H }.0, 1.0 - 0.5 / ${ H }.0 );
		let a = textureSampleLevel( ${ mapNode }, ${ mapSampler }, vec2f( u, v * ${ H }.0 / ${ 2 * H + VN }.0 ), 0 );
		let b = textureSampleLevel( ${ mapNode }, ${ mapSampler }, vec2f( u, ( v + 1.0 ) * ${ H }.0 / ${ 2 * H + VN }.0 ), 0 );

		let dy = select( d.y, select( 1e-4, - 1e-4, d.y < 0.0 ), abs( d.y ) < 1e-4 );
		let u0 = ( ${ cloudVeil.band }.y - ${ cloudVeil.band }.x ) / dy;
		let u1 = ( ${ cloudVeil.band }.z - ${ cloudVeil.band }.x ) / dy;
		let s0 = max( min( u0, u1 ), 0.0 );
		let span = vec2f( s0, min( max( u0, u1 ), 60000.0 ) );
		// 1500 m: the reach of Live's grid, which hands over at an opacity of 5 %
		let tn = clamp( 1500.0, t0, t1 );
		let cloudNear = max( ${ cloudDepthFn }( a, b, span, tn ) - ${ cloudDepthFn }( a, b, span, t0 ), 0.0 );
		let cloudFar = max( ${ cloudDepthFn }( a, b, span, t1 ) - ${ cloudDepthFn }( a, b, span, tn ), 0.0 );
		let fogNear = ${ fogDepthFn }( origin, d, t0, tn );
		var fogFar = vec2f( 0.0 );
		if ( ! isSky ) {

			fogFar = ${ fogDepthFn }( origin, d, tn, t1 );

		}

		let nearDepth = cloudNear + fogNear.x;
		let throughNear = exp( - nearDepth );
		let throughFar = exp( - cloudFar - fogFar.x );

		let c = dot( d, ${ cloudVeil.dir }.xyz );
		var phase = 0.0;
		var f = 1.0;
		for ( var i = 0u; i < 3u; i ++ ) {

			phase += ( ${ cloudHgFn }( c, 0.7 * f ) * 0.7 + ${ cloudHgFn }( c, - 0.3 * f ) * 0.3 ) * f;
			f *= 0.5;

		}

		let dim = select( 1.0, ( cloudNear + fogNear.y ) / nearDepth, nearDepth > 1e-6 );
		let nearLight = ${ cloudVeil.sky }.xyz * dim + ${ cloudVeil.sun }.xyz * phase;
		let near = smoothstep( 0.02, 0.08, 1.0 - exp( - ${ cloudDepthFn }( a, b, span, 1500.0 ) - fogNear.x ) );
		let farLight = mix( ${ cloudVeil.haze }.xyz, nearLight, near );
		var light = nearLight * ( 1.0 - throughNear ) + farLight * throughNear * ( 1.0 - throughFar );

		// Live's ring (macro/ring.js) glows with distance from 4.5 km on, outside the 10 km square only
		let q = abs( origin.xz + d.xz * t1 + ${ cloudVeil.land }.xy - 5000.0 );
		if ( ! isSky && max( q.x, q.y ) > 5000.0 ) {

			let air = 1.0 - exp( - max( t1 - 4500.0, 0.0 ) / ${ cloudVeil.air }.w );
			light += ${ cloudVeil.haze }.xyz * ${ cloudVeil.air }.xyz * ( ${ cloudVeil.haze }.w * air * throughNear * throughFar );

		}

		return vec4f( light, throughNear * throughFar );

	}

`;

// a ray with bounces behind it that leaves the scene as a mirror or a clear pane sends it: the clouds in front of the sky, seen from the camera's place. No fog: the segments after
// the first meet the fog layer in the medium itself. Rough surfaces do not ask: their sky light is balanced to Live's without the clouds, and a second dimming would count twice
export const MIRROR_PDF = 30; // a lobe of some 6 degrees or narrower: water, ice, glass
export const getMirrorVeilFn = wgslTagFn/* wgsl */`

	fn getMirrorVeil( origin: vec3f, direction: vec3f, light: vec4f ) -> vec4f {

		if ( ${ cloudVeil.sky }.w < 0.5 ) {

			return light;

		}

		let d = normalize( direction );
		let el = asin( clamp( d.y, - 1.0, 1.0 ) ) / 1.5707963;
		let u = atan2( d.z, d.x ) / 6.2831853 + 0.5;
		let v = clamp( 0.5 + 0.5 * sign( el ) * sqrt( abs( el ) ), 0.5 / ${ H }.0, 1.0 - 0.5 / ${ H }.0 );
		let a = textureSampleLevel( ${ mapNode }, ${ mapSampler }, vec2f( u, v * ${ H }.0 / ${ 2 * H + VN }.0 ), 0 );
		let b = textureSampleLevel( ${ mapNode }, ${ mapSampler }, vec2f( u, ( v + 1.0 ) * ${ H }.0 / ${ 2 * H + VN }.0 ), 0 );

		let dy = select( d.y, select( 1e-4, - 1e-4, d.y < 0.0 ), abs( d.y ) < 1e-4 );
		let u0 = ( ${ cloudVeil.band }.y - ${ cloudVeil.band }.x ) / dy;
		let u1 = ( ${ cloudVeil.band }.z - ${ cloudVeil.band }.x ) / dy;
		let span = vec2f( max( min( u0, u1 ), 0.0 ), min( max( u0, u1 ), 60000.0 ) );
		let near = ${ cloudDepthFn }( a, b, span, 1500.0 );
		let through = exp( - ${ cloudDepthFn }( a, b, span, 1e9 ) );

		let c = dot( d, ${ cloudVeil.dir }.xyz );
		var phase = 0.0;
		var f = 1.0;
		for ( var i = 0u; i < 3u; i ++ ) {

			phase += ( ${ cloudHgFn }( c, 0.7 * f ) * 0.7 + ${ cloudHgFn }( c, - 0.3 * f ) * 0.3 ) * f;
			f *= 0.5;

		}

		let nearLight = ${ cloudVeil.sky }.xyz + ${ cloudVeil.sun }.xyz * phase;
		let farLight = mix( ${ cloudVeil.haze }.xyz, nearLight, smoothstep( 0.02, 0.08, 1.0 - exp( - near ) ) );
		let throughNear = exp( - near );
		let cloud = nearLight * ( 1.0 - throughNear ) + farLight * max( throughNear - through, 0.0 );

		// light: the sky behind, its opacity in alpha
		let alpha = max( light.a, 1.0 - through );
		return vec4f( ( light.rgb * light.a * through + cloud ) / max( alpha, 1e-4 ), alpha );

	}

`;
