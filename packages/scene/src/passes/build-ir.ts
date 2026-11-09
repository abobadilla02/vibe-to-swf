import { getShapeEntry } from './shape-library.js';
import type { LayerFrames, LayerIR, ShapeLibrary } from '../ir.js';
import type { LayerSpec } from '../schema/types.js';

/**
 * Build the LayerIR array from expanded layer frames and the shape library.
 *
 * Sprite IDs are assigned after all shape character IDs:
 *   shapes occupy IDs 1..shapeCount
 *   sprites occupy IDs (shapeCount+1)..(shapeCount+layerCount)
 */
export function buildIR(
  layers: LayerSpec[],
  layerFrames: LayerFrames[],
  shapeLib: ShapeLibrary,
): LayerIR[] {
  const shapeCount = shapeLib.entries.size;

  return layers.map((layer, i) => ({
    layerSpec: layer,
    shapeEntry: getShapeEntry(shapeLib, layer),
    spriteId: shapeCount + 1 + i,
    depthInMain: i + 1,
    frames: layerFrames[i]!,
  }));
}
