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
        inst.x = Math.round(inst.x * PTS_TO_TWIPS);
        inst.y = Math.round(inst.y * PTS_TO_TWIPS);
        // scaleX/scaleY remain as floats (used in MATRIX)
        // alpha remains as float [0,1] (used in CXFORM)
      }
    }
  }
}

/** Convert a point measurement to twips (non-mutating). */
export function ptToTwips(pts: number): number {
  return Math.round(pts * PTS_TO_TWIPS);
}
