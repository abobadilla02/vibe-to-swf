import { BitReader, BitWriter, minSignedBits } from '../bits.js';
import type { Matrix } from '../types.js';

/**
 * A MATRIX stores each bit width in 5 bits, so a field holds at most 31 signed bits:
 * [-2^30, 2^30 - 1]. Anything wider used to be truncated silently into a different
 * transform; it is now refused, like an oversized edge delta.
 */
const MAX_MATRIX_BITS = 31;

function checkWidth(field: string, bits: number, values: number[]): void {
  if (bits > MAX_MATRIX_BITS) {
    throw new RangeError(`MATRIX ${field} ${values.join(', ')} needs ${bits} bits; the format allows ${MAX_MATRIX_BITS}`);
  }
}

/** Convert a float scale/rotate value to 16.16 fixed-point signed integer (no wrap-around). */
function toFixed16(v: number): number {
  return Math.round(v * 65536);
}

/** Convert a 16.16 fixed-point signed integer back to float. */
function fromFixed16(v: number): number {
  return v / 65536;
}

/**
 * Encode a SWF MATRIX record.
 *
 * HasScale(1b) [NScaleBits(5b) ScaleX ScaleY]
 * HasRotate(1b) [NRotateBits(5b) RotateSkew0 RotateSkew1]
 * NTranslateBits(5b) TranslateX TranslateY
 * Byte-aligned after writing.
 */
export function encodeMatrix(m: Matrix, w: BitWriter): void {
  const hasScaleField = m.scaleX !== undefined || m.scaleY !== undefined;
  const hasRotateField = m.rotateSkew0 !== undefined || m.rotateSkew1 !== undefined;

  // Scale
  if (hasScaleField) {
    const scaleXFP = toFixed16(m.scaleX ?? 1.0);
    const scaleYFP = toFixed16(m.scaleY ?? 1.0);
    const nScaleBits = minSignedBits([scaleXFP, scaleYFP]);
    checkWidth('scale', nScaleBits, [m.scaleX ?? 1, m.scaleY ?? 1]);
    w.writeUB(1, 1); // HasScale = 1
    w.writeUB(nScaleBits, 5);
    w.writeSB(scaleXFP, nScaleBits);
    w.writeSB(scaleYFP, nScaleBits);
  } else {
    w.writeUB(0, 1); // HasScale = 0
  }

  // Rotate
  if (hasRotateField) {
    const skew0FP = toFixed16(m.rotateSkew0 ?? 0.0);
    const skew1FP = toFixed16(m.rotateSkew1 ?? 0.0);
    const nRotateBits = minSignedBits([skew0FP, skew1FP]);
    checkWidth('rotate/skew', nRotateBits, [m.rotateSkew0 ?? 0, m.rotateSkew1 ?? 0]);
    w.writeUB(1, 1); // HasRotate = 1
    w.writeUB(nRotateBits, 5);
    w.writeSB(skew0FP, nRotateBits);
    w.writeSB(skew1FP, nRotateBits);
  } else {
    w.writeUB(0, 1); // HasRotate = 0
  }

  // Translate (always present)
  const nTranslateBits = minSignedBits([m.translateX, m.translateY]);
  checkWidth('translate', nTranslateBits, [m.translateX, m.translateY]);
  w.writeUB(nTranslateBits, 5);
  if (nTranslateBits > 0) {
    w.writeSB(m.translateX, nTranslateBits);
    w.writeSB(m.translateY, nTranslateBits);
  }

  w.alignByte();
}

/**
 * Decode a SWF MATRIX record.
 * Byte-aligns after reading.
 */
export function decodeMatrix(r: BitReader): Matrix {
  const hasScale = r.readUB(1) === 1;
  let scaleX: number | undefined;
  let scaleY: number | undefined;
  if (hasScale) {
    const nScaleBits = r.readUB(5);
    scaleX = fromFixed16(r.readSB(nScaleBits));
    scaleY = fromFixed16(r.readSB(nScaleBits));
  }

  const hasRotate = r.readUB(1) === 1;
  let rotateSkew0: number | undefined;
  let rotateSkew1: number | undefined;
  if (hasRotate) {
    const nRotateBits = r.readUB(5);
    rotateSkew0 = fromFixed16(r.readSB(nRotateBits));
    rotateSkew1 = fromFixed16(r.readSB(nRotateBits));
  }

  const nTranslateBits = r.readUB(5);
  const translateX = nTranslateBits > 0 ? r.readSB(nTranslateBits) : 0;
  const translateY = nTranslateBits > 0 ? r.readSB(nTranslateBits) : 0;

  r.alignByte();

  const result: Matrix = { translateX, translateY };
  if (scaleX !== undefined) result.scaleX = scaleX;
  if (scaleY !== undefined) result.scaleY = scaleY;
  if (rotateSkew0 !== undefined) result.rotateSkew0 = rotateSkew0;
  if (rotateSkew1 !== undefined) result.rotateSkew1 = rotateSkew1;

  return result;
}
