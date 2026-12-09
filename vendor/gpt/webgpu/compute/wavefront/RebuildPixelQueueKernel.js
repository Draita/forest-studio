import { Vector2 } from 'three';
import { StorageBufferAttribute } from 'three/webgpu';
import { uniform, storage, textureStore, globalId } from 'three/tsl';
import { ComputeKernel } from '../ComputeKernel.js';
import { createSampleCountTarget, createVarianceTarget } from '../targets.js';
import { wgslTagFn } from 'three-mesh-bvh/webgpu';
import { SAMPLE_ACTIVE_FLAG, SAMPLE_CONVERGED_FLAG, SAMPLE_COUNT_MASK } from '../../constants.js';
import { pixelQueueInfoStruct } from './structs.js';

// Rebuilds the pixel queue, putting the pixels with fewer samples at the front. With a noise target it also retires
// the pixels whose noise estimate is under it (adaptive sampling): the converged flag keeps them off the queue, so
// the slots go to the pixels that are still noisy.
export class RebuildPixelQueueKernel extends ComputeKernel {

	constructor() {

		const params = {
			maxSamples: uniform( 0, 'uint' ),
			noiseTarget: uniform( 0 ),
			minAdaptiveSamples: uniform( 16, 'uint' ),
			targetDimensions: uniform( new Vector2() ),
			sampleCountTarget: textureStore( createSampleCountTarget() ).toReadWrite(),
			varianceTarget: textureStore( createVarianceTarget() ).toReadOnly(),
			pixelQueue: storage( new StorageBufferAttribute( 1, 1 ), 'uint' ),
			pixelQueueInfo: storage( new StorageBufferAttribute( 1, 1 ), pixelQueueInfoStruct ),
			globalId: globalId,
		};

		const fn = wgslTagFn/* wgsl */`
			fn compute( maxSamples: u32, noiseTarget: f32, minAdaptiveSamples: u32, targetDimensions: vec2u, globalId: vec3u ) -> void {

				let uv = globalId.xy;
				if ( uv.x >= targetDimensions.x || uv.y >= targetDimensions.y ) {

					return;

				}

				let combinedField = textureLoad( ${ params.sampleCountTarget }, uv ).r;
				let samples = combinedField & ${ SAMPLE_COUNT_MASK }u;
				let isActive = ( combinedField & ${ SAMPLE_ACTIVE_FLAG }u ) != 0u;
				if ( isActive ) {

					return;

				}

				let isFinished = ( maxSamples != 0u && samples >= maxSamples ) || ( combinedField & ${ SAMPLE_CONVERGED_FLAG }u ) != 0u;
				if ( isFinished ) {

					return;

				}

				// The standard error of the pixel's mean, which must also hold for its neighbours' average, so a lucky
				// pixel in a noisy area, or a pixel next to an under-sampled one, keeps sampling. Both then fall
				// together and the retired pixels leave no tile or blotch edge, only a uniform noise level.
				if ( noiseTarget > 0.0 && samples >= minAdaptiveSamples ) {

					let dims = vec2i( targetDimensions );
					var offsets = array<vec2i, 5>( vec2i( 0, 0 ), vec2i( 1, 0 ), vec2i( - 1, 0 ), vec2i( 0, 1 ), vec2i( 0, - 1 ) );
					var ownError = 0.0;
					var neighbourError = 0.0;
					for ( var i = 0u; i < 5u; i ++ ) {

						let p = vec2u( clamp( vec2i( uv ) + offsets[ i ], vec2i( 0 ), dims - vec2i( 1 ) ) );
						let n = f32( textureLoad( ${ params.sampleCountTarget }, p ).r & ${ SAMPLE_COUNT_MASK }u );
						var error = 1.0;
						if ( n >= 2.0 ) {

							error = sqrt( max( textureLoad( ${ params.varianceTarget }, p, 1 ).r, 0.0 ) / ( n - 1.0 ) / n );

						}

						if ( i == 0u ) {

							ownError = error;

						} else {

							neighbourError += 0.25 * error;

						}

					}

					if ( ownError < noiseTarget && neighbourError < 1.5 * noiseTarget ) {

						textureStore( ${ params.sampleCountTarget }, uv, vec4( combinedField | ${ SAMPLE_CONVERGED_FLAG }u ) );
						return;

					}

				}

				// TODO: the midpoint comes from the previous rebuild's sample range, a pass late. Measuring the range
				// before the rebuild needs another full resolution pass
				var queueIndex: u32;
				if ( samples <= atomicLoad( &${ params.pixelQueueInfo }[ 0 ].sampleCountMidpoint ) ) {

					queueIndex = atomicAdd( &${ params.pixelQueueInfo }[ 0 ].frontCount, 1u );

				} else {

					queueIndex = arrayLength( &${ params.pixelQueue } ) - 1u - atomicAdd( &${ params.pixelQueueInfo }[ 0 ].backCount, 1u );

				}

				${ params.pixelQueue }[ queueIndex ] = ( uv.x << 16 ) | uv.y;

				// checked first so most threads skip the atomics
				if ( samples < atomicLoad( &${ params.pixelQueueInfo }[ 0 ].minSamples ) ) {

					atomicMin( &${ params.pixelQueueInfo }[ 0 ].minSamples, samples );

				}

				if ( samples > atomicLoad( &${ params.pixelQueueInfo }[ 0 ].maxSamples ) ) {

					atomicMax( &${ params.pixelQueueInfo }[ 0 ].maxSamples, samples );

				}

			}
		`;

		super( fn( params ) );

		this.defineUniformAccessors( params );

	}

}
