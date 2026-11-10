import { BitReader, BitWriter } from '../bits.js';
import { encodeEnd, encodeRemoveObject2, encodeShowFrame, encodeLongTagHeader, patchTagLength, decodeTagHeader } from './control.js';
import { encodePlaceObject2, decodePlaceObject2 } from './place-object2.js';
import type {
  DefineSpriteTag,
  Diagnostic,
  EndTag,
  PlaceObject2Tag,
  RemoveObject2Tag,
  ShowFrameTag,
  SpriteControlTag,
} from '../types.js';

/** Tag types that are valid inside a DefineSprite inner tag stream. */
const VALID_SPRITE_TAG_TYPES = new Set([0, 1, 26, 28]);

/** Tag types that are definition tags (not allowed inside DefineSprite). */
function isDefinitionTag(tagType: number): boolean {
  return [2, 22, 32, 83, 39, 20, 37, 62, 69, 73, 77, 86, 87].includes(tagType);
}

/**
 * Encode a DefineSprite tag (tag type 39).
 * Uses long-form tag header with backpatching.
 */
export function encodeDefineSprite(
  tag: DefineSpriteTag,
  w: BitWriter,
  tagIndex = 0,
): Diagnostic[] {
  const diags: Diagnostic[] = [];

  const lengthOffset = encodeLongTagHeader(39, w);
  const payloadStart = w.currentOffset;

  w.writeUI16LE(tag.spriteId);
  w.writeUI16LE(tag.frameCount);

  for (let i = 0; i < tag.tags.length; i++) {
    const inner = tag.tags[i]!;

    if (isDefinitionTag(inner.tagType)) {
      diags.push({
        severity: 'error',
        code: 'DEFINITION_IN_SPRITE',
        message: `Definition tag (type ${inner.tagType}) is not allowed inside DefineSprite`,
        path: `/tags/${tagIndex}/tags/${i}`,
      });
      // Skip this tag — don't encode it
      continue;
    }

    switch (inner.tagType) {
      case 26:
        encodePlaceObject2(inner as PlaceObject2Tag, w);
        break;
      case 28:
        encodeRemoveObject2((inner as RemoveObject2Tag).depth, w);
        break;
      case 1:
        encodeShowFrame(w);
        break;
      case 0:
        encodeEnd(w);
        break;
      default:
        // Unknown tag type — skip
        diags.push({
          severity: 'warning',
          code: 'UNKNOWN_SPRITE_TAG',
          message: `Unknown sprite tag type ${(inner as { tagType: number }).tagType} — skipped`,
          path: `/tags/${tagIndex}/tags/${i}`,
        });
    }
  }

  // Always append End tag to inner stream
  encodeEnd(w);

  const payloadLength = w.currentOffset - payloadStart;
  patchTagLength(w, lengthOffset, payloadLength);

  return diags;
}

/**
 * Decode a DefineSprite tag payload.
 * r is positioned at the start of the payload (after the tag header).
 */
export function decodeDefineSprite(
  r: BitReader,
  _payloadLength: number,
): DefineSpriteTag {
  const spriteId = r.readUI16LE();
  const frameCount = r.readUI16LE();
  const tags: SpriteControlTag[] = [];

  for (;;) {
    const { tagType, payloadLength } = decodeTagHeader(r);
    const payloadStart = r.offset;

    if (tagType === 0) {
      // End tag — stop
      tags.push({ tagType: 0 } as EndTag);
      break;
    } else if (tagType === 1) {
      tags.push({ tagType: 1 } as ShowFrameTag);
    } else if (tagType === 26) {
      tags.push(decodePlaceObject2(r, payloadLength));
    } else if (tagType === 28) {
      const depth = r.readUI16LE();
      tags.push({ tagType: 28, depth } as RemoveObject2Tag);
    } else {
      // Skip unknown tags
      r.readBytes(payloadLength);
    }

    // Ensure we consumed exactly payloadLength bytes
    const consumed = r.offset - payloadStart;
    if (consumed < payloadLength) {
      r.readBytes(payloadLength - consumed);
    }
  }

  return { tagType: 39, spriteId, frameCount, tags };
}
