import { BitReader, BitWriter, minSignedBits } from '../bits.js';
import type { ColorTransform } from '../types.js';

/**
 * Encode a CXFORMWITHALPHA record.
 *
 * HasAddTerms(1b) HasMultTerms(1b) Nbits(4b)
 * [MultR MultG MultB MultA] (if HasMultTerms)
 * [AddR AddG AddB AddA]   (if HasAddTerms)
 * Bit-packed, no byte-alignment (caller must align after use in context).
 */
export function encodeCxFormWithAlpha(cx: ColorTransform, w: BitWriter): void {
  const hasAdd =
    cx.addR !== undefined ||
    cx.addG !== undefined ||
    cx.addB !== undefined ||
    cx.addA !== undefined;
  const hasMult =
    cx.multR !== undefined ||
    cx.multG !== undefined ||
    cx.multB !== undefined ||
    cx.multA !== undefined;

  const multR = cx.multR ?? 256;
  const multG = cx.multG ?? 256;
  const multB = cx.multB ?? 256;
  const multA = cx.multA ?? 256;
  const addR = cx.addR ?? 0;
  const addG = cx.addG ?? 0;
  const addB = cx.addB ?? 0;
  const addA = cx.addA ?? 0;

  const terms: number[] = [];
  if (hasMult) terms.push(multR, multG, multB, multA);
  if (hasAdd) terms.push(addR, addG, addB, addA);

  const nbits = terms.length > 0 ? minSignedBits(terms) : 1;
  // The width is stored in 4 bits, so terms are limited to 15 signed bits [-16384, 16383].
  // A wider value used to be written as width 0, which reads back as a multiplier of 0
  // (fully transparent). Refuse it instead.
  if (nbits > 15) {
    throw new RangeError(`CXFORM term ${Math.max(...terms.map(Math.abs))} needs ${nbits} bits; the format allows 15`);
  }

  w.writeUB(hasAdd ? 1 : 0, 1);
  w.writeUB(hasMult ? 1 : 0, 1);
  w.writeUB(nbits, 4);

  if (hasMult) {
    w.writeSB(multR, nbits);
    w.writeSB(multG, nbits);
    w.writeSB(multB, nbits);
    w.writeSB(multA, nbits);
  }
  if (hasAdd) {
    w.writeSB(addR, nbits);
    w.writeSB(addG, nbits);
    w.writeSB(addB, nbits);
    w.writeSB(addA, nbits);
  }

  w.alignByte();
}

/**
 * Decode a CXFORMWITHALPHA record.
 */
export function decodeCxFormWithAlpha(r: BitReader): ColorTransform {
  const hasAdd = r.readUB(1) === 1;
  const hasMult = r.readUB(1) === 1;
  const nbits = r.readUB(4);

  const cx: ColorTransform = {};

  if (hasMult) {
    cx.multR = r.readSB(nbits);
    cx.multG = r.readSB(nbits);
    cx.multB = r.readSB(nbits);
    cx.multA = r.readSB(nbits);
  }
  if (hasAdd) {
    cx.addR = r.readSB(nbits);
    cx.addG = r.readSB(nbits);
    cx.addB = r.readSB(nbits);
    cx.addA = r.readSB(nbits);
  }

  r.alignByte();
  return cx;
}
