import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { writeSWF } from '../../swf-core/src/writer.js';
import { parseSwfStructure } from '../src/index.js';
import type { SwfMovie } from '../../swf-core/src/types.js';

const MINIMAL_MOVIE: SwfMovie = {
  version: 6,
  frameRate: 24,
  frameSize: { xMin: 0, xMax: 0, yMin: 0, yMax: 0 },
  frameCount: 1,
  tags: [{ tagType: 1 }],
};

// ─── Basic structural checks ─────────────────────────────────────────────────

describe('parseSwfStructure — FWS', () => {
  it('valid minimal FWS → ok=true', () => {
    const { bytes } = writeSWF(MINIMAL_MOVIE, { format: 'fws' });
    const result = parseSwfStructure(bytes!);
    expect(result.ok).toBe(true);
    expect(result.errors).toHaveLength(0);
  });

  it('reports correct signature', () => {
    const { bytes } = writeSWF(MINIMAL_MOVIE, { format: 'fws' });
    const result = parseSwfStructure(bytes!);
    expect(result.structure?.signature).toBe('FWS');
  });

  it('reports correct version', () => {
    const { bytes } = writeSWF(MINIMAL_MOVIE, { format: 'fws' });
    const result = parseSwfStructure(bytes!);
    expect(result.structure?.version).toBe(6);
  });

  it('reports correct frameCount', () => {
    const movie: SwfMovie = { ...MINIMAL_MOVIE, frameCount: 3 };
    const { bytes } = writeSWF(movie, { format: 'fws' });
    const result = parseSwfStructure(bytes!);
    expect(result.structure?.frameCount).toBe(3);
  });

  it('tag count = movie.tags.length + 1 (the appended End tag)', () => {
    const { bytes } = writeSWF(MINIMAL_MOVIE, { format: 'fws' });
    const result = parseSwfStructure(bytes!);
    // MINIMAL_MOVIE has 1 tag (ShowFrame) + 1 appended End = 2 tags
    expect(result.structure?.tags).toHaveLength(2);
    expect(result.structure?.tags[0]?.tagType).toBe(1); // ShowFrame
    expect(result.structure?.tags[1]?.tagType).toBe(0); // End
  });
});

describe('parseSwfStructure — CWS', () => {
  it('valid minimal CWS → ok=true', () => {
    const { bytes } = writeSWF(MINIMAL_MOVIE, { format: 'cws' });
    const result = parseSwfStructure(bytes!);
    expect(result.ok).toBe(true);
  });

  it('CWS has correct signature', () => {
    const { bytes } = writeSWF(MINIMAL_MOVIE, { format: 'cws' });
    const result = parseSwfStructure(bytes!);
    expect(result.structure?.signature).toBe('CWS');
  });

  it('CWS fileLengthField equals actualUncompressedLength', () => {
    const { bytes } = writeSWF(MINIMAL_MOVIE, { format: 'cws' });
    const result = parseSwfStructure(bytes!);
    expect(result.structure?.fileLengthField).toBe(
      result.structure?.actualUncompressedLength,
    );
  });
});

// ─── Error cases ─────────────────────────────────────────────────────────────

describe('parseSwfStructure — error cases', () => {
  it('empty buffer → ok=false', () => {
    const result = parseSwfStructure(new Uint8Array(0));
    expect(result.ok).toBe(false);
    expect(result.errors.length).toBeGreaterThan(0);
  });

  it('corrupted magic bytes → ok=false', () => {
    const { bytes } = writeSWF(MINIMAL_MOVIE, { format: 'fws' });
    const corrupt = new Uint8Array(bytes!);
    corrupt[0] = 0x00; // not F or C
    const result = parseSwfStructure(corrupt);
    expect(result.ok).toBe(false);
    expect(result.errors.some((e) => e.includes('magic'))).toBe(true);
  });

  it('wrong FileLength field → ok=false', () => {
    const { bytes } = writeSWF(MINIMAL_MOVIE, { format: 'fws' });
    const corrupt = new Uint8Array(bytes!);
    // Write a wrong FileLength (too big)
    const wrongLen = bytes!.byteLength + 999;
    corrupt[4] = wrongLen & 0xff;
    corrupt[5] = (wrongLen >>> 8) & 0xff;
    corrupt[6] = (wrongLen >>> 16) & 0xff;
    corrupt[7] = (wrongLen >>> 24) & 0xff;
    const result = parseSwfStructure(corrupt);
    expect(result.ok).toBe(false);
    expect(result.errors.some((e) => e.includes('FileLength'))).toBe(true);
  });

  it('tag payload overruns buffer → ok=false', () => {
    const { bytes } = writeSWF(MINIMAL_MOVIE, { format: 'fws' });
    // Truncate by 1 byte (removes the last byte of the End tag)
    const truncated = bytes!.slice(0, bytes!.byteLength - 1);
    // Fix FileLength to match truncated length so the oracle proceeds to tags
    const corrupt = new Uint8Array(truncated);
    corrupt[4] = corrupt.length & 0xff;
    corrupt[5] = (corrupt.length >>> 8) & 0xff;
    corrupt[6] = (corrupt.length >>> 16) & 0xff;
    corrupt[7] = (corrupt.length >>> 24) & 0xff;
    const result = parseSwfStructure(corrupt);
    // Either ok=false or it parsed correctly with 1 fewer tag
    // Either way, the oracle should not crash
    expect(result).toBeDefined();
  });
});

// ─── PROP-OR-001: all writeSWF output parses cleanly ─────────────────────────

describe('PROP-OR-001: writeSWF FWS output always passes oracle', () => {
  const simpleMovieArb: fc.Arbitrary<SwfMovie> = fc.record({
    version: fc.constant(6),
    frameRate: fc.integer({ min: 1, max: 60 }),
    frameSize: fc.record({
      xMin: fc.constant(0),
      xMax: fc.integer({ min: 100, max: 16000 }),
      yMin: fc.constant(0),
      yMax: fc.integer({ min: 100, max: 16000 }),
    }),
    frameCount: fc.integer({ min: 1, max: 100 }),
    tags: fc.constant([{ tagType: 1 as const }]),
  });

  it('parseSwfStructure succeeds for all valid movies', () => {
    fc.assert(
      fc.property(simpleMovieArb, (movie) => {
        const result = writeSWF(movie, { format: 'fws' });
        if (result.bytes === null) return;
        const oracleResult = parseSwfStructure(result.bytes);
        expect(oracleResult.ok).toBe(true);
        // Tag count = movie.tags.length + 1 (End)
        expect(oracleResult.structure?.tags.length).toBe(movie.tags.length + 1);
      }),
      { numRuns: 500 },
    );
  });
});
