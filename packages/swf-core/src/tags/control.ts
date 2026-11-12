import { BitReader, BitWriter } from '../bits.js';
import type { Rgb } from '../types.js';

/** Tag types that always use the long-form header regardless of payload size. */
const ALWAYS_LONG_FORM = new Set([2, 22, 32, 83, 39]);

/**
 * Encode a tag header (short or long form).
 *
 * Short form: (type << 6) | length as LE UI16 — for payloads 0–62 bytes.
 * Long form:  (type << 6) | 0x3F as LE UI16, then SI32 length.
 */
export function encodeTagHeader(
  tagType: number,
  payloadLength: number,
  w: BitWriter,
): void {
  if (!ALWAYS_LONG_FORM.has(tagType) && payloadLength <= 62) {
    w.writeUI16LE((tagType << 6) | payloadLength);
  } else {
    w.writeUI16LE((tagType << 6) | 0x3f);
    w.writeSI32LE(payloadLength);
  }
}

/**
 * Write a long-form tag header placeholder (length = 0).
 * Returns the byte offset of the SI32 length field for later backpatching.
 */
export function encodeLongTagHeader(tagType: number, w: BitWriter): number {
  w.writeUI16LE((tagType << 6) | 0x3f);
  const lengthOffset = w.currentOffset;
  w.writeSI32LE(0); // placeholder
  return lengthOffset;
}

/**
 * Patch a previously written long-form tag length.
 */
export function patchTagLength(
  w: BitWriter,
  lengthOffset: number,
  length: number,
): void {
  w.patchUI32LE(lengthOffset, length);
}

/**
 * Encode a ShowFrame tag (tag type 1, zero payload).
 * Produces exactly [0x40, 0x00].
 */
export function encodeShowFrame(w: BitWriter): void {
  w.writeUI16LE(0x0040); // (1 << 6) | 0 = 0x40
}

/**
 * Encode an End tag (tag type 0, zero payload).
 * Produces exactly [0x00, 0x00].
 */
export function encodeEnd(w: BitWriter): void {
  w.writeUI16LE(0x0000);
}

/**
 * Encode a RemoveObject2 tag (tag type 28, payload = Depth UI16).
 */
export function encodeRemoveObject2(depth: number, w: BitWriter): void {
  encodeTagHeader(28, 2, w);
  w.writeUI16LE(depth);
}

/**
 * Encode SetBackgroundColor (tag type 9): a short header with length 3, then R, G, B.
 * Produces exactly [0x43, 0x02, R, G, B]. Callers validate the components.
 */
export function encodeSetBackgroundColor(color: Rgb, w: BitWriter): void {
  encodeTagHeader(9, 3, w);
  w.writeUI8(color.r);
  w.writeUI8(color.g);
  w.writeUI8(color.b);
}

/** Decode a SetBackgroundColor payload (the header has already been read). */
export function decodeSetBackgroundColor(r: BitReader): Rgb {
  return { r: r.readUI8(), g: r.readUI8(), b: r.readUI8() };
}

/**
 * Decode a tag header from the reader.
 * Returns { tagType, payloadLength } and advances r past the header.
 */
export function decodeTagHeader(
  r: BitReader,
): { tagType: number; payloadLength: number } {
  const word = r.readUI16LE();
  const tagType = word >>> 6;
  const shortLen = word & 0x3f;
  const payloadLength = shortLen === 0x3f ? r.readSI32LE() : shortLen;
  return { tagType, payloadLength };
}
