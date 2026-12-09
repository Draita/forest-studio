import { textureStore, globalId } from 'three/tsl';
import { ComputeKernel } from '../ComputeKernel.js';
import { createSampleCountTarget } from '../targets.js';
import { wgslTagFn } from 'three-mesh-bvh/webgpu';
import { SAMPLE_CONVERGED_FLAG } from '../../constants.js';

// Takes the converged flag off every pixel, for a changed noise target. The pixel queue picks the pixels up at its next rebuild.
export class ClearConvergedKernel extends ComputeKernel {

	constructor() {

		const params = {
			sampleCountTarget: textureStore( createSampleCountTarget() ).toReadWrite(),
			globalId: globalId,
		};

		const fn = wgslTagFn/* wgsl */`
			fn compute( globalId: vec3u ) -> void {

				let dims = textureDimensions( ${ params.sampleCountTarget } );
				if ( globalId.x >= dims.x || globalId.y >= dims.y ) {

					return;

				}

				let combinedField = textureLoad( ${ params.sampleCountTarget }, globalId.xy ).r;
				if ( ( combinedField & ${ SAMPLE_CONVERGED_FLAG }u ) != 0u ) {

					textureStore( ${ params.sampleCountTarget }, globalId.xy, vec4( combinedField & ~${ SAMPLE_CONVERGED_FLAG }u ) );

				}

			}
		`;

		super( fn( params ) );

		this.defineUniformAccessors( params );

	}

}
