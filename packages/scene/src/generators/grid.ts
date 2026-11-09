import { applyEasing } from '../easing.js';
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
    const t = frameCount > 1 ? (f / (frameCount - 1)) : 0;
    const tCycled = params.animate?.cycle ? (f / frameCount) % 1 : t;

    for (let row = 0; row < params.rows; row++) {
      for (let col = 0; col < params.cols; col++) {
        let x = offsetX + col * params.spacingX;
        let y = offsetY + row * params.spacingY;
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
    }
    frames.push(instances);
  }

  return frames;
}
