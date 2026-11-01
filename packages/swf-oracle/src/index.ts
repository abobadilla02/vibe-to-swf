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
    cursor += payloadLength;

    if (tagType === 0) {
      // End tag — stop
      break;
    }
  }

  const structure: SwfStructure = {
    signature,
    version,
    fileLengthField,
    actualUncompressedLength,
    frameRateFixed,
    frameCount,
    tags,
  };

  return {
    ok: errors.length === 0,
    structure,
    errors,
  };
}
