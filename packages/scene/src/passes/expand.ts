import { mulberry32 } from '@vts/swf-core';
import { generateGrid } from '../generators/grid.js';
import { generateParticleStream } from '../generators/particle-stream.js';
import { generateScatter } from '../generators/scatter.js';
import { generateWave } from '../generators/wave.js';
import type { LayerFrames } from '../ir.js';
import type {
  GridParams,
  LayerSpec,
  ParticleStreamParams,
  ScatterParams,
  SceneSpec,
  WaveParams,
} from '../schema/types.js';

/**
 * Expand all layers into per-frame instance arrays.
 * Returns one LayerFrames per layer (index matches sceneSpec.layers).
 */
export function expandLayers(sceneSpec: SceneSpec): LayerFrames[] {
  // Each layer gets its own RNG stream derived from seed + layer index.
  // This keeps layers independent: reordering layers doesn't change others.
  return sceneSpec.layers.map((layer, i) => expandLayer(
    layer,
    sceneSpec.frameCount,
    sceneSpec.canvas.width,
    sceneSpec.canvas.height,
    // Derive per-layer seed by mixing seed with layer index
    (sceneSpec.seed + i * 0x9e3779b9) >>> 0,
  ));
}

function expandLayer(
  layer: LayerSpec,
  frameCount: number,
  canvasWidth: number,
  canvasHeight: number,
  seed: number,
): LayerFrames {
  const rng = mulberry32(seed);

  switch (layer.generator) {
    case 'grid':
      return generateGrid(
        layer.params as GridParams,
        layer.shape,
        frameCount,
        rng,
      );
    case 'particle-stream':
      return generateParticleStream(
        layer.params as ParticleStreamParams,
        layer.shape,
        frameCount,
        rng,
        canvasWidth,
        canvasHeight,
      );
    case 'wave':
      return generateWave(
        layer.params as WaveParams,
        layer.shape,
        frameCount,
        rng,
      );
    case 'scatter':
      return generateScatter(
        layer.params as ScatterParams,
        layer.shape,
        frameCount,
        rng,
      );
    case 'track':
      // Added in task 3 of the scene-keyframes spec; compile() refuses track layers until then.
      throw new Error('the track generator is not implemented yet');
  }
}
