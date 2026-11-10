import type { InstanceSpec, LayerFrames } from '../ir.js';
import type { ShapeSpec, WaveParams } from '../schema/types.js';

export function generateWave(
  params: WaveParams,
  _shape: ShapeSpec,
  frameCount: number,
  _rng: () => number,
): LayerFrames {
  const frames: LayerFrames = [];

  for (let f = 0; f < frameCount; f++) {
    const instances: InstanceSpec[] = [];
    for (let i = 0; i < params.count; i++) {
      const phase = (i * params.frequency) / params.count + f * params.speed;
      const offset = params.amplitude * Math.sin(2 * Math.PI * phase);

      const x = i * params.spacingX;
      const y = params.baseY + offset;

      instances.push({ x, y, scaleX: 1, scaleY: 1, rotation: 0, alpha: 1 });
    }
    frames.push(instances);
  }

  return frames;
}
