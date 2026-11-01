import { BitReader, BitWriter, minSignedBits } from '../bits.js';
import type { Rect } from '../types.js';

/**
 * Encode a SWF RECT record.
 *
 * Format: Nbits(5b unsigned) | Xmin(Nbits signed) | Xmax | Ymin | Ymax
 * Byte-aligned after writing.
 */
export function encodeRect(rect: Rect, w: BitWriter): void {
  const nbits = minSignedBits([rect.xMin, rect.xMax, rect.yMin, rect.yMax]);
  w.writeUB(nbits, 5);
  if (nbits > 0) {
    w.writeSB(rect.xMin, nbits);
    w.writeSB(rect.xMax, nbits);
    w.writeSB(rect.yMin, nbits);
    w.writeSB(rect.yMax, nbits);
  }
  w.alignByte();
}

/**
 * Decode a SWF RECT record.
 * Byte-aligns after reading.
 */
export function decodeRect(r: BitReader): Rect {
  const nbits = r.readUB(5);
  if (nbits === 0) {
    r.alignByte();
    return { xMin: 0, xMax: 0, yMin: 0, yMax: 0 };
  }
  const xMin = r.readSB(nbits);
  const xMax = r.readSB(nbits);
  const yMin = r.readSB(nbits);
  const yMax = r.readSB(nbits);
  r.alignByte();
  return { xMin, xMax, yMin, yMax };
}
