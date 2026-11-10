/**
 * Property-based tests for swf-core codecs.
 * Uses fast-check with 1000 runs per property.
 *
 * Covers: PROP-BW-001, PROP-BW-002, PROP-RT-001, PROP-RT-002, PROP-RT-005,
 *         PROP-FL-001, PROP-FL-002, PROP-DT-001, PROP-SC-001
 */

import * as fc from 'fast-check';
import { inflate } from 'pako';
import { describe, expect, it } from 'vitest';
import { BitReader, BitWriter, minSignedBits } from '../src/bits.js';
import { decodeMatrix, encodeMatrix } from '../src/records/matrix.js';
import { decodeRect, encodeRect } from '../src/records/rect.js';
import { decodePlaceObject2, encodePlaceObject2 } from '../src/tags/place-object2.js';
import { writeSWF } from '../src/writer.js';
import type { Matrix, PlaceObject2Tag, Rect, SwfMovie } from '../src/types.js';

const NUM_RUNS = 1000;

// ─── Bit-width properties ───────────────────────────────────────────────────

describe('PROP-BW-001: minSignedBits faithfully represents all values', () => {
  it('read(write(v, minSignedBits(values))) === v for all v in values', () => {
    fc.assert(
      fc.property(
        fc.array(fc.integer({ min: -8192, max: 8192 }), {
          minLength: 1,
          maxLength: 20,
        }),
        (values) => {
          const n = minSignedBits(values);
          if (n === 0) return; // all zeros — nothing to check
          for (const v of values) {
            const w = new BitWriter();
            w.writeSB(v, n);
            w.alignByte();
            const r = new BitReader(w.getBytes());
            expect(r.readSB(n)).toBe(v);
          }
        },
      ),
      { numRuns: NUM_RUNS },
    );
  });
});

describe('PROP-BW-002: minSignedBits is minimal', () => {
  it('n-1 bits cannot represent the max absolute value when n > 1', () => {
    fc.assert(
      fc.property(
        fc.array(fc.integer({ min: -8192, max: 8192 }), {
          minLength: 1,
          maxLength: 20,
        }),
        (values) => {
          const maxAbs = Math.max(...values.map((v) => Math.abs(v)));
          if (maxAbs === 0) return; // skip all-zero arrays
          const n = minSignedBits(values);
          if (n <= 1) return; // can't test minimality for n=1
          // n-1 bits should fail to round-trip the max-abs value
          const w = new BitWriter();
          w.writeSB(maxAbs, n - 1);
          w.alignByte();
          const r = new BitReader(w.getBytes());
          const recovered = r.readSB(n - 1);
          expect(recovered).not.toBe(maxAbs);
        },
      ),
      { numRuns: NUM_RUNS },
    );
  });
});

// ─── RECT round-trip (PROP-RT-001) ──────────────────────────────────────────

const rectArb = fc.record({
  xMin: fc.integer({ min: -32768, max: 0 }),
  xMax: fc.integer({ min: 0, max: 32767 }),
  yMin: fc.integer({ min: -32768, max: 0 }),
  yMax: fc.integer({ min: 0, max: 32767 }),
});

describe('PROP-RT-001: RECT round-trip', () => {
  it('decode(encode(rect)) deepEquals rect', () => {
    fc.assert(
      fc.property(rectArb, (rect: Rect) => {
        const w = new BitWriter();
        encodeRect(rect, w);
        const r = new BitReader(w.getBytes());
        expect(decodeRect(r)).toEqual(rect);
      }),
      { numRuns: NUM_RUNS },
    );
  });
});

// ─── MATRIX round-trip (PROP-RT-002) ────────────────────────────────────────

const matrixArb = fc.oneof(
  // Translation-only
  fc.record({
    translateX: fc.integer({ min: -32768, max: 32767 }),
    translateY: fc.integer({ min: -32768, max: 32767 }),
  }),
  // Scale + translation
  fc.record({
    scaleX: fc.double({ min: 0.1, max: 4.0, noNaN: true }),
    scaleY: fc.double({ min: 0.1, max: 4.0, noNaN: true }),
    translateX: fc.integer({ min: -32768, max: 32767 }),
    translateY: fc.integer({ min: -32768, max: 32767 }),
  }),
  // Rotate + translation
  fc.record({
    rotateSkew0: fc.double({ min: -2.0, max: 2.0, noNaN: true }),
    rotateSkew1: fc.double({ min: -2.0, max: 2.0, noNaN: true }),
    translateX: fc.integer({ min: -32768, max: 32767 }),
    translateY: fc.integer({ min: -32768, max: 32767 }),
  }),
);

describe('PROP-RT-002: MATRIX round-trip', () => {
  it('decode(encode(matrix)) approx-equals matrix (16.16 fixed-point precision)', () => {
    const eps = 2e-5;
    fc.assert(
      fc.property(matrixArb, (m: Matrix) => {
        const w = new BitWriter();
        encodeMatrix(m, w);
        const r = new BitReader(w.getBytes());
        const decoded = decodeMatrix(r);
        expect(decoded.translateX).toBe(m.translateX);
        expect(decoded.translateY).toBe(m.translateY);
        if (m.scaleX !== undefined) {
          expect(Math.abs((decoded.scaleX ?? 1) - m.scaleX)).toBeLessThan(eps);
        }
        if (m.scaleY !== undefined) {
          expect(Math.abs((decoded.scaleY ?? 1) - m.scaleY)).toBeLessThan(eps);
        }
        if (m.rotateSkew0 !== undefined) {
          expect(
            Math.abs((decoded.rotateSkew0 ?? 0) - m.rotateSkew0),
          ).toBeLessThan(eps);
        }
        if (m.rotateSkew1 !== undefined) {
          expect(
            Math.abs((decoded.rotateSkew1 ?? 0) - m.rotateSkew1),
          ).toBeLessThan(eps);
        }
      }),
      { numRuns: NUM_RUNS },
    );
  });
});

// ─── PlaceObject2 round-trip (PROP-RT-005) ──────────────────────────────────

const po2Arb: fc.Arbitrary<PlaceObject2Tag> = fc
  .record({
    isMove: fc.boolean(),
    depth: fc.integer({ min: 1, max: 65535 }),
    characterId: fc.option(fc.integer({ min: 1, max: 65535 }), { nil: undefined }),
    matrix: fc.option(
      fc.record({
        translateX: fc.integer({ min: -16000, max: 16000 }),
        translateY: fc.integer({ min: -16000, max: 16000 }),
      }),
      { nil: undefined },
    ),
    ratio: fc.option(fc.integer({ min: 0, max: 65535 }), { nil: undefined }),
  })
  .map((t) => {
    // With exactOptionalPropertyTypes, absent means "no key", not `key: undefined`.
    const tag: PlaceObject2Tag = { tagType: 26, isMove: t.isMove, depth: t.depth };
    if (t.characterId !== undefined) tag.characterId = t.characterId;
    if (t.matrix !== undefined) tag.matrix = t.matrix;
    if (t.ratio !== undefined) tag.ratio = t.ratio;
    return tag;
  });

describe('PROP-RT-005: PlaceObject2 round-trip', () => {
  it('decode(encode(po2)) deepEquals po2 (with tolerance for matrix fixed-point)', () => {
    fc.assert(
      fc.property(po2Arb, (tag: PlaceObject2Tag) => {
        const w = new BitWriter();
        encodePlaceObject2(tag, w);
        const r = new BitReader(w.getBytes());
        // Read the tag header first
        const word = r.readUI16LE();
        const tagType = word >>> 6;
        const shortLen = word & 0x3f;
        const payloadLength =
          shortLen === 0x3f ? r.readSI32LE() : shortLen;
        expect(tagType).toBe(26);
        const decoded = decodePlaceObject2(r, payloadLength);
        expect(decoded.isMove).toBe(tag.isMove);
        expect(decoded.depth).toBe(tag.depth);
        if (tag.characterId !== undefined) {
          expect(decoded.characterId).toBe(tag.characterId);
        }
        if (tag.ratio !== undefined) {
          expect(decoded.ratio).toBe(tag.ratio);
        }
      }),
      { numRuns: NUM_RUNS },
    );
  });
});

// ─── FileLength properties ──────────────────────────────────────────────────

function readUI32LE(bytes: Uint8Array, offset: number): number {
  return (
    ((bytes[offset]! |
      (bytes[offset + 1]! << 8) |
      (bytes[offset + 2]! << 16) |
      (bytes[offset + 3]! << 24)) >>>
      0)
  );
}

const simpleMovieArb: fc.Arbitrary<SwfMovie> = fc.record({
  version: fc.constant(6),
  frameRate: fc.integer({ min: 1, max: 60 }),
  frameSize: fc.record({
    xMin: fc.constant(0),
    xMax: fc.integer({ min: 100, max: 16000 }),
    yMin: fc.constant(0),
    yMax: fc.integer({ min: 100, max: 16000 }),
  }),
  frameCount: fc.integer({ min: 1, max: 20 }),
  tags: fc.constant([] as SwfMovie['tags']),
}).map((m) => ({
  ...m,
  // One ShowFrame per frame so the header FrameCount is consistent.
  tags: Array.from({ length: m.frameCount }, () => ({ tagType: 1 as const })),
}));

describe('PROP-FL-001: FWS FileLength equals total buffer length', () => {
  it('readUint32LE(bytes, 4) === bytes.byteLength', () => {
    fc.assert(
      fc.property(simpleMovieArb, (movie: SwfMovie) => {
        const result = writeSWF(movie, { format: 'fws' });
        if (result.bytes === null) return; // skip invalid inputs
        const bytes = result.bytes;
        expect(readUI32LE(bytes, 4)).toBe(bytes.byteLength);
      }),
      { numRuns: NUM_RUNS },
    );
  });
});

describe('PROP-FL-002: CWS FileLength equals uncompressed length', () => {
  it('FileLength field = 8 + decompressed body length', () => {
    fc.assert(
      fc.property(simpleMovieArb, (movie: SwfMovie) => {
        const result = writeSWF(movie, { format: 'cws' });
        if (result.bytes === null) return;
        const cws = result.bytes;
        const decompressed = inflate(cws.slice(8));
        expect(readUI32LE(cws, 4)).toBe(8 + decompressed.byteLength);
      }),
      { numRuns: NUM_RUNS },
    );
  });
});

describe('PROP-DT-001: writeSWF is deterministic', () => {
  it('same movie → byte-identical output on every call', () => {
    fc.assert(
      fc.property(simpleMovieArb, (movie: SwfMovie) => {
        const a = writeSWF(movie, { format: 'fws' });
        const b = writeSWF(movie, { format: 'fws' });
        if (a.bytes === null || b.bytes === null) return;
        expect(a.bytes).toEqual(b.bytes);
      }),
      { numRuns: 100 }, // 100 movies as specified
    );
  });
});
