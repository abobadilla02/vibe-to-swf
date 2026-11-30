/**
 * swf-oracle — minimal independent SWF structural validator.
 *
 * This is a dev/test-only tool. It does NOT use any code from @vts/swf-core.
 * It provides an independent implementation to give meaningful differential
 * coverage.
 *
 * Supports FWS (uncompressed) and CWS (zlib-compressed) SWF files.
 */

import { inflateSync } from 'node:zlib';

export interface SwfTagSummary {
  tagType: number;
  payloadLength: number;
  /** Byte offset of the tag header start in the uncompressed stream. */
  offset: number;
}

export interface SwfStructure {
  signature: 'FWS' | 'CWS';
  version: number;
  /** Value stored in the FileLength header field (always uncompressed). */
  fileLengthField: number;
  /** Actual byte length of the uncompressed SWF. */
  actualUncompressedLength: number;
  /** Raw UI16 frame rate value (e.g. 0x1800 = 24 fps in 8.8 fixed-point). */
  frameRateFixed: number;
  frameCount: number;
  /** The stage colour from SetBackgroundColor, absent when the file has none (white stage). */
  backgroundColor?: { r: number; g: number; b: number };
  tags: SwfTagSummary[];
}

export interface OracleResult {
  ok: boolean;
  structure?: SwfStructure;
  errors: string[];
}

// ─── Helpers ────────────────────────────────────────────────────────────────

function readUI32LE(buf: Uint8Array, offset: number): number {
  return (
    ((buf[offset]! |
      (buf[offset + 1]! << 8) |
      (buf[offset + 2]! << 16) |
      (buf[offset + 3]! << 24)) >>>
      0)
  );
}

function readUI16LE(buf: Uint8Array, offset: number): number {
  return (buf[offset]! | (buf[offset + 1]! << 8)) >>> 0;
}

function readSI32LE(buf: Uint8Array, offset: number): number {
  return readUI32LE(buf, offset) | 0;
}

/**
 * Skip a RECT record (bit-packed) and return the byte offset after it.
 * RECT = 5-bit Nbits, then 4 × Nbits signed fields, then byte-aligned.
 */
function skipRect(buf: Uint8Array, byteOffset: number): number {
  const firstByte = buf[byteOffset]!;
  const nbits = (firstByte >>> 3) & 0x1f; // top 5 bits of the byte
  if (nbits === 0) return byteOffset + 1;

  // Total bits: 5 (Nbits field) + 4 * nbits (coordinates)
  const totalBits = 5 + 4 * nbits;
  const totalBytes = Math.ceil(totalBits / 8);
  return byteOffset + totalBytes;
}

/** Read a RECT (bit-packed, signed fields) at `byteOffset`: its four edges in twips. */
function readRect(buf: Uint8Array, byteOffset: number): { xMin: number; xMax: number; yMin: number; yMax: number } {
  let bit = byteOffset * 8;
  const take = (n: number): number => {
    let v = 0;
    for (let i = 0; i < n; i++) {
      v = v * 2 + ((buf[bit >>> 3]! >>> (7 - (bit & 7))) & 1);
      bit++;
    }
    return v;
  };
  const signed = (n: number): number => {
    const v = take(n);
    return n > 0 && v >= 2 ** (n - 1) ? v - 2 ** n : v;
  };
  const nbits = take(5);
  const xMin = signed(nbits);
  const xMax = signed(nbits);
  const yMin = signed(nbits);
  const yMax = signed(nbits);
  return { xMin, xMax, yMin, yMax };
}

/**
 * Independently walk a DefineShape3 (tag 32) payload and verify that the
 * style arrays and SHAPERECORD stream consume exactly the payload length.
 * Returns an error string, or null if the shape is well-formed.
 *
 * Supports only what swf-core emits: solid RGBA fills, RGBA line styles, and
 * StyleChange/StraightEdge/CurvedEdge/End records (no new-styles records).
 */
function checkDefineShape3(buf: Uint8Array, start: number, end: number): string | null {
  let pos = start + 2; // ShapeId
  const bounds = readRect(buf, pos);
  pos = skipRect(buf, pos);
  let fillCount = buf[pos++]!;
  if (fillCount === 0xff) {
    fillCount = readUI16LE(buf, pos);
    pos += 2;
  }
  for (let i = 0; i < fillCount; i++) {
    const type = buf[pos++]!;
    if (type !== 0x00) return `unsupported fill style type 0x${type.toString(16)}`;
    pos += 4; // RGBA
  }
  let lineCount = buf[pos++]!;
  if (lineCount === 0xff) {
    lineCount = readUI16LE(buf, pos);
    pos += 2;
  }
  // Each DefineShape3 line style is a UI16 width and an RGBA colour: 6 bytes.
  let maxLineWidth = 0;
  for (let i = 0; i < lineCount; i++) {
    if (pos + 6 > end) return `line style ${i + 1} runs past the end of the shape`;
    maxLineWidth = Math.max(maxLineWidth, readUI16LE(buf, pos));
    pos += 6;
  }
  const bitsByte = buf[pos++]!;
  const numFillBits = bitsByte >>> 4;
  const numLineBits = bitsByte & 0x0f;
  let bit = pos * 8;
  const limit = end * 8;
  const read = (n: number): number => {
    let v = 0;
    for (let i = 0; i < n; i++) {
      if (bit >= limit) throw new RangeError('shape records overrun payload');
      v = v * 2 + ((buf[bit >>> 3]! >>> (7 - (bit & 7))) & 1);
      bit++;
    }
    return v;
  };
  const readSigned = (n: number): number => {
    const v = read(n);
    return n > 0 && v >= 2 ** (n - 1) ? v - 2 ** n : v;
  };

  // Every on-curve point the records visit, to check against the declared bounds. Control
  // points of a curve may lie outside the bounds (the curve itself does not), so they are skipped.
  let x = 0;
  let y = 0;
  const points: Array<[number, number]> = [];
  try {
    for (;;) {
      if (read(1) === 0) {
        const newStyles = read(1);
        const lineStyle = read(1);
        const fill1 = read(1);
        const fill0 = read(1);
        const moveTo = read(1);
        if (!(newStyles | lineStyle | fill1 | fill0 | moveTo)) break; // EndShapeRecord
        if (newStyles) return 'StateNewStyles is not supported by the oracle';
        if (moveTo) {
          const nb = read(5);
          x = readSigned(nb);
          y = readSigned(nb);
          points.push([x, y]);
        }
        if (fill0) {
          const i = read(numFillBits);
          if (i > fillCount) return `FillStyle0 index ${i} but the shape has ${fillCount} fill style(s)`;
        }
        if (fill1) {
          const i = read(numFillBits);
          if (i > fillCount) return `FillStyle1 index ${i} but the shape has ${fillCount} fill style(s)`;
        }
        if (lineStyle) {
          const i = read(numLineBits);
          if (i > lineCount) return `LineStyle index ${i} but the shape has ${lineCount} line style(s)`;
        }
      } else {
        const straight = read(1);
        const nb = read(4) + 2;
        if (straight) {
          if (read(1)) {
            x += readSigned(nb);
            y += readSigned(nb);
          } else if (read(1)) {
            y += readSigned(nb);
          } else {
            x += readSigned(nb);
          }
          points.push([x, y]);
        } else {
          // The anchor delta is measured from the CONTROL point, not from the current point.
          const controlDx = readSigned(nb);
          const controlDy = readSigned(nb);
          const anchorDx = readSigned(nb);
          const anchorDy = readSigned(nb);
          x += controlDx + anchorDx;
          y += controlDy + anchorDy;
          points.push([x, y]);
        }
      }
    }
  } catch (e) {
    return e instanceof Error ? e.message : String(e);
  }
  const consumed = Math.ceil(bit / 8);
  if (consumed !== end) {
    return `shape records end at byte ${consumed} but payload ends at byte ${end}`;
  }

  // The declared bounds must contain every point the shape visits. A stroke extends half its
  // width past the centre line, so points are expanded by half the widest line style. One twip
  // of slack covers rounding of the bounds themselves.
  const half = lineCount > 0 ? Math.ceil(maxLineWidth / 2) : 0;
  for (const [px, py] of points) {
    if (px - half < bounds.xMin - 1 || px + half > bounds.xMax + 1 || py - half < bounds.yMin - 1 || py + half > bounds.yMax + 1) {
      return `shape bounds (${bounds.xMin},${bounds.yMin})-(${bounds.xMax},${bounds.yMax}) do not contain point (${px},${py}) expanded by ${half}`;
    }
  }
  return null;
}

// ─── Main validator ─────────────────────────────────────────────────────────

/**
 * Parse and structurally validate a SWF byte buffer.
 *
 * Does NOT fully decode tag payloads — only verifies structural integrity:
 * magic, version, FileLength, tag headers, buffer bounds.
 */
export function parseSwfStructure(bytes: Uint8Array): OracleResult {
  const errors: string[] = [];

  // ── 1. Check minimum length ──────────────────────────────────────────────
  if (bytes.length < 8) {
    return {
      ok: false,
      errors: [`Buffer too short: ${bytes.length} bytes (minimum 8)`],
    };
  }

  // ── 2. Check magic bytes ─────────────────────────────────────────────────
  const sig0 = bytes[0]!;
  const sig1 = bytes[1]!;
  const sig2 = bytes[2]!;

  let signature: 'FWS' | 'CWS';

  if (sig0 === 0x46 && sig1 === 0x57 && sig2 === 0x53) {
    signature = 'FWS';
  } else if (sig0 === 0x43 && sig1 === 0x57 && sig2 === 0x53) {
    signature = 'CWS';
  } else {
    return {
      ok: false,
      errors: [
        `Invalid magic bytes: [0x${sig0.toString(16).padStart(2, '0')}, ` +
          `0x${sig1.toString(16).padStart(2, '0')}, ` +
          `0x${sig2.toString(16).padStart(2, '0')}] — expected FWS or CWS`,
      ],
    };
  }

  const version = bytes[3]!;
  const fileLengthField = readUI32LE(bytes, 4);

  // ── 3. Decompress CWS or use FWS directly ────────────────────────────────
  let working: Uint8Array;

  if (signature === 'CWS') {
    try {
      const header = bytes.slice(0, 8);
      const compressedBody = bytes.slice(8);
      const decompressed = inflateSync(compressedBody);
      working = new Uint8Array(8 + decompressed.byteLength);
      working.set(header, 0);
      working.set(decompressed, 8);
    } catch (e) {
      return {
        ok: false,
        errors: [
          `CWS decompression failed: ${e instanceof Error ? e.message : String(e)}`,
        ],
      };
    }
  } else {
    working = bytes;
  }

  const actualUncompressedLength = working.byteLength;

  // ── 4. Verify FileLength ─────────────────────────────────────────────────
  if (fileLengthField !== actualUncompressedLength) {
    errors.push(
      `FileLength mismatch: header says ${fileLengthField} but actual uncompressed length is ${actualUncompressedLength}`,
    );
  }

  // ── 5. Read FrameSize RECT, frameRate, frameCount ─────────────────────────
  let cursor = 8;
  cursor = skipRect(working, cursor);

  if (cursor + 4 > working.byteLength) {
    return {
      ok: false,
      errors: [...errors, 'Buffer too short to read frameRate and frameCount'],
    };
  }

  const frameRateFixed = readUI16LE(working, cursor);
  cursor += 2;
  const frameCount = readUI16LE(working, cursor);
  cursor += 2;

  // ── 6. Iterate tag stream ─────────────────────────────────────────────────
  const tags: SwfTagSummary[] = [];
  let showFrameSeen = false;
  let backgroundCount = 0;
  let backgroundColor: { r: number; g: number; b: number } | undefined;

  while (cursor < working.byteLength) {
    if (cursor + 2 > working.byteLength) {
      errors.push(`Truncated tag header at offset ${cursor}`);
      break;
    }

    const tagOffset = cursor;
    const word = readUI16LE(working, cursor);
    cursor += 2;

    const tagType = word >>> 6;
    const shortLen = word & 0x3f;

    let payloadLength: number;

    if (shortLen === 0x3f) {
      // Long form
      if (cursor + 4 > working.byteLength) {
        errors.push(
          `Truncated long-form tag length at offset ${cursor}`,
        );
        break;
      }
      payloadLength = readSI32LE(working, cursor);
      cursor += 4;
    } else {
      payloadLength = shortLen;
    }

    // Verify payload doesn't overrun buffer
    if (cursor + payloadLength > working.byteLength) {
      errors.push(
        `Tag type ${tagType} at offset ${tagOffset} claims payload length ${payloadLength} ` +
          `but only ${working.byteLength - cursor} bytes remain`,
      );
      break;
    }

    tags.push({ tagType, payloadLength, offset: tagOffset });

    if (tagType === 1) showFrameSeen = true;

    if (tagType === 9) {
      // SetBackgroundColor: exactly one RGB triple, once, before the first ShowFrame.
      if (payloadLength !== 3) {
        errors.push(`SetBackgroundColor at offset ${tagOffset} has payload length ${payloadLength}, expected 3`);
      } else {
        backgroundCount++;
        backgroundColor = {
          r: working[cursor]!,
          g: working[cursor + 1]!,
          b: working[cursor + 2]!,
        };
      }
      if (backgroundCount > 1) {
        errors.push(`More than one SetBackgroundColor tag (second at offset ${tagOffset})`);
      }
      if (showFrameSeen) {
        errors.push(`SetBackgroundColor at offset ${tagOffset} comes after the first ShowFrame, so players ignore it`);
      }
    }

    if (tagType === 32) {
      const shapeError = checkDefineShape3(working, cursor, cursor + payloadLength);
      if (shapeError !== null) {
        errors.push(`DefineShape3 at offset ${tagOffset}: ${shapeError}`);
      }
    }

    cursor += payloadLength;

    if (tagType === 0) {
      // End tag — stop
      break;
    }
  }

  const showFrames = tags.filter((t) => t.tagType === 1).length;
  if (showFrames !== frameCount) {
    errors.push(
      `Header FrameCount is ${frameCount} but the main timeline has ${showFrames} ShowFrame tag(s)`,
    );
  }

  const structure: SwfStructure = {
    signature,
    version,
    fileLengthField,
    actualUncompressedLength,
    frameRateFixed,
    frameCount,
    ...(backgroundColor === undefined ? {} : { backgroundColor }),
    tags,
  };

  return {
    ok: errors.length === 0,
    structure,
    errors,
  };
}
