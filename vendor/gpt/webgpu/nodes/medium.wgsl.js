import { StructTypeNode, Vector4 } from 'three/webgpu';
import { uniform } from 'three/tsl';
import { wgslTagFn, rayStruct, contextProxy, contextProxyFn } from 'three-mesh-bvh/webgpu';
import { LIGHT_FAR_DISTANCE } from './lights.wgsl.js';
import { rand2, RNG_INDEX_MEDIUM_DISTANCE, RNG_INDEX_MEDIUM_DIRECTION } from './random.wgsl.js';
import { sampleHenyeyGreensteinFn } from './sampling.wgsl.js';
import { DependentStructTypeNode } from './DependentStructTypeNode.js';

// Random walk subsurface scattering, following Cycles' subsurface_random_walk.h
// https://github.com/blender/cycles/blob/a456b761034dda42c32eef9f4aae0fa5a5c9f604/src/kernel/integrator/subsurface_random_walk.h

// the smallest attenuation color used to derive a medium's extinction, keeping the log finite
const MEDIUM_MIN_ATTENUATION = 1e-6;

// the throughput below which a walk stops, matching Cycles' VOLUME_THROUGHPUT_EPSILON
export const MEDIUM_THROUGHPUT_EPSILON = 1e-6;

// the largest phase anisotropy used, short of the +/- 1 delta phase function the scatter albedo
// inversion and the Henyey-Greenstein pdf divide by zero at
const MEDIUM_MAX_ANISOTROPY = 0.999;

// The volumes a path is inside of, by material index, as in Cycles' volume_stack.h. A slot without a volume holds
// MEDIUM_STACK_EMPTY
// TODO: separate objects with the same material share a slot, so overlapping or nested ones aren't tracked
// apart. This could be handled more robustly with a per object id, but is skipped for now
const MEDIUM_STACK_SIZE = 4;
const MEDIUM_STACK_EMPTY = 0xffffffff;
export const mediumStackStruct = new StructTypeNode( {
	ids: `array<u32, ${ MEDIUM_STACK_SIZE }>`,
}, 'MediumStack' );

// the most volume hits "getMediumStackAtPoint" steps through, as in Cycles
const MEDIUM_STACK_INIT_STEPS = 2 * MEDIUM_STACK_SIZE;

// shadow rays at least this long go to distant lights, whose distance is the far distance
const MEDIUM_DISTANT_SHADOW_DISTANCE = 0.5 * LIGHT_FAR_DISTANCE;

// The medium a path is in: the combined media of its stack of fog and absorbing volumes, or the volume of a
// subsurface walk, which isn't on the stack. "scatters" and "subsurface" are uints so the struct can be held in a
// storage buffer. A scatter event in fog is a path vertex, where a subsurface walk takes no light sample
const mediumMembers = {
	extinction: 'vec3f',
	scatters: 'uint',

	albedo: 'vec3f',
	anisotropy: 'float',

	subsurface: 'uint',

	// forest-studio: fog density falling off with height, density = extinction * exp( - hk * ( y - hy ) ). For the segment
	// being traced, "hs" is that factor at its origin and "hb" its rate per unit distance along it (hk * direction.y)
	hk: 'float',
	hy: 'float',
	hs: 'float',
	hb: 'float',

	// forest-studio: the main fog layer taken analytically (see "fogMain"): its share of "extinction", and the part of the
	// segment being traced that lies inside its height range, from "mta" to "mtb" along it (empty when mtb <= mta)
	mx: 'vec3f',
	mta: 'float',
	mtb: 'float',
};

export const mediumStruct = new DependentStructTypeNode( {
	stack: mediumStackStruct.name,
	...mediumMembers,
}, 'Medium', [ mediumStackStruct ] );

// three.js can't size array or struct members, so the struct is sized with the stack as uints
const stackAsUints = {};
for ( let i = 0; i < MEDIUM_STACK_SIZE; i ++ ) {

	stackAsUints[ `stack${ i }` ] = 'uint';

}

mediumStruct.getLength = () => new StructTypeNode( { ...stackAsUints, ...mediumMembers } ).getLength();

// Returns the single scatter albedo of a volume from its perceived multi scatter albedo and phase anisotropy, using
// the inversion from "KHR_materials_scatter" (after Kulla and Conty 2017). A zero multi scatter albedo maps to zero
// https://github.com/KhronosGroup/glTF/pull/2579
const getSingleScatterAlbedoFn = wgslTagFn/* wgsl */`

	fn getSingleScatterAlbedo( multiscatterAlbedo: vec3f, anisotropy: f32 ) -> vec3f {

		let a = multiscatterAlbedo;
		let s = clamp( 4.09712 + 4.20863 * a - sqrt( 9.59217 + 41.6808 * a + 17.7126 * a * a ), vec3f( 0.0 ), vec3f( 1.0 ) );
		let s2 = select( s * s, vec3f( 1.0 ), a <= vec3f( 0.0 ) );
		return ( 1.0 - s2 ) / ( 1.0 - anisotropy * s2 );

	}

`;

// forest-studio: the main fog layer (src/fog.js, the 10 km map's 40 km wide layer) decided from the ray's height instead of by its
// mesh: a plain height range [y0, y1] that covers everything, so a ray is inside it by its height alone. It was a cylinder whose
// boundary hits cost a shapecast each (camera rays: up to 8 to find the layer they start in, shadow rays: every crossing) and
// were a transparent bounce each. Off (b.z = 0) every kernel behaves as before.
//   a = ( extinction r, g, b at the base height, height falloff per metre ), b = ( base height y0, top y1, on, 1 = camera segments leave it to the veil of clouds.wgsl.js ), c = ( single scatter albedo r, g, b, anisotropy )
export const fogMain = { a: uniform( new Vector4() ), b: uniform( new Vector4() ), c: uniform( new Vector4() ) };
// forest-studio: the fog's lost multiple scattering. A path out of fog bounces ends at its last vertex, which cut the light that fog of albedo 0.995
// scatters on many more times (low fog rendered darker than Live's, which is the sky's own colour). xyz = the sky's mean radiance, w = the share of
// it a thick fog returns (0 = off). The last vertex adds it times how thick the fog is above that vertex (1 - e^-optical depth to the top), so thin
// high fog gets none and no light is made where there was no fog to scatter it
export const fogEnergy = uniform( new Vector4() );
// the layer's reach along a ray: the cylinder's radius (20 km, the distance its wall was)
const FOG_MAIN_REACH = 20000;

// forest-studio: ( 1 - e^-x ) / x, stable near zero: the optical depth of a segment of length t with exponential
// density is "density at its start * t * fogE( rate * t )"
const fogEFn = wgslTagFn/* wgsl */`

	fn fogE( x: f32 ) -> f32 {

		return select( ( 1.0 - exp( - x ) ) / x, 1.0 - x * ( 0.5 - x / 6.0 ), abs( x ) < 1e-3 );

	}

`;

// the part of a ray from height "oy" going "dy" up per unit distance that lies in the main layer's height range: ( from, to ), empty when to <= from
export const getFogMainWindowFn = wgslTagFn/* wgsl */`

	fn getFogMainWindow( oy: f32, dy: f32 ) -> vec2f {

		let y0 = ${ fogMain.b }.x;
		let y1 = ${ fogMain.b }.y;
		var lo = 0.0;
		var hi = - 1.0;
		if ( abs( dy ) < 1e-6 ) {

			if ( oy >= y0 && oy <= y1 ) {

				hi = ${ FOG_MAIN_REACH }.0;

			}

		} else {

			let ta = ( y0 - oy ) / dy;
			let tb = ( y1 - oy ) / dy;
			lo = max( min( ta, tb ), 0.0 );
			hi = min( max( ta, tb ), ${ FOG_MAIN_REACH }.0 );

		}

		return vec2f( lo, hi );

	}

`;

// the optical depth of the segment from t0 to t1 (either order: the result is signed) along a ray through fog that falls
// off with height
export const getHeightFogDepthFn = wgslTagFn/* wgsl */`

	fn getHeightFogDepth( extinction: vec3f, hk: f32, hy: f32, oy: f32, dy: f32, t0: f32, t1: f32 ) -> vec3f {

		let len = t1 - t0;
		return extinction * exp( clamp( - hk * ( oy + dy * t0 - hy ), - 60.0, 60.0 ) ) * len * ${ fogEFn }( hk * dy * len );

	}

`;

// sets the medium's height factors for a segment traced from "origin" along "direction"
export const setMediumRayFn = wgslTagFn/* wgsl */`

	fn setMediumRay( medium: ptr<function, ${ mediumStruct }>, origin: vec3f, direction: vec3f ) -> void {

		medium.hs = exp( clamp( - medium.hk * ( origin.y - medium.hy ), - 60.0, 60.0 ) );
		medium.hb = medium.hk * direction.y;
		if ( any( medium.mx > vec3f( 0.0 ) ) ) {

			let w = ${ getFogMainWindowFn }( origin.y, direction.y );
			medium.mta = w.x;
			medium.mtb = w.y;

		}

	}

`;

// forest-studio: on a camera segment the main layer is not sampled: the veil (nodes/clouds.wgsl.js getCloudVeil) puts it in front of what
// the ray meets, by Live's law and without noise. An empty window takes it out of the segment, and any later segment has it again
export const clearCameraFogFn = wgslTagFn/* wgsl */`

	fn clearCameraFog( medium: ptr<function, ${ mediumStruct }> ) -> void {

		if ( ${ fogMain.b }.w > 0.5 ) {

			medium.mta = 0.0;
			medium.mtb = - 1.0;

		}

	}

`;

// the medium's transmittance over the first "dist" of the segment
// forest-studio: the optical depth of the first "dist" of the segment: the medium's own part over all of it, the main layer's part over its window
const getMediumDepthFn = wgslTagFn/* wgsl */`

	fn getMediumDepth( medium: ${ mediumStruct }, distance: f32 ) -> vec3f {

		// forest-studio: a descending ray that found no surface has the far distance, where exp( - hb * dist ) overflows to infinity and a channel
		// without the base extinction made 0 * inf = NaN: the weight of the segment was NaN and the pixel a white dot. Capped where the depth is
		// already enormous (e^60), the transmittance is zero there as it was
		let dist = select( distance, min( distance, - 60.0 / min( medium.hb, - 1e-30 ) ), medium.hb < 0.0 );
		var depth = max( medium.extinction - medium.mx, vec3f( 0.0 ) ) * medium.hs * dist * ${ fogEFn }( medium.hb * dist );
		let t1 = min( dist, medium.mtb );
		if ( t1 > medium.mta ) {

			depth += medium.mx * medium.hs * ( t1 * ${ fogEFn }( medium.hb * t1 ) - medium.mta * ${ fogEFn }( medium.hb * medium.mta ) );

		}

		return depth;

	}

`;

// the medium's density at distance "dist" along the segment
const getMediumDensityFn = wgslTagFn/* wgsl */`

	fn getMediumDensity( medium: ${ mediumStruct }, dist: f32 ) -> vec3f {

		let inMain = dist >= medium.mta && dist <= medium.mtb;
		return ( max( medium.extinction - medium.mx, vec3f( 0.0 ) ) + select( vec3f( 0.0 ), medium.mx, inMain ) ) * medium.hs * exp( - medium.hb * dist );

	}

`;

const getMediumTransmittanceFn = wgslTagFn/* wgsl */`

	fn getMediumTransmittance( medium: ${ mediumStruct }, dist: f32 ) -> vec3f {

		return exp( - ${ getMediumDepthFn }( medium, dist ) );

	}

`;

const getMaterialMedium = contextProxyFn( 'shadingModel.fns.getMaterialMedium' );
const raycastOutput = contextProxy( 'bvhData.fns.raycastFirstHit.outputType' );
const raycastFirstHitFn = contextProxy( 'bvhData.fns.raycastFirstHit' );

// the result of a step of a random walk through a subsurface medium
export const MEDIUM_WALK_SCATTERED = 0;
export const MEDIUM_WALK_SURFACE = 1;
export const MEDIUM_WALK_TERMINATED = 2;

// returns a material's extinction from its glTF attenuation, zero for one without a volume
export const getMaterialExtinctionFn = wgslTagFn/* wgsl */`

	fn getMaterialExtinction( attenuationColor: vec3f, attenuationDistance: f32 ) -> vec3f {

		return - log( max( attenuationColor, vec3f( ${ MEDIUM_MIN_ATTENUATION } ) ) ) / attenuationDistance;

	}

`;

// Returns whether the material's volume scatters, a subsurface volume a path walks through after refracting into it
// rather than one on the stack
export const isSubsurfaceMaterialFn = wgslTagFn/* wgsl */`

	fn isSubsurfaceMaterial( materialIndex: u32 ) -> bool {

		let material = ${ getMaterialMedium }( materialIndex );
		return material.scatterStrength > 0.0 && any( material.multiscatterColor > vec3f( 0.0 ) ) && any( material.extinction > vec3f( 0.0 ) );

	}

`;

// Returns the medium of a subsurface walk through the material's volume
export const getSubsurfaceMediumFn = wgslTagFn/* wgsl */`

	fn getSubsurfaceMedium( materialIndex: u32 ) -> ${ mediumStruct } {

		let material = ${ getMaterialMedium }( materialIndex );
		let anisotropy = clamp( material.scatterAnisotropy, - ${ MEDIUM_MAX_ANISOTROPY }, ${ MEDIUM_MAX_ANISOTROPY } );

		var medium: ${ mediumStruct };
		medium.extinction = material.extinction;
		medium.albedo = ${ getSingleScatterAlbedoFn }( material.multiscatterColor * material.scatterStrength, anisotropy );
		medium.anisotropy = anisotropy;
		medium.scatters = 1u;
		medium.subsurface = 1u;
		medium.hk = 0.0;
		medium.hy = 0.0;
		medium.hs = 1.0;
		medium.hb = 0.0;
		return medium;

	}

`;

// Adds the material's volume to an empty slot of the stack. A volume without extinction, a subsurface volume, one
// already on the stack, or one past a full stack is not added
export const addToMediumStackFn = wgslTagFn/* wgsl */`

	fn addToMediumStack( stack: ptr<function, ${ mediumStackStruct }>, materialIndex: u32 ) -> void {

		if ( all( ${ getMaterialMedium }( materialIndex ).extinction <= vec3f( 0.0 ) ) || ${ isSubsurfaceMaterialFn }( materialIndex ) ) {

			return;

		}

		for ( var i = 0u; i < ${ MEDIUM_STACK_SIZE }u; i ++ ) {

			if ( stack.ids[ i ] == materialIndex ) {

				return;

			}

		}

		for ( var i = 0u; i < ${ MEDIUM_STACK_SIZE }u; i ++ ) {

			if ( stack.ids[ i ] == ${ MEDIUM_STACK_EMPTY }u ) {

				stack.ids[ i ] = materialIndex;
				return;

			}

		}

	}

`;

// Empties the slot holding the material's volume
export const removeFromMediumStackFn = wgslTagFn/* wgsl */`

	fn removeFromMediumStack( stack: ptr<function, ${ mediumStackStruct }>, materialIndex: u32 ) -> void {

		for ( var i = 0u; i < ${ MEDIUM_STACK_SIZE }u; i ++ ) {

			if ( stack.ids[ i ] == materialIndex ) {

				stack.ids[ i ] = ${ MEDIUM_STACK_EMPTY }u;

			}

		}

	}

`;

// Returns a stack without any volumes
export const getEmptyMediumStackFn = wgslTagFn/* wgsl */`

	fn getEmptyMediumStack() -> ${ mediumStackStruct } {

		var stack: ${ mediumStackStruct };
		for ( var i = 0u; i < ${ MEDIUM_STACK_SIZE }u; i ++ ) {

			stack.ids[ i ] = ${ MEDIUM_STACK_EMPTY }u;

		}

		return stack;

	}

`;

// Returns the volumes containing the point, as in Cycles' integrator_volume_stack_init: stepping through the volume
// hits along a ray, a volume exited before it's entered contains the point. Assumes closed volumes
export const getMediumStackAtPointFn = wgslTagFn/* wgsl */`

	fn getMediumStackAtPoint( point: vec3f ) -> ${ mediumStackStruct } {

		var ray: ${ rayStruct };
		ray.origin = point;
		// forest-studio: straight up, out of the terrain and forest at once (any direction works for closed volumes); along
		// +z the ray skimmed the ground through the whole scene's BVH, up to 8 times, for every camera ray
		ray.direction = vec3f( 0.0, 1.0, 0.0 );
		ray.maxDist = 0.0;

		var stack = ${ getEmptyMediumStackFn }();

		// the volumes entered along the ray
		var enclosed: ${ mediumStackStruct };
		var enclosedCount = 0u;

		// negative so a hit at the point itself counts
		var minDist = - 1.0;
		for ( var step = 0u; step < ${ MEDIUM_STACK_INIT_STEPS }u && enclosedCount < ${ MEDIUM_STACK_SIZE }u; step ++ ) {

			var hit: ${ contextProxy( 'bvhData.fns.raycastVolumeHit.outputType' ) };
			hit.didHit = false;
			hit.minDist = minDist;
			${ contextProxy( 'bvhData.fns.raycastVolumeHit' ) }( ray, &hit );
			if ( ! hit.didHit ) {

				break;

			}

			if ( hit.side < 0.0 ) {

				// exiting a volume that wasn't entered: the point is inside it
				var wasEntered = false;
				for ( var i = 0u; i < enclosedCount; i ++ ) {

					wasEntered = wasEntered || enclosed.ids[ i ] == hit.materialIndex;

				}

				if ( ! wasEntered ) {

					${ addToMediumStackFn }( &stack, hit.materialIndex );

				}

			} else {

				enclosed.ids[ enclosedCount ] = hit.materialIndex;
				enclosedCount ++;

			}

			minDist = hit.dist;

		}

		return stack;

	}

`;

// Returns the combined medium of all the stack's volumes, as if inside them all at once: coefficients summed as
// in Cycles, with the anisotropy averaged by scattering. Only fog scatters, the other volumes only absorb
export const getCombinedMediumFn = wgslTagFn/* wgsl */`

	fn getCombinedMedium( stack: ${ mediumStackStruct } ) -> ${ mediumStruct } {

		var extinction = vec3f( 0.0 );
		var scattering = vec3f( 0.0 );
		var maxAlbedo = vec3f( 0.0 );
		var anisotropy = 0.0;
		var anisotropyWeight = 0.0;
		var hk = 0.0;
		var hy = 0.0;
		var mixed = false;
		var mx = vec3f( 0.0 );
		var ids = stack.ids;
		// forest-studio: the main layer is always among the volumes, decided from the height by the segment's window
		if ( ${ fogMain.b }.z > 0.5 ) {

			let mExt = ${ fogMain.a }.xyz;
			let mAlbedo = ${ fogMain.c }.xyz;
			let mAnisotropy = clamp( ${ fogMain.c }.w, - ${ MEDIUM_MAX_ANISOTROPY }, ${ MEDIUM_MAX_ANISOTROPY } );
			hk = ${ fogMain.a }.w;
			hy = ${ fogMain.b }.x;
			mx = mExt;
			extinction += mExt;
			scattering += mAlbedo * mExt;
			maxAlbedo = max( maxAlbedo, mAlbedo );
			let mWeight = dot( mAlbedo * mExt, vec3f( 1.0 / 3.0 ) );
			anisotropy += mAnisotropy * mWeight;
			anisotropyWeight += mWeight;

		}

		for ( var i = 0u; i < ${ MEDIUM_STACK_SIZE }u; i ++ ) {

			if ( ids[ i ] == ${ MEDIUM_STACK_EMPTY }u ) {

				continue;

			}

			let material = ${ getMaterialMedium }( ids[ i ] );
			let entryAnisotropy = clamp( material.scatterAnisotropy, - ${ MEDIUM_MAX_ANISOTROPY }, ${ MEDIUM_MAX_ANISOTROPY } );
			// forest-studio: fog volumes sharing one height falloff sum exactly into one, rescaled to the first one's base height
			var entryExtinction = material.extinction;
			if ( material.fogVolume ) {

				if ( hk == 0.0 && hy == 0.0 ) {

					hk = material.hk;
					hy = material.hy;

				}

				entryExtinction *= exp( hk * ( material.hy - hy ) );

			} else {

				mixed = true;

			}

			// a fog volume's color is its single scatter albedo already
			let entryAlbedo = select( vec3f( 0.0 ), material.multiscatterColor, material.fogVolume );
			let entryScattering = entryAlbedo * entryExtinction;
			let weight = dot( entryScattering, vec3f( 1.0 / 3.0 ) );
			extinction += entryExtinction;
			scattering += entryScattering;
			maxAlbedo = max( maxAlbedo, entryAlbedo );
			anisotropy += entryAnisotropy * weight;

			anisotropyWeight += weight;

		}

		// channels without extinction keep the largest albedo for the channel choice
		var medium: ${ mediumStruct };
		medium.stack = stack;
		medium.subsurface = 0u;
		medium.extinction = extinction;
		medium.albedo = select( maxAlbedo, scattering / extinction, extinction > vec3f( 0.0 ) );
		medium.anisotropy = select( 0.0, anisotropy / anisotropyWeight, anisotropyWeight > 0.0 );
		medium.scatters = select( 0u, 1u, any( medium.albedo > vec3f( 0.0 ) ) && any( extinction > vec3f( 0.0 ) ) );
		// height falloff only for fog alone: mixed with another volume (fog inside water) the fog keeps its base density
		medium.hk = select( hk, 0.0, mixed );
		medium.hy = hy;
		medium.hs = 1.0;
		medium.hb = 0.0;
		medium.mx = mx;
		return medium;

	}

`;

// Returns the stack a surface's shadow ray starts in. A light on the far side of a volume's boundary is reached
// through it, entering or leaving the volume
export const getShadowMediumStackFn = wgslTagFn/* wgsl */`

	fn getShadowMediumStack(
		stack: ${ mediumStackStruct }, materialIndex: u32, side: f32, thinWall: bool,
		direction: vec3f, lightDirection: vec3f, normal: vec3f,
	) -> ${ mediumStackStruct } {

		var result = stack;
		let crossesSurface = dot( direction, normal ) * dot( lightDirection, normal ) > 0.0;
		if ( crossesSurface && ! thinWall ) {

			if ( side > 0.0 ) {

				${ addToMediumStackFn }( &result, materialIndex );

			} else {

				${ removeFromMediumStackFn }( &result, materialIndex );

			}

		}

		return result;

	}

`;

// Returns the distance a shadow ray's fog depth is measured back from: the light's. A distant light is outside of
// every closed volume, so the depth is measured from the origin instead, where a far distance would lose its precision
export const getFogShadowDistanceFn = wgslTagFn/* wgsl */`

	fn getFogShadowDistance( maxDist: f32 ) -> f32 {

		return select( maxDist, 0.0, maxDist >= ${ MEDIUM_DISTANT_SHADOW_DISTANCE } );

	}

`;

// Returns the optical depth of the media a shadow ray starts in, up to the fog shadow distance. The traversal passes
// fog boundaries in any order, adding their depth back from the same distance, so together they cover the ray
export const getShadowMediumDepthFn = wgslTagFn/* wgsl */`

	fn getShadowMediumDepth( stack: ${ mediumStackStruct }, origin: vec3f, direction: vec3f, maxDist: f32 ) -> vec3f {

		let medium = ${ getCombinedMediumFn }( stack );
		var depth = ${ getHeightFogDepthFn }( max( medium.extinction - medium.mx, vec3f( 0.0 ) ), medium.hk, medium.hy, origin.y, direction.y, 0.0, ${ getFogShadowDistanceFn }( maxDist ) );
		// forest-studio: the main layer, over the part of the ray inside its height range up to the light (the layer's reach for a distant one)
		if ( any( medium.mx > vec3f( 0.0 ) ) ) {

			let w = ${ getFogMainWindowFn }( origin.y, direction.y );
			let reach = select( min( maxDist, ${ FOG_MAIN_REACH }.0 ), ${ FOG_MAIN_REACH }.0, maxDist <= 0.0 || maxDist >= ${ MEDIUM_DISTANT_SHADOW_DISTANCE } );
			let hi = min( w.y, reach );
			if ( hi > w.x ) {

				depth += ${ getHeightFogDepthFn }( medium.mx, medium.hk, medium.hy, origin.y, direction.y, w.x, hi );

			}

		}

		return depth;

	}

`;

// Returns the light a shadow ray lets through: what the partially transparent surfaces passed let through, times
// the transmittance of the media of the given optical depth on the way
export const getShadowTransmittanceFn = wgslTagFn/* wgsl */`

	fn getShadowTransmittance( depth: vec3f, occlusion: f32 ) -> vec3f {

		return ( 1.0 - occlusion ) * exp( - max( depth, vec3f( 0.0 ) ) );

	}

`;

// Returns the probability of sampling each color channel's distance, in proportion to throughput times albedo
// https://github.com/blender/cycles/blob/a456b761034dda42c32eef9f4aae0fa5a5c9f604/src/kernel/closure/volume.h#L157
export const getMediumChannelPdfFn = wgslTagFn/* wgsl */`

	fn getMediumChannelPdf( throughput: vec3f, albedo: vec3f ) -> vec3f {

		let weights = abs( throughput * albedo );
		let weightSum = weights.r + weights.g + weights.b;
		if ( weightSum > 0.0 ) {

			return weights / weightSum;

		}

		return vec3f( 1.0 / 3.0 );

	}

`;

// returns the sampled distance to the next scatter event, using one color channel's extinction
export const sampleMediumDistanceFn = wgslTagFn/* wgsl */`

	fn sampleMediumDistance( medium: ${ mediumStruct }, channelPdf: vec3f, u: vec2f ) -> f32 {

		var channel = 2u;
		if ( u.x < channelPdf.r ) {

			channel = 0u;

		} else if ( u.x < channelPdf.r + channelPdf.g ) {

			channel = 1u;

		}

		// a channel with no extinction never scatters, and WGSL doesn't guarantee an infinite quotient
		let extinction = medium.extinction[ channel ];
		if ( extinction <= 0.0 ) {

			return ${ LIGHT_FAR_DISTANCE };

		}

		// forest-studio: inverts the optical depth of exponential height fog. A ray climbing out of it may never gather
		// the sampled depth, and passes through. The main layer adds its part over its window [ mta, mtb ]: the depth is
		// piecewise in the distance, so it is inverted per piece
		let hs = medium.hs;
		let hb = medium.hb;
		let ao = max( ( extinction - medium.mx[ channel ] ) * hs, 0.0 );
		let am = select( 0.0, medium.mx[ channel ] * hs, medium.mtb > medium.mta );
		let depth = - log( 1.0 - u.y );
		var y = depth / max( ao, 1e-30 );
		if ( am > 0.0 ) {

			let fa = medium.mta * ${ fogEFn }( hb * medium.mta );
			let fb = medium.mtb * ${ fogEFn }( hb * medium.mtb );
			if ( depth < ao * fa ) {

				y = depth / ao;

			} else if ( depth < ( ao + am ) * fb - am * fa ) {

				y = ( depth + am * fa ) / ( ao + am );

			} else if ( ao > 0.0 ) {

				y = ( depth - am * ( fb - fa ) ) / ao;

			} else {

				return ${ LIGHT_FAR_DISTANCE };

			}

		} else if ( ao <= 0.0 ) {

			return ${ LIGHT_FAR_DISTANCE };

		}

		let x = y * hb;
		if ( x >= 1.0 ) {

			return ${ LIGHT_FAR_DISTANCE };

		}

		return y * select( - log( 1.0 - x ) / x, 1.0 + x * ( 0.5 + x / 3.0 ), abs( x ) < 1e-3 );

	}

`;

// returns the per channel pdf of a segment: of scattering at "dist", or of passing it when it didn't scatter
export const getMediumDistancePdfFn = wgslTagFn/* wgsl */`

	fn getMediumDistancePdf( medium: ${ mediumStruct }, dist: f32, scattered: bool ) -> vec3f {

		let transmittance = ${ getMediumTransmittanceFn }( medium, dist );
		return select( transmittance, ${ getMediumDensityFn }( medium, dist ) * transmittance, scattered );

	}

`;

// Returns the scatter distance sampled for a segment in fog, which the segment is traced up to, or zero outside of fog
export const sampleFogDistanceFn = wgslTagFn/* wgsl */`

	fn sampleFogDistance( medium: ${ mediumStruct }, throughput: vec3f, u: vec2f ) -> f32 {

		if ( medium.scatters == 0u || medium.subsurface != 0u ) {

			return 0.0;

		}

		return ${ sampleMediumDistanceFn }( medium, ${ getMediumChannelPdfFn }( throughput, medium.albedo ), u );

	}

`;

// Returns the weight of a traced segment through its medium. A medium that only absorbs attenuates it to the surface.
// Fog, traced up to the scatter distance, weights scattering there when no surface is nearer, or reaching the surface,
// zero when the segment's pdf is. A walked segment, with no scatter distance, was weighted by its walk
export const getMediumSegmentWeightFn = wgslTagFn/* wgsl */`

	fn getMediumSegmentWeight( medium: ${ mediumStruct }, throughput: vec3f, scatterDist: f32, surfaceDist: f32 ) -> vec3f {

		if ( medium.scatters == 0u ) {

			return ${ getMediumTransmittanceFn }( medium, surfaceDist );

		}

		if ( scatterDist <= 0.0 ) {

			return vec3f( 1.0 );

		}

		let scattered = scatterDist < surfaceDist;
		let segmentDist = select( surfaceDist, scatterDist, scattered );
		let transmittance = ${ getMediumTransmittanceFn }( medium, segmentDist );
		let distancePdf = dot( ${ getMediumChannelPdfFn }( throughput, medium.albedo ), ${ getMediumDistancePdfFn }( medium, segmentDist, scattered ) );
		if ( distancePdf <= 0.0 ) {

			return vec3f( 0.0 );

		}

		return select( transmittance, medium.albedo * ${ getMediumDensityFn }( medium, segmentDist ) * transmittance, scattered ) / distancePdf;

	}

`;

// One step of a random walk through a subsurface medium, as in Cycles' subsurface_random_walk: the ray is traced up to
// a sampled scatter event, where it scatters, or reaches a surface first, weighted by the chance of not scattering
// before it. "throughput" is the path's with the walk's weight so far, which chooses the sampled channel and ends a
// walk once negligible. The walk also ends once the subsurface bounces, counted separately from bounces, run out
export const walkMediumStepFn = wgslTagFn/* wgsl */`

	fn walkMediumStep(
		medium: ${ mediumStruct }, throughput: vec3f, maxSubsurfaceBounces: u32,
		ray: ptr<function, ${ rayStruct }>, hitResult: ptr<function, ${ raycastOutput }>,
		weight: ptr<function, vec3f>, subsurfaceBounces: ptr<function, u32>,
	) -> u32 {

		// only trace up to the sampled scatter event
		let channelPdf = ${ getMediumChannelPdfFn }( throughput, medium.albedo );
		let scatterDist = ${ sampleMediumDistanceFn }( medium, channelPdf, ${ rand2 }( ${ RNG_INDEX_MEDIUM_DISTANCE } ) );
		ray.maxDist = scatterDist;

		let didHit = ${ raycastFirstHitFn }( *ray, hitResult );
		let surfaceDist = select( ${ LIGHT_FAR_DISTANCE }, hitResult.dist, didHit );

		let scattered = scatterDist < surfaceDist;
		let segmentDist = select( surfaceDist, scatterDist, scattered );
		let transmittance = exp( - medium.extinction * segmentDist );
		let distancePdf = dot( channelPdf, ${ getMediumDistancePdfFn }( medium, segmentDist, scattered ) );
		if ( distancePdf <= 0.0 ) {

			return ${ MEDIUM_WALK_TERMINATED }u;

		}

		if ( ! scattered ) {

			// reaching the surface, weighted by the chance of not scattering before it
			*weight = transmittance / distancePdf;
			return ${ MEDIUM_WALK_SURFACE }u;

		}

		*weight = medium.albedo * medium.extinction * transmittance / distancePdf;
		ray.origin += ray.direction * scatterDist;
		ray.direction = ${ sampleHenyeyGreensteinFn }( ray.direction, medium.anisotropy, ${ rand2 }( ${ RNG_INDEX_MEDIUM_DIRECTION } ) );

		// capped separately from bounces, and ends once the throughput is negligible
		*subsurfaceBounces += 1u;
		let walkThroughput = throughput * ( *weight );
		if ( *subsurfaceBounces >= maxSubsurfaceBounces || max( max( walkThroughput.r, walkThroughput.g ), walkThroughput.b ) < ${ MEDIUM_THROUGHPUT_EPSILON } ) {

			return ${ MEDIUM_WALK_TERMINATED }u;

		}

		return ${ MEDIUM_WALK_SCATTERED }u;

	}

`;
