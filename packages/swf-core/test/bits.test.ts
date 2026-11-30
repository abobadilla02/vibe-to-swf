import { describe, expect, it } from 'vitest';
import {
  BitReader,
  BitWriter,
  minSignedBits,
  minUnsignedBits,
} from '../src/bits.js';

// ─── minSignedBits ──────────────────────────────────────────────────────────

describe('minSignedBits', () => {
  it('returns 0 for empty array', () => {
    expect(minSignedBits([])).toBe(0);
  });

  it('returns 0 for [0]', () => {
    expect(minSignedBits([0])).toBe(0);
  });

  it('returns 0 for all-zero array', () => {
    expect(minSignedBits([0, 0, 0])).toBe(0);
  });

  it('returns 2 for [1]  (need sign bit + 1 magnitude bit)', () => {
    expect(minSignedBits([1])).toBe(2);
  });

  it('returns 1 for [-1]  (-1 fits in 1 signed bit)', () => {
    expect(minSignedBits([-1])).toBe(1);
  });

  it('returns 2 for [-1, 1]', () => {
    expect(minSignedBits([-1, 1])).toBe(2);
  });

  it('returns 8 for [-128, 127]', () => {
    expect(minSignedBits([-128, 127])).toBe(8);
  });

  it('returns 9 for [-129]', () => {
    expect(minSignedBits([-129])).toBe(9);
  });

  it('returns 9 for [128]', () => {
    expect(minSignedBits([128])).toBe(9);
  });
});

// ─── minUnsignedBits ────────────────────────────────────────────────────────

describe('minUnsignedBits', () => {
  it('returns 0 for empty array', () => {
    expect(minUnsignedBits([])).toBe(0);
  });

  it('returns 0 for [0]', () => {
    expect(minUnsignedBits([0])).toBe(0);
  });

  it('returns 8 for [255]', () => {
    expect(minUnsignedBits([255])).toBe(8);
  });

  it('returns 9 for [256]', () => {
    expect(minUnsignedBits([256])).toBe(9);
  });

  it('returns 1 for [1]', () => {
    expect(minUnsignedBits([1])).toBe(1);
  });
});

// ─── BitWriter ──────────────────────────────────────────────────────────────

describe('BitWriter', () => {
  it('produces empty buffer when nothing written', () => {
    const w = new BitWriter();
    expect(w.getBytes()).toEqual(new Uint8Array([]));
  });

  it('writes a full byte 0xB4 via writeBits', () => {
    const w = new BitWriter();
    w.writeBits(0b10110100, 8);
    w.alignByte();
    expect(Array.from(w.getBytes())).toEqual([0xb4]);
  });

  it('packs two 3-bit fields and pads correctly', () => {
    const w = new BitWriter();
    w.writeBits(0b101, 3); // bits: 101
    w.writeBits(0b110, 3); // bits: 110  → pending = 10111000 = 0xB8, with 2 zero-pad bits
    w.alignByte();
    expect(Array.from(w.getBytes())).toEqual([0b10111000]); // 0xB8
  });

  it('alignByte is no-op when already aligned', () => {
    const w = new BitWriter();
    w.writeUI8(0xaa);
    w.alignByte(); // no-op
    w.alignByte(); // still no-op
    expect(w.getBytes().length).toBe(1);
  });

  it('writeSB encodes -1 in 2 bits as 0b11', () => {
    const w = new BitWriter();
    w.writeSB(-1, 2);
    w.alignByte();
    // bits: 11 → padded to 11000000 = 0xC0
    expect(Array.from(w.getBytes())).toEqual([0xc0]);
  });

  it('writeSB encodes -128 in 8 bits as 0x80', () => {
    const w = new BitWriter();
    w.writeSB(-128, 8);
    w.alignByte();
    expect(Array.from(w.getBytes())).toEqual([0x80]);
  });

  it('patchUI32LE overwrites the correct 4 bytes', () => {
    const w = new BitWriter();
    w.writeUI8(0x01);
    w.writeUI8(0x02);
    w.writeUI8(0x03);
    w.writeUI8(0x04);
    w.writeUI32LE(0x00000000); // placeholder at offset 4
    w.writeUI8(0x09);
    w.patchUI32LE(4, 0xdeadbeef);
    const bytes = Array.from(w.getBytes());
    expect(bytes[0]).toBe(0x01);
    expect(bytes[1]).toBe(0x02);
    expect(bytes[2]).toBe(0x03);
    expect(bytes[3]).toBe(0x04);
    // 0xDEADBEEF in LE = [0xEF, 0xBE, 0xAD, 0xDE]
    expect(bytes[4]).toBe(0xef);
    expect(bytes[5]).toBe(0xbe);
    expect(bytes[6]).toBe(0xad);
    expect(bytes[7]).toBe(0xde);
    expect(bytes[8]).toBe(0x09); // unchanged
  });

  it('writeUI16LE is little-endian', () => {
    const w = new BitWriter();
    w.writeUI16LE(0x1234);
    expect(Array.from(w.getBytes())).toEqual([0x34, 0x12]);
  });

  it('writeUI32LE is little-endian', () => {
    const w = new BitWriter();
    w.writeUI32LE(0x12345678);
    expect(Array.from(w.getBytes())).toEqual([0x78, 0x56, 0x34, 0x12]);
  });
});

// ─── BitReader ──────────────────────────────────────────────────────────────

describe('BitReader', () => {
  it('readUB round-trips writeBits for all 1–8 bit unsigned values', () => {
    for (let nBits = 1; nBits <= 8; nBits++) {
      const maxVal = (1 << nBits) - 1;
      for (let v = 0; v <= maxVal; v++) {
        const w = new BitWriter();
        w.writeBits(v, nBits);
        w.alignByte();
        const r = new BitReader(w.getBytes());
        expect(r.readUB(nBits)).toBe(v);
      }
    }
  });

  it('readSB round-trips writeSB for signed values', () => {
    const cases: Array<[number, number]> = [
      [-1, 1],
      [-1, 2],
      [1, 2],
      [-128, 8],
      [127, 8],
      [-32768, 16],
      [32767, 16],
    ];
    for (const [v, nBits] of cases) {
      const w = new BitWriter();
      w.writeSB(v, nBits);
      w.alignByte();
      const r = new BitReader(w.getBytes());
      expect(r.readSB(nBits)).toBe(v);
    }
  });

  it('alignByte discards remaining partial byte bits', () => {
    const w = new BitWriter();
    w.writeBits(0b101, 3);
    w.alignByte();
    w.writeUI8(0xff);
    const r = new BitReader(w.getBytes());
    r.readUB(3); // reads the 101
    r.alignByte(); // discard rest of first byte
    expect(r.readUI8()).toBe(0xff);
  });

  it('readUI16LE is little-endian', () => {
    const r = new BitReader(new Uint8Array([0x34, 0x12]));
    expect(r.readUI16LE()).toBe(0x1234);
  });

  it('readUI32LE is little-endian', () => {
    const r = new BitReader(new Uint8Array([0x78, 0x56, 0x34, 0x12]));
    expect(r.readUI32LE()).toBe(0x12345678);
  });
});

// Found while building scene-keyframes task 3: 31-bit fields (MATRIX translate) decoded wrong.
describe('signed fields up to 32 bits', () => {
  it.each([1, 2, 8, 16, 30, 31, 32])('round-trips the extremes of a %i-bit field', (n) => {
    const lo = -(2 ** (n - 1));
    const hi = 2 ** (n - 1) - 1;
    for (const v of [lo, lo + 1, -1, 0, hi].filter((x) => x >= lo && x <= hi)) {
      const w = new BitWriter();
      w.writeSB(v, n);
      w.alignByte();
      expect(new BitReader(w.getBytes()).readSB(n), `${v} in ${n} bits`).toBe(v);
    }
  });
});
