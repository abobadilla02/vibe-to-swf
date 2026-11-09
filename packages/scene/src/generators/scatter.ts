import { applyEasing } from '../easing.js';
import type { InstanceSpec, LayerFrames } from '../ir.js';
import type { ScatterParams, ShapeSpec } from '../schema/types.js';

export function generateScatter(
  params: ScatterParams,
  _shape: ShapeSpec,
  frameCount: number,
  rng: () => number,
): LayerFrames {
  // Positions are fixed — draw once with seeded RNG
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
    const t = frameCount > 1 ? (f / (frameCount - 1)) : 0;
    const tCycled = params.animate?.cycle ? (f / frameCount) % 1 : t;

    for (let i = 0; i < params.count; i++) {
      let x = positions[i]!.x;
      let y = positions[i]!.y;
      let scaleX = 1;
      let scaleY = 1;
      let alpha = 1;

      if (params.animate) {
        const v = applyEasing(
          params.animate.from,
          params.animate.to,
          tCycled,
          params.animate.easing,
        );
        switch (params.animate.property) {
          case 'translateX': x += v; break;
          case 'translateY': y += v; break;
          case 'scaleX':     scaleX = v; break;
          case 'scaleY':     scaleY = v; break;
          case 'opacity':    alpha = v; break;
        }
      }

      instances.push({ x, y, scaleX, scaleY, alpha });
    }
    frames.push(instances);
  }

  return frames;
}
