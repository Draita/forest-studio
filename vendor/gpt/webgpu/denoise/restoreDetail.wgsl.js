// Puts back what the network smoothed away and the guides still show. What it took out of the picture
// (raw - filtered) is noise and detail together. The detail follows the first hits: a needle against the
// sky has another coverage, albedo and normal than its neighbours, noise has not. So over 5 x 5 pixels
// that difference is fitted to the guides (least squares, slightly damped) and only the fitted part goes
// back. A neighbour brighter than the pixel counts less, by the square: the sky's own small errors are
// larger than all the light of a dark rock under it. Runs once, after the last tile. Written in scalars, so that a check can run it as it stands.
// Forest Studio addition, not part of the original library.

const R = 2; // the fit's reach in pixels
const F = 5; // guides: albedo's luminance, the share of the pixel a surface covers, normal
const V = F + 3; // and the difference, rgb
const DAMP = 0.002;

export const restoreFitWGSL = /* wgsl */`
fn restoreFit( x: i32, y: i32 ) -> array<f32, 3> {

	var s: array<f32, ${ V + 1 }>; // one pixel's values, the last its filtered brightness
	var c: array<f32, ${ V + 1 }>; // the middle pixel's: sums are of differences from it
	var m: array<f32, ${ V }>; // means
	var g: array<f32, ${ F * V }>; // rows: guides, columns: guides, then the difference
	var o: array<f32, 3>;
	var n: f32 = 0.0;
	c = restoreTap( x, y );
	for ( var j: i32 = -${ R }; j <= ${ R }; j ++ ) {
		for ( var i: i32 = -${ R }; i <= ${ R }; i ++ ) {
			s = restoreTap( x + i, y + j );
			let q: f32 = min( 1.0, c[ ${ V } ] / s[ ${ V } ] );
			let w: f32 = q * q;
			n = n + w;
			for ( var a: i32 = 0; a < ${ V }; a ++ ) {
				s[ a ] = s[ a ] - c[ a ];
				m[ a ] = m[ a ] + s[ a ] * w;
			}
			for ( var a: i32 = 0; a < ${ F }; a ++ ) {
				for ( var b: i32 = a; b < ${ V }; b ++ ) {
					g[ a * ${ V } + b ] = g[ a * ${ V } + b ] + s[ a ] * s[ b ] * w;
				}
			}
		}
	}
	for ( var a: i32 = 0; a < ${ V }; a ++ ) {
		m[ a ] = m[ a ] / n;
	}
	for ( var a: i32 = 0; a < ${ F }; a ++ ) {
		for ( var b: i32 = a; b < ${ V }; b ++ ) {
			g[ a * ${ V } + b ] = g[ a * ${ V } + b ] / n - m[ a ] * m[ b ];
		}
		g[ a * ${ V } + a ] = g[ a * ${ V } + a ] + ${ DAMP };
	}
	// elimination, upper triangle: symmetric and positive, so no pivots
	for ( var k: i32 = 0; k < ${ F }; k ++ ) {
		for ( var a: i32 = k + 1; a < ${ F }; a ++ ) {
			let f: f32 = g[ k * ${ V } + a ] / g[ k * ${ V } + k ];
			for ( var b: i32 = a; b < ${ V }; b ++ ) {
				g[ a * ${ V } + b ] = g[ a * ${ V } + b ] - f * g[ k * ${ V } + b ];
			}
		}
	}
	for ( var h: i32 = 0; h < 3; h ++ ) {
		for ( var a: i32 = ${ F - 1 }; a >= 0; a -- ) {
			var t: f32 = g[ a * ${ V } + ${ F } + h ];
			for ( var b: i32 = a + 1; b < ${ F }; b ++ ) {
				t = t - g[ a * ${ V } + b ] * s[ b ];
			}
			s[ a ] = t / g[ a * ${ V } + a ];
			o[ h ] = o[ h ] - s[ a ] * m[ a ]; // the middle pixel is at 0, the mean at m
		}
	}
	return o;

}
`;

export const restoreDetailWGSL = /* wgsl */`
@group( 0 ) @binding( 0 ) var<storage, read> src: array<vec4f>;
@group( 0 ) @binding( 1 ) var dst: texture_storage_2d<rgba16float, write>;
@group( 0 ) @binding( 2 ) var raw: texture_2d<f32>;
@group( 0 ) @binding( 3 ) var albedo: texture_2d<f32>;
@group( 0 ) @binding( 4 ) var normal: texture_2d<f32>;

fn restoreTap( x: i32, y: i32 ) -> array<f32, ${ V + 1 }> {

	let dims = vec2i( textureDimensions( dst ) );
	let p = clamp( vec2i( x, y ), vec2i( 0 ), dims - 1 );
	let d = max( src[ p.y * dims.x + p.x ].rgb, vec3f( 0.0 ) );
	// a lone bright spark is noise whatever it lies on: at most four times the filtered light around it
	let r = clamp( textureLoad( raw, p, 0 ).rgb - d, - d, vec3f( 4.0 * max( d.r, max( d.g, d.b ) ) ) );
	let n = textureLoad( normal, p, 0 ).xyz * 2.0 - 1.0;
	return array<f32, ${ V + 1 }>( dot( textureLoad( albedo, p, 0 ).rgb, vec3f( 0.2126, 0.7152, 0.0722 ) ), length( n ), n.x, n.y, n.z, r.r, r.g, r.b, max( d.r, max( d.g, d.b ) ) + 0.00001 );

}
${ restoreFitWGSL }
@compute @workgroup_size( 8, 8 )
fn main( @builtin( global_invocation_id ) gid: vec3u ) {

	let dims = textureDimensions( dst );
	if ( gid.x >= dims.x || gid.y >= dims.y ) {

		return;

	}

	let c = src[ gid.y * dims.x + gid.x ];
	let o = restoreFit( i32( gid.x ), i32( gid.y ) );
	textureStore( dst, gid.xy, vec4f( max( c.rgb + vec3f( o[ 0 ], o[ 1 ], o[ 2 ] ), vec3f( 0.0 ) ), c.a ) );

}
`;
