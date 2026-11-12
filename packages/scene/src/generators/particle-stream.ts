import type { InstanceSpec, LayerFrames } from '../ir.js';
import type { ParticleStreamParams, ShapeSpec } from '../schema/types.js';

export function generateParticleStream(
  params: ParticleStreamParams,
  _shape: ShapeSpec,
  frameCount: number,
  rng: () => number,
  canvasWidth: number,
  canvasHeight: number,
): LayerFrames {
  const speedX = params.speedX ?? 0;
  const stagger = params.stagger ?? 0;

  // Generate initial positions once using the seeded RNG
  // Without spreadY every particle starts on the same row and they all move in
  // lockstep: a single line sweeping down, not a stream. spreadY gives each
  // particle its own starting row. The extra random draw happens only when it is
  // used, so specs without it keep exactly the sequence they always had.
  const spreadY = params.spreadY ?? 0;
  const initX: number[] = [];
  const initY: number[] = [];
  for (let i = 0; i < params.count; i++) {
    initX.push(params.originX + (rng() * params.spread - params.spread / 2));
    initY.push(spreadY > 0 ? params.originY + rng() * spreadY : params.originY);
  }

  const frames: LayerFrames = [];

  for (let f = 0; f < frameCount; f++) {
    const instances: InstanceSpec[] = [];
    for (let i = 0; i < params.count; i++) {
      const effectiveFrame = Math.max(0, f - i * stagger);
      let x = initX[i]! + effectiveFrame * speedX;
      let y = initY[i]! + effectiveFrame * params.speedY;

      // Wrap on canvas exit
      if (canvasWidth > 0) x = ((x % canvasWidth) + canvasWidth) % canvasWidth;
      if (canvasHeight > 0) y = ((y % canvasHeight) + canvasHeight) % canvasHeight;

      instances.push({ x, y, scaleX: 1, scaleY: 1, rotation: 0, alpha: 1 });
    }
    frames.push(instances);
  }

  return frames;
}
