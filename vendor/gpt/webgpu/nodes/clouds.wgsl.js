import { ClampToEdgeWrapping, DataTexture, HalfFloatType, LinearFilter, RGBAFormat, RepeatWrapping, Vector4 } from 'three/webgpu';
import { sampler, texture, uniform } from 'three/tsl';
import { wgslTagFn } from 'three-mesh-bvh/webgpu';

// forest-studio: the low-cloud band of the 10 km map in front of whatever a camera ray meets, ground or sky. "map" holds the
// band's optical depth from the camera for every direction at 8 distances, built on the processor by src/macro/cloudVeil.js
// (two tiles of W x H directions above each other, 4 distances each); its light is the same law as Live's fog grid
// (src/live/froxel.js): the sun through a two-lobe phase in three scattering orders, plus the sky from all sides. Where none of it
// is near the camera Live's grid is empty and the far clouds have the fog's own colour (farFog), so "haze" here
const W = 512;
const H = 256;
const map = new DataTexture( new Uint16Array( W * 2 * H * 4 ), W, 2 * H, RGBAFormat, HalfFloatType );
map.minFilter = map.magFilter = LinearFilter;
map.wrapS = RepeatWrapping;
map.wrapT = ClampToEdgeWrapping;
map.generateMipmaps = false;
map.needsUpdate = true;

//   band = ( the height the map was made at, the lowest and highest the band can be, 0 ), sky = ( the sky's part of the cloud's radiance, on ), haze = ( the far clouds' radiance, 0 ), sun = ( sun radiance x tint, 0 ), dir = ( toward the sun, 0 )
export const cloudVeil = {
	map,
	band: uniform( new Vector4( 0, 1, 2, 0 ) ),
	sky: uniform( new Vector4( 0, 0, 0, 0 ) ),
	haze: uniform( new Vector4() ),
	sun: uniform( new Vector4() ),
	dir: uniform( new Vector4( 0, 1, 0, 0 ) ),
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

// the cloud between "t0" and "t1" along a ray from the camera: its light toward the camera, and what it lets through
export const getCloudVeilFn = wgslTagFn/* wgsl */`

	fn getCloudVeil( direction: vec3f, t0: f32, t1: f32 ) -> vec4f {

		if ( ${ cloudVeil.sky }.w < 0.5 ) {

			return vec4f( 0.0, 0.0, 0.0, 1.0 );

		}

		let d = normalize( direction );
		let el = asin( clamp( d.y, - 1.0, 1.0 ) ) / 1.5707963;
		let u = atan2( d.z, d.x ) / 6.2831853 + 0.5;
		let v = clamp( 0.5 + 0.5 * sign( el ) * sqrt( abs( el ) ), 0.5 / ${ H }.0, 1.0 - 0.5 / ${ H }.0 );
		let a = textureSampleLevel( ${ mapNode }, ${ mapSampler }, vec2f( u, 0.5 * v ), 0 );
		let b = textureSampleLevel( ${ mapNode }, ${ mapSampler }, vec2f( u, 0.5 * v + 0.5 ), 0 );

		let dy = select( d.y, select( 1e-4, - 1e-4, d.y < 0.0 ), abs( d.y ) < 1e-4 );
		let u0 = ( ${ cloudVeil.band }.y - ${ cloudVeil.band }.x ) / dy;
		let u1 = ( ${ cloudVeil.band }.z - ${ cloudVeil.band }.x ) / dy;
		let s0 = max( min( u0, u1 ), 0.0 );
		let span = vec2f( s0, min( max( u0, u1 ), 60000.0 ) );
		let depth = max( ${ cloudDepthFn }( a, b, span, t1 ) - ${ cloudDepthFn }( a, b, span, t0 ), 0.0 );
		let through = exp( - depth );

		let c = dot( d, ${ cloudVeil.dir }.xyz );
		var phase = 0.0;
		var f = 1.0;
		for ( var i = 0u; i < 3u; i ++ ) {

			phase += ( ${ cloudHgFn }( c, 0.7 * f ) * 0.7 + ${ cloudHgFn }( c, - 0.3 * f ) * 0.3 ) * f;
			f *= 0.5;

		}

		// 1500 m: the reach of Live's grid, which hands over at an opacity of 5 %
		let near = smoothstep( 0.02, 0.08, 1.0 - exp( - ${ cloudDepthFn }( a, b, span, 1500.0 ) ) );
		let light = mix( ${ cloudVeil.haze }.xyz, ${ cloudVeil.sky }.xyz + ${ cloudVeil.sun }.xyz * phase, near );
		return vec4f( light * ( 1.0 - through ), through );

	}

`;
