import type { LayerIR } from '../ir.js';

const PTS_TO_TWIPS = 20;

/**
 * Quantize all point-space coordinates to twips (integer).
 * This pass runs ONCE, after all float-space geometry is finalized.
 * Mutates the LayerIR frames in-place (frames are internal to the pipeline).
 */
export function quantize(layers: LayerIR[]): void {
  for (const layer of layers) {
    for (const frame of layer.frames) {
      for (const inst of frame) {
        inst.x = ptToTwips(inst.x);
        inst.y = ptToTwips(inst.y);
        // scale, rotation (degrees) and alpha stay floats: they feed the
        // MATRIX / CXFORM fixed-point encoders directly.
      }
    }
  }
}

/** Convert points to integer twips. Never returns -0. */
export function ptToTwips(pts: number): number {
  return Math.round(pts * PTS_TO_TWIPS) + 0;
}
