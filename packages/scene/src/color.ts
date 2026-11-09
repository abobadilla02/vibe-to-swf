import type { Rgba } from '@vts/swf-core';

/**
 * Parse a hex color string to Rgba.
 * Accepts "#RRGGBB" (alpha=255) or "#RRGGBBAA".
 */
export function parseHexColor(hex: string): Rgba {
  const clean = hex.startsWith('#') ? hex.slice(1) : hex;
  if (clean.length === 6) {
    return {
      r: parseInt(clean.slice(0, 2), 16),
      g: parseInt(clean.slice(2, 4), 16),
      b: parseInt(clean.slice(4, 6), 16),
      a: 255,
    };
  }
  if (clean.length === 8) {
    return {
      r: parseInt(clean.slice(0, 2), 16),
      g: parseInt(clean.slice(2, 4), 16),
      b: parseInt(clean.slice(4, 6), 16),
      a: parseInt(clean.slice(6, 8), 16),
    };
  }
  throw new Error(`Invalid hex color: "${hex}" — expected #RRGGBB or #RRGGBBAA`);
}

/** Produce a canonical color key string for deduplication. */
export function colorKey(c: Rgba): string {
  return `${c.r},${c.g},${c.b},${c.a}`;
}
