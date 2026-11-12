import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { BitReader, BitWriter } from '../src/bits.js';
import { decodeSetBackgroundColor, encodeSetBackgroundColor } from '../src/tags/control.js';
import { writeSWF } from '../src/writer.js';
import type { SpriteControlTag, SwfMovie, SwfTag } from '../src/types.js';

const movie = (tags: SwfTag[], over: Partial<SwfMovie> = {}): SwfMovie => ({
  version: 6,
  frameRate: 24,
  frameSize: { xMin: 0, xMax: 0, yMin: 0, yMax: 0 },
  frameCount: 1,
  tags,
  ...over,
});

const bg = (r: number, g: number, b: number): SwfTag => ({ tagType: 9, color: { r, g, b } });
const showFrame: SwfTag = { tagType: 1 };

describe('SetBackgroundColor codec (REQ-BGC-001, REQ-BGC-002)', () => {
  it('encodes exactly [0x43, 0x02, R, G, B]', () => {
    const w = new BitWriter();
    encodeSetBackgroundColor({ r: 0x10, g: 0x10, b: 0x18 }, w);
    // (9 << 6) | 3 = 0x243, little-endian
    expect(Array.from(w.getBytes())).toEqual([0x43, 0x02, 0x10, 0x10, 0x18]);
  });

  it('decodes the payload back to RGB', () => {
    const r = new BitReader(new Uint8Array([1, 2, 3]));
    expect(decodeSetBackgroundColor(r)).toEqual({ r: 1, g: 2, b: 3 });
  });

  it('PROP-BGC-001: decode(encode(color)) equals the color for every RGB', () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 255 }), fc.integer({ min: 0, max: 255 }), fc.integer({ min: 0, max: 255 }), (r, g, b) => {
        const w = new BitWriter();
        encodeSetBackgroundColor({ r, g, b }, w);
        const reader = new BitReader(w.getBytes().subarray(2)); // skip the header
        expect(decodeSetBackgroundColor(reader)).toEqual({ r, g, b });
      }),
      { numRuns: 500 },
    );
  });
});

describe('writeSWF with a background', () => {
  it('writes the tag first, right after the 13-byte header, and nothing else changes', () => {
    const plain = writeSWF(movie([showFrame]), { format: 'fws' }).bytes!;
    const withBg = writeSWF(movie([bg(1, 2, 3), showFrame]), { format: 'fws' }).bytes!;

    // 8 signature/length + 1 zero RECT + 2 frame rate + 2 frame count = 13
    expect(Array.from(withBg.subarray(13, 18))).toEqual([0x43, 0x02, 1, 2, 3]);
    expect(withBg.length).toBe(plain.length + 5);
    // Everything after the tag is the same as the file without it.
    expect(Array.from(withBg.subarray(18))).toEqual(Array.from(plain.subarray(13)));
  });

  it('keeps FileLength correct in FWS and CWS', () => {
    const fws = writeSWF(movie([bg(9, 9, 9), showFrame]), { format: 'fws' }).bytes!;
    const len = (fws[4]! | (fws[5]! << 8) | (fws[6]! << 16) | (fws[7]! << 24)) >>> 0;
    expect(len).toBe(fws.length);
    expect(writeSWF(movie([bg(9, 9, 9), showFrame]), { format: 'cws' }).bytes).not.toBeNull();
  });

  it('a movie without a background is unchanged from before this feature', () => {
    // The pre-existing 17-byte minimal movie.
    expect(writeSWF(movie([showFrame]), { format: 'fws' }).bytes!.length).toBe(17);
  });
});

describe('writeSWF rejects backgrounds that would be lost (REQ-BGC-003)', () => {
  const codes = (tags: SwfTag[]) => {
    const r = writeSWF(movie(tags), { format: 'fws' });
    return { bytes: r.bytes, errors: r.diagnostics.filter((d) => d.severity === 'error') };
  };

  it('a second SetBackgroundColor is DUPLICATE_BACKGROUND at the second tag', () => {
    const r = codes([bg(1, 1, 1), bg(2, 2, 2), showFrame]);
    expect(r.bytes).toBeNull();
    expect(r.errors).toEqual([expect.objectContaining({ code: 'DUPLICATE_BACKGROUND', path: '/tags/1' })]);
  });

  it('one after the first ShowFrame is BACKGROUND_AFTER_SHOWFRAME', () => {
    const r = codes([showFrame, bg(1, 1, 1)]);
    expect(r.bytes).toBeNull();
    expect(r.errors).toEqual([expect.objectContaining({ code: 'BACKGROUND_AFTER_SHOWFRAME', path: '/tags/1' })]);
  });

  it.each([
    ['too large', 256],
    ['negative', -1],
    ['fractional', 1.5],
    ['NaN', Number.NaN],
  ])('a %s colour component is INVALID_COLOR at its own path (it would wrap to a byte)', (_name, bad) => {
    const r = codes([bg(bad, 0, 0), showFrame]);
    expect(r.bytes).toBeNull();
    expect(r.errors).toEqual([expect.objectContaining({ code: 'INVALID_COLOR', path: '/tags/0/color/r' })]);
  });

  it('reports every bad channel', () => {
    const r = codes([bg(300, -2, 7), showFrame]);
    expect(r.errors.map((e) => e.path)).toEqual(['/tags/0/color/r', '/tags/0/color/g']);
  });

  it('accepts the extremes 0 and 255', () => {
    expect(codes([bg(0, 0, 0), showFrame]).bytes).not.toBeNull();
    expect(codes([bg(255, 255, 255), showFrame]).bytes).not.toBeNull();
  });
});

describe('SetBackgroundColor inside a DefineSprite (REQ-BGC-004)', () => {
  it('is skipped with a warning and never written', () => {
    const sprite: SwfTag = {
      tagType: 39,
      spriteId: 1,
      frameCount: 1,
      tags: [{ tagType: 9, color: { r: 7, g: 7, b: 7 } } as unknown as SpriteControlTag, { tagType: 1 }],
    };
    const r = writeSWF(movie([sprite, showFrame]), { format: 'fws' });
    expect(r.diagnostics.some((d) => d.code === 'UNKNOWN_SPRITE_TAG')).toBe(true);
    // The tag header bytes for tag 9 never appear in the output.
    const bytes = Array.from(r.bytes!);
    const needle = [0x43, 0x02, 7, 7, 7];
    const found = bytes.some((_, i) => needle.every((n, k) => bytes[i + k] === n));
    expect(found).toBe(false);
  });
});
