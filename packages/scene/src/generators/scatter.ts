import { applyAnimations } from '../animate.js';
import type { InstanceSpec, LayerFrames } from '../ir.js';
import type { ScatterParams, ShapeSpec } from '../schema/types.js';

export function generateScatter(
  params: ScatterParams,
  _shape: ShapeSpec,
  frameCount: number,
  rng: () => number,
): LayerFrames {
  // Positions are fixed — draw once with the seeded RNG
  const positions: Array<{ x: number; y: number }> = [];
  for (let i = 0; i < params.count; i++) {
    positions.push({
      x: params.minX + rng() * (params.maxX - params.minX),
      y: params.minY + rng() * (params.maxY - params.minY),
    });
  }

  const frames: LayerFrames = [];

  for (let f = 0; f < frameCount; f++) {
    const instances: InstanceSpec[] = [];
    for (let i = 0; i < params.count; i++) {
      const inst: InstanceSpec = {
        x: positions[i]!.x,
        y: positions[i]!.y,
        scaleX: 1,
        scaleY: 1,
        rotation: 0,
        alpha: 1,
      };
      applyAnimations(inst, params.animate, f, frameCount);
      instances.push(inst);
    }
    frames.push(instances);
  }

  return frames;
}
