import { applyAnimations } from '../animate.js';
import type { InstanceSpec, LayerFrames } from '../ir.js';
import type { GridParams, ShapeSpec } from '../schema/types.js';

export function generateGrid(
  params: GridParams,
  _shape: ShapeSpec,
  frameCount: number,
  _rng: () => number,
): LayerFrames {
  const offsetX = params.offsetX ?? 0;
  const offsetY = params.offsetY ?? 0;
  const frames: LayerFrames = [];

  for (let f = 0; f < frameCount; f++) {
    const instances: InstanceSpec[] = [];

    for (let row = 0; row < params.rows; row++) {
      for (let col = 0; col < params.cols; col++) {
        const inst: InstanceSpec = {
          x: offsetX + col * params.spacingX,
          y: offsetY + row * params.spacingY,
          scaleX: 1,
          scaleY: 1,
          rotation: 0,
          alpha: 1,
        };
        applyAnimations(inst, params.animate, f, frameCount);
        instances.push(inst);
      }
    }
    frames.push(instances);
  }

  return frames;
}
