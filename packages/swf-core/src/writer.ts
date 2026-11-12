/**
 * writeSWF — assembles a complete SWF binary from a SwfMovie description.
 *
 * Assembly sequence (from design.md):
 * 1–4.  Write magic + version.
 * 5.    FileLength placeholder at offset 4.
 * 6.    frameSize RECT + alignByte.
 * 7.    frameRate as UI16LE (8.8 fixed-point).
 * 8.    frameCount as UI16LE.
 * 9.    All tags.
 * 10.   Append End if not already present.
 * 11.   alignByte.
 * 12.   Snapshot uncompressed bytes.
 * 13.   Patch FileLength at offset 4 with total uncompressed length.
 * 14/15. Return FWS directly or CWS (compress bytes 8+ with pako.deflate level 9).
 */

import { deflate } from 'pako';
import { BitWriter } from './bits.js';
import { encodeRect } from './records/rect.js';
import { encodeDefineShape } from './tags/define-shape.js';
import { encodeDefineSprite } from './tags/define-sprite.js';
import {
  encodeEnd,
  encodeRemoveObject2,
  encodeSetBackgroundColor,
  encodeShowFrame,
} from './tags/control.js';
import { encodePlaceObject2 } from './tags/place-object2.js';
import type {
  Diagnostic,
  SwfMovie,
  SwfTag,
  WriteOptions,
  WriteResult,
} from './types.js';

const FWS_MAGIC = [0x46, 0x57, 0x53] as const;
const CWS_MAGIC = [0x43, 0x57, 0x53] as const;

function encodeTag(
  tag: SwfTag,
  w: BitWriter,
  tagIndex: number,
  diags: Diagnostic[],
): void {
  switch (tag.tagType) {
    case 32:
      diags.push(...encodeDefineShape(tag, w, tagIndex));
      break;
    case 39:
      diags.push(...encodeDefineSprite(tag, w, tagIndex));
      break;
    case 26:
      encodePlaceObject2(tag, w);
      break;
    case 28:
      encodeRemoveObject2(tag.depth, w);
      break;
    case 9:
      encodeSetBackgroundColor(tag.color, w);
      break;
    case 1:
      encodeShowFrame(w);
      break;
    case 0:
      encodeEnd(w);
      break;
    default:
      diags.push({
        severity: 'warning',
        code: 'UNKNOWN_TAG',
        message: `Unknown tag type ${(tag as SwfTag).tagType} — skipped`,
        path: `/tags/${tagIndex}`,
      });
  }
}

/**
 * SetBackgroundColor rules (REQ-BGC-003): once, before the first ShowFrame, with a real
 * 8-bit colour. Players ignore a late tag, so a late tag would silently lose the colour;
 * out-of-range components would wrap when masked to a byte.
 */
function validateBackground(tags: readonly SwfTag[]): Diagnostic[] {
  const diags: Diagnostic[] = [];
  let seen = false;
  let showFrameSeen = false;

  tags.forEach((tag, i) => {
    if (tag.tagType === 1) showFrameSeen = true;
    if (tag.tagType !== 9) return;

    const path = `/tags/${i}`;
    if (seen) {
      diags.push({
        severity: 'error',
        code: 'DUPLICATE_BACKGROUND',
        message: 'A SWF may have only one SetBackgroundColor tag.',
        path,
      });
    }
    if (showFrameSeen) {
      diags.push({
        severity: 'error',
        code: 'BACKGROUND_AFTER_SHOWFRAME',
        message: 'SetBackgroundColor must come before the first ShowFrame; players ignore it afterwards.',
        path,
      });
    }
    for (const channel of ['r', 'g', 'b'] as const) {
      const v = tag.color[channel];
      if (!Number.isInteger(v) || v < 0 || v > 255) {
        diags.push({
          severity: 'error',
          code: 'INVALID_COLOR',
          message: `Background ${channel} must be an integer from 0 to 255, got ${v}.`,
          path: `${path}/color/${channel}`,
        });
      }
    }
    seen = true;
  });

  return diags;
}

export function writeSWF(movie: SwfMovie, options: WriteOptions): WriteResult {
  const diags: Diagnostic[] = [];

  // 1. Basic validation
  if (movie.frameCount < 0 || movie.frameCount > 65535) {
    diags.push({
      severity: 'error',
      code: 'INVALID_FRAME_COUNT',
      message: `frameCount ${movie.frameCount} out of range [0, 65535]`,
      path: '/frameCount',
    });
  }
  if (movie.version < 1 || movie.version > 255) {
    diags.push({
      severity: 'error',
      code: 'INVALID_VERSION',
      message: `version ${movie.version} out of range [1, 255]`,
      path: '/version',
    });
  }
  diags.push(...validateBackground(movie.tags));
  if (diags.some((d) => d.severity === 'error')) {
    return { bytes: null, diagnostics: diags };
  }

  const w = new BitWriter();

  // 2–4. Write magic + version
  const magic = options.format === 'cws' ? CWS_MAGIC : FWS_MAGIC;
  w.writeBytes(magic);
  w.writeUI8(movie.version);

  // 5. FileLength placeholder at offset 4 (will be patched later)
  w.writeUI32LE(0);

  // 6. frameSize RECT
  encodeRect(movie.frameSize, w);
  // encodeRect already calls alignByte()

  // 7. frameRate as 8.8 fixed-point UI16LE
  w.writeUI16LE(Math.round(movie.frameRate * 256));

  // 8. frameCount
  w.writeUI16LE(movie.frameCount);

  // 9. Encode all tags
  for (let i = 0; i < movie.tags.length; i++) {
    encodeTag(movie.tags[i]!, w, i, diags);
  }

  // The header FrameCount must equal the number of main-timeline ShowFrames.
  const showFrames = movie.tags.filter((t) => t.tagType === 1).length;
  if (showFrames !== movie.frameCount) {
    diags.push({
      severity: 'warning',
      code: 'FRAME_COUNT_MISMATCH',
      message: `frameCount is ${movie.frameCount} but the main timeline has ${showFrames} ShowFrame tag(s)`,
      path: '/frameCount',
    });
  }

  // Stop if any error was encountered during tag encoding
  if (diags.some((d) => d.severity === 'error')) {
    return { bytes: null, diagnostics: diags };
  }

  // 10. Append End tag if not already present
  const lastTag = movie.tags[movie.tags.length - 1];
  if (lastTag === undefined || lastTag.tagType !== 0) {
    encodeEnd(w);
  }

  // 11. Ensure byte alignment
  w.alignByte();

  // 12. Snapshot uncompressed bytes
  const uncompressed = w.getBytes();

  // 13. Patch FileLength at offset 4 with total uncompressed length
  w.patchUI32LE(4, uncompressed.byteLength);
  // Re-snapshot after patch
  const finalUncompressed = w.getBytes();

  // 14. FWS — return uncompressed bytes directly
  if (options.format === 'fws') {
    return { bytes: finalUncompressed, diagnostics: diags };
  }

  // 15. CWS — compress bytes 8+ with pako.deflate (RFC 1950, level 9)
  const header = finalUncompressed.slice(0, 8);
  const body = finalUncompressed.slice(8);
  const compressed = deflate(body, { level: 9 });
  const out = new Uint8Array(8 + compressed.byteLength);
  out.set(header, 0);
  out.set(compressed, 8);
  // FileLength in `out` (at offset 4) already encodes the UNCOMPRESSED length — correct.

  return { bytes: out, diagnostics: diags };
}
