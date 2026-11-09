import { colorKey, parseHexColor } from '../color.js';
import type { ShapeEntry, ShapeLibrary } from '../ir.js';
import type { LayerSpec } from '../schema/types.js';

function shapeKey(layer: LayerSpec): string {
  const c = parseHexColor(layer.shape.fill);
  return `rect:${layer.shape.width}x${layer.shape.height}:${colorKey(c)}`;
}

/**
 * Build the shape library by deduplicating identical shapes across all layers.
 * Assigns character IDs starting from 1.
 */
export function buildShapeLibrary(layers: LayerSpec[]): ShapeLibrary {
  const lib: ShapeLibrary = { entries: new Map(), nextId: 1 };

  for (const layer of layers) {
    const key = shapeKey(layer);
    if (!lib.entries.has(key)) {
      const entry: ShapeEntry = {
        characterId: lib.nextId++,
        widthPt: layer.shape.width,
        heightPt: layer.shape.height,
        fillRgba: parseHexColor(layer.shape.fill),
      };
      lib.entries.set(key, entry);
    }
  }

  return lib;
}

/** Look up the ShapeEntry for a given layer (must exist). */
export function getShapeEntry(lib: ShapeLibrary, layer: LayerSpec): ShapeEntry {
  const key = shapeKey(layer);
  const entry = lib.entries.get(key);
  if (!entry) throw new Error(`No shape entry for key: ${key}`);
  return entry;
}
