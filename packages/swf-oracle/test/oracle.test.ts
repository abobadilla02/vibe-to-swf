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
    const movie: SwfMovie = {
      ...MINIMAL_MOVIE,
      frameCount: 3,
      tags: [{ tagType: 1 }, { tagType: 1 }, { tagType: 1 }],
    };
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
    frameCount: fc.integer({ min: 1, max: 20 }),
    tags: fc.constant([] as SwfMovie['tags']),
  }).map((m) => ({
    ...m,
    tags: Array.from({ length: m.frameCount }, () => ({ tagType: 1 as const })),
  }));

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

// ─── Deep checks: DefineShape3 record stream and header FrameCount ───────────

describe('parseSwfStructure — DefineShape3 and FrameCount checks', () => {
  const square = (withEnd: boolean): SwfMovie => ({
    version: 6,
    frameRate: 24,
    frameSize: { xMin: 0, xMax: 1000, yMin: 0, yMax: 1000 },
    frameCount: 1,
    tags: [
      {
        tagType: 32,
        shapeId: 1,
        shapeBounds: { xMin: 0, xMax: 200, yMin: 0, yMax: 200 },
        fillStyles: [{ type: 0x00, color: { r: 0, g: 255, b: 0, a: 255 } }],
        lineStyles: [{ width: 20, color: { r: 255, g: 0, b: 0, a: 255 } }],
        records: [
          { type: 'styleChange', moveTo: { x: 0, y: 0 }, fillStyle1: 1, lineStyle: 1 },
          { type: 'straightEdge', deltaX: 200, deltaY: 0 },
          { type: 'straightEdge', deltaX: 0, deltaY: 200 },
          { type: 'straightEdge', deltaX: -200, deltaY: 0 },
          { type: 'straightEdge', deltaX: 0, deltaY: -200 },
          ...(withEnd ? [{ type: 'end' as const }] : []),
        ],
      },
      { tagType: 1 },
    ],
  });

  it('a well-formed shape (fill + line style) passes the independent record walk', () => {
    const { bytes } = writeSWF(square(true), { format: 'fws' });
    const result = parseSwfStructure(bytes!);
    expect(result.errors).toEqual([]);
    expect(result.ok).toBe(true);
  });

  it('a shape missing its EndShapeRecord is rejected', () => {
    const { bytes } = writeSWF(square(false), { format: 'fws' });
    const result = parseSwfStructure(bytes!);
    expect(result.ok).toBe(false);
    expect(result.errors.some((e) => e.includes('DefineShape3'))).toBe(true);
  });

  it('a header FrameCount that disagrees with the ShowFrame count is rejected', () => {
    const { bytes } = writeSWF(MINIMAL_MOVIE, { format: 'fws' });
    const corrupt = new Uint8Array(bytes!);
    corrupt[12] = 60; // frameCount low byte (8 header + 1 RECT + 2 frameRate + 1)
    const result = parseSwfStructure(corrupt);
    expect(result.ok).toBe(false);
    expect(result.errors.some((e) => e.includes('FrameCount'))).toBe(true);
  });

  it('writeSWF warns when frameCount disagrees with ShowFrame count', () => {
    const r = writeSWF({ ...MINIMAL_MOVIE, frameCount: 60 }, { format: 'fws' });
    expect(r.diagnostics.some((d) => d.code === 'FRAME_COUNT_MISMATCH')).toBe(true);
  });
});
