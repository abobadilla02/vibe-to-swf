import { BitReader, BitWriter } from '../bits.js';
import { encodeCxFormWithAlpha, decodeCxFormWithAlpha } from '../records/cxform.js';
import { encodeMatrix, decodeMatrix } from '../records/matrix.js';
import { decodeTagHeader, encodeTagHeader } from './control.js';
import type { PlaceObject2Tag } from '../types.js';

/**
 * Encode a PlaceObject2 tag (tag type 26).
 *
 * Flag byte layout (bit 7 = MSB):
 *   7: HasClipActions  6: HasClipDepth  5: HasName  4: HasRatio
 *   3: HasColorTransform  2: HasMatrix  1: HasCharacter  0: IsMove
 */
export function encodePlaceObject2(tag: PlaceObject2Tag, w: BitWriter): void {
  // Compute payload into a scratch writer first so we know the length.
  const scratch = new BitWriter();

  const hasClipActions = 0; // not in v1
  const hasClipDepth = tag.clipDepth !== undefined ? 1 : 0;
  const hasName = tag.name !== undefined ? 1 : 0;
  const hasRatio = tag.ratio !== undefined ? 1 : 0;
  const hasColorTransform = tag.colorTransform !== undefined ? 1 : 0;
  const hasMatrix = tag.matrix !== undefined ? 1 : 0;
  const hasCharacter = tag.characterId !== undefined ? 1 : 0;
  const isMove = tag.isMove ? 1 : 0;

  const flagByte =
    (hasClipActions << 7) |
    (hasClipDepth << 6) |
    (hasName << 5) |
    (hasRatio << 4) |
    (hasColorTransform << 3) |
    (hasMatrix << 2) |
    (hasCharacter << 1) |
    isMove;

  scratch.writeUI8(flagByte);
  scratch.writeUI16LE(tag.depth);

  if (hasCharacter) scratch.writeUI16LE(tag.characterId!);
  if (hasMatrix) encodeMatrix(tag.matrix!, scratch);
  if (hasColorTransform) encodeCxFormWithAlpha(tag.colorTransform!, scratch);
  if (hasRatio) scratch.writeUI16LE(tag.ratio!);
  if (hasName) {
    const encoded = new TextEncoder().encode(tag.name!);
    scratch.writeBytes(encoded);
    scratch.writeUI8(0); // null terminator
  }
  if (hasClipDepth) scratch.writeUI16LE(tag.clipDepth!);

  const payload = scratch.getBytes();
  encodeTagHeader(26, payload.length, w);
  w.writeBytes(payload);
}

/**
 * Decode a PlaceObject2 tag payload.
 * The caller has already read the tag header and positioned r at the payload start.
 */
export function decodePlaceObject2(
  r: BitReader,
  _payloadLength: number,
): PlaceObject2Tag {
  const flagByte = r.readUI8();
  const hasClipActions = (flagByte >> 7) & 1;
  const hasClipDepth = (flagByte >> 6) & 1;
  const hasName = (flagByte >> 5) & 1;
  const hasRatio = (flagByte >> 4) & 1;
  const hasColorTransform = (flagByte >> 3) & 1;
  const hasMatrix = (flagByte >> 2) & 1;
  const hasCharacter = (flagByte >> 1) & 1;
  const isMove = flagByte & 1;

  const depth = r.readUI16LE();
  const tag: PlaceObject2Tag = { tagType: 26, isMove: isMove === 1, depth };

  if (hasCharacter) tag.characterId = r.readUI16LE();
  if (hasMatrix) tag.matrix = decodeMatrix(r);
  if (hasColorTransform) tag.colorTransform = decodeCxFormWithAlpha(r);
  if (hasRatio) tag.ratio = r.readUI16LE();
  if (hasName) tag.name = r.readStringZ();
  if (hasClipDepth) tag.clipDepth = r.readUI16LE();
  if (hasClipActions) {
    // Skip clip actions (not supported in v1) — consume the rest of payload
    // This is a no-op for v1 files since we never write clip actions
  }

  return tag;
}

/**
 * Decode a PlaceObject2 tag from a full tag stream.
 * Reads the header then the payload.
 */
export function readPlaceObject2Tag(r: BitReader): PlaceObject2Tag {
  const { tagType, payloadLength } = decodeTagHeader(r);
  if (tagType !== 26) {
    throw new Error(`Expected PlaceObject2 (26), got tag type ${tagType}`);
  }
  return decodePlaceObject2(r, payloadLength);
}
