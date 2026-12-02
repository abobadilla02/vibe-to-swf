import { colorKey, parseHexColor } from '../color.js';
import type { ShapeEntry, ShapeLibrary } from '../ir.js';
import { shapeColor, type LayerSpec, type ShapeSpec } from '../schema/types.js';

/** Canonical dedup key: identical geometry + identical color share a character. */
function geometryKey(shape: ShapeSpec): string {
  switch (shape.type) {
    case 'rect':
      return `rect:${shape.width}x${shape.height}`;
    case 'circle':
      return `circle:${shape.radius}`;
    case 'ring':
      return `ring:${shape.outerRadius}:${shape.innerRadius}:${shape.startAngle ?? 0}:${shape.sweep ?? 360}`;
    case 'line':
      return `line:${shape.x2}:${shape.y2}:${shape.width}`;
  }
}

function shapeKey(layer: LayerSpec): string {
  return `${geometryKey(layer.shape)}:${colorKey(parseHexColor(shapeColor(layer.shape)))}`;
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
        shape: layer.shape,
        fillRgba: parseHexColor(shapeColor(layer.shape)),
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
