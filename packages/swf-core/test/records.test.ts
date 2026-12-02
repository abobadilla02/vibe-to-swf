import { describe, expect, it } from 'vitest';
import { BitReader, BitWriter } from '../src/bits.js';
import { decodeMatrix, encodeMatrix } from '../src/records/matrix.js';
import { decodeCxFormWithAlpha, encodeCxFormWithAlpha } from '../src/records/cxform.js';
import { decodeRect, encodeRect } from '../src/records/rect.js';
import { mulberry32 } from '../src/rng.js';
import type { Matrix, Rect } from '../src/types.js';

// ─── RECT ───────────────────────────────────────────────────────────────────

describe('encodeRect / decodeRect', () => {
  function roundtrip(rect: Rect): Rect {
    const w = new BitWriter();
    encodeRect(rect, w);
    const r = new BitReader(w.getBytes());
    return decodeRect(r);
  }

  it('zero rect encodes to a single byte [0x00]', () => {
    const w = new BitWriter();
    encodeRect({ xMin: 0, xMax: 0, yMin: 0, yMax: 0 }, w);
    expect(Array.from(w.getBytes())).toEqual([0x00]);
  });

  it('zero rect decodes correctly', () => {
    expect(
      roundtrip({ xMin: 0, xMax: 0, yMin: 0, yMax: 0 }),
    ).toEqual({ xMin: 0, xMax: 0, yMin: 0, yMax: 0 });
  });

  it('round-trips a known rect {-100, 100, -100, 100}', () => {
    expect(
      roundtrip({ xMin: -100, xMax: 100, yMin: -100, yMax: 100 }),
    ).toEqual({ xMin: -100, xMax: 100, yMin: -100, yMax: 100 });
  });

  it('round-trips a canvas-sized rect (11000 × 8000 twips)', () => {
    expect(
      roundtrip({ xMin: 0, xMax: 11000, yMin: 0, yMax: 8000 }),
    ).toEqual({ xMin: 0, xMax: 11000, yMin: 0, yMax: 8000 });
  });

  it('round-trips extreme values', () => {
    expect(
      roundtrip({ xMin: -32768, xMax: 32767, yMin: -32768, yMax: 32767 }),
    ).toEqual({ xMin: -32768, xMax: 32767, yMin: -32768, yMax: 32767 });
  });
});

// ─── MATRIX ─────────────────────────────────────────────────────────────────

describe('encodeMatrix / decodeMatrix', () => {
  function roundtrip(m: Matrix): Matrix {
    const w = new BitWriter();
    encodeMatrix(m, w);
    const r = new BitReader(w.getBytes());
    return decodeMatrix(r);
  }

  function approxMatrix(a: Matrix, b: Matrix): void {
    // Fixed-point roundtrip introduces up to ~1.5e-5 error for scale/rotate
    const eps = 2e-5;
    expect(a.translateX).toBe(b.translateX);
    expect(a.translateY).toBe(b.translateY);
    if (b.scaleX !== undefined) {
      expect(Math.abs((a.scaleX ?? 1) - b.scaleX)).toBeLessThan(eps);
    }
    if (b.scaleY !== undefined) {
      expect(Math.abs((a.scaleY ?? 1) - b.scaleY)).toBeLessThan(eps);
    }
    if (b.rotateSkew0 !== undefined) {
      expect(Math.abs((a.rotateSkew0 ?? 0) - b.rotateSkew0)).toBeLessThan(eps);
    }
    if (b.rotateSkew1 !== undefined) {
      expect(Math.abs((a.rotateSkew1 ?? 0) - b.rotateSkew1)).toBeLessThan(eps);
    }
  }

  it('identity matrix (translate-only, zero) encodes to [0x00]', () => {
    const w = new BitWriter();
    encodeMatrix({ translateX: 0, translateY: 0 }, w);
    expect(Array.from(w.getBytes())).toEqual([0x00]);
  });

  it('identity matrix round-trips', () => {
    const result = roundtrip({ translateX: 0, translateY: 0 });
    expect(result.translateX).toBe(0);
    expect(result.translateY).toBe(0);
    expect(result.scaleX).toBeUndefined();
    expect(result.scaleY).toBeUndefined();
  });

  it('translation-only matrix round-trips', () => {
    const m: Matrix = { translateX: 200, translateY: 0 };
    const result = roundtrip(m);
    expect(result.translateX).toBe(200);
    expect(result.translateY).toBe(0);
  });

  it('matrix with scale round-trips (approximate)', () => {
    const m: Matrix = {
      scaleX: 2.0,
      scaleY: 0.5,
      translateX: 100,
      translateY: -50,
    };
    approxMatrix(roundtrip(m), m);
  });

  it('matrix with rotation round-trips (approximate)', () => {
    const m: Matrix = {
      rotateSkew0: 0.5,
      rotateSkew1: -0.5,
      translateX: 0,
      translateY: 0,
    };
    approxMatrix(roundtrip(m), m);
  });

  it('full matrix round-trips (approximate)', () => {
    const m: Matrix = {
      scaleX: 1.5,
      scaleY: 1.5,
      rotateSkew0: 0.25,
      rotateSkew1: -0.25,
      translateX: 300,
      translateY: 400,
    };
    approxMatrix(roundtrip(m), m);
  });
});

// ─── Mulberry32 RNG ─────────────────────────────────────────────────────────

describe('mulberry32', () => {
  it('is deterministic — same seed produces same first value', () => {
    const a = mulberry32(42);
    const b = mulberry32(42);
    expect(a()).toBe(b());
  });

  it('produces values in [0, 1)', () => {
    const rng = mulberry32(0);
    for (let i = 0; i < 10000; i++) {
      const v = rng();
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
    }
  });

  it('two generators with same seed produce identical sequences', () => {
    const a = mulberry32(12345);
    const b = mulberry32(12345);
    for (let i = 0; i < 100; i++) {
      expect(a()).toBe(b());
    }
  });

  it('different seeds produce different sequences', () => {
    const a = mulberry32(1);
    const b = mulberry32(2);
    const valuesA = Array.from({ length: 10 }, () => a());
    const valuesB = Array.from({ length: 10 }, () => b());
    expect(valuesA).not.toEqual(valuesB);
  });
});

// Found while building scene-keyframes task 3: both encoders used to truncate silently.
describe('field width limits: refuse rather than corrupt', () => {
  const roundtripMatrix = (m: Parameters<typeof encodeMatrix>[0]) => {
    const w = new BitWriter();
    encodeMatrix(m, w);
    return decodeMatrix(new BitReader(w.getBytes()));
  };

  it('keeps the largest representable translate and refuses the next one', () => {
    expect(roundtripMatrix({ translateX: 2 ** 30 - 1, translateY: -(2 ** 30) })).toEqual({ translateX: 2 ** 30 - 1, translateY: -(2 ** 30) });
    expect(() => roundtripMatrix({ translateX: 2 ** 30, translateY: 0 })).toThrow(RangeError);
  });

  it('keeps a scale just under 16384 and refuses 16384 (16.16 fixed point in 31 bits)', () => {
    expect(roundtripMatrix({ scaleX: 16383.5, scaleY: -16384, translateX: 0, translateY: 0 })).toMatchObject({ scaleX: 16383.5, scaleY: -16384 });
    expect(() => roundtripMatrix({ scaleX: 16384, scaleY: 1, translateX: 0, translateY: 0 })).toThrow(RangeError);
    expect(() => roundtripMatrix({ scaleX: 40000, scaleY: 1, translateX: 0, translateY: 0 })).toThrow(RangeError);
  });

  it('refuses an out-of-range rotate/skew term', () => {
    expect(() => roundtripMatrix({ rotateSkew0: 20000, rotateSkew1: 0, translateX: 0, translateY: 0 })).toThrow(RangeError);
  });

  it('a colour-transform term of 16383 round-trips and 16384 is refused (it used to read back as 0)', () => {
    const w = new BitWriter();
    encodeCxFormWithAlpha({ multA: 16383 }, w);
    expect(decodeCxFormWithAlpha(new BitReader(w.getBytes())).multA).toBe(16383);
    expect(() => encodeCxFormWithAlpha({ multA: 16384 }, new BitWriter())).toThrow(RangeError);
    expect(() => encodeCxFormWithAlpha({ multA: -16385 }, new BitWriter())).toThrow(RangeError);
  });
});
