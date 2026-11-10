import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { inflate } from 'pako';
import { describe, expect, it } from 'vitest';
import { writeSWF } from '../src/writer.js';
import type {
  DefineShapeTag,
  DefineSpriteTag,
  PlaceObject2Tag,
  ShowFrameTag,
  SpriteControlTag,
  SwfMovie,
} from '../src/types.js';

function readUI32LE(bytes: Uint8Array, offset: number): number {
  return (
    ((bytes[offset]! |
      (bytes[offset + 1]! << 8) |
      (bytes[offset + 2]! << 16) |
      (bytes[offset + 3]! << 24)) >>>
      0)
  );
}

const MINIMAL_MOVIE: SwfMovie = {
  version: 6,
  frameRate: 24,
  frameSize: { xMin: 0, xMax: 0, yMin: 0, yMax: 0 },
  frameCount: 1,
  tags: [{ tagType: 1 }], // ShowFrame
};

describe('writeSWF — FWS', () => {
  it('writes correct FWS magic bytes', () => {
    const result = writeSWF(MINIMAL_MOVIE, { format: 'fws' });
    expect(result.bytes).not.toBeNull();
    const bytes = result.bytes!;
    expect(bytes[0]).toBe(0x46); // F
    expect(bytes[1]).toBe(0x57); // W
    expect(bytes[2]).toBe(0x53); // S
  });

  it('writes correct version byte', () => {
    const result = writeSWF(MINIMAL_MOVIE, { format: 'fws' });
    expect(result.bytes![3]).toBe(6);
  });

  it('FileLength field equals total buffer length (PROP-FL-001)', () => {
    const result = writeSWF(MINIMAL_MOVIE, { format: 'fws' });
    const bytes = result.bytes!;
    expect(readUI32LE(bytes, 4)).toBe(bytes.byteLength);
  });

  it('minimal movie is 17 bytes', () => {
    // 8 (header) + 1 (zero RECT) + 2 (frameRate) + 2 (frameCount)
    // + 2 (ShowFrame) + 2 (End) = 17
    const result = writeSWF(MINIMAL_MOVIE, { format: 'fws' });
    expect(result.bytes!.byteLength).toBe(17);
  });

  it('produces no error diagnostics for valid input', () => {
    const result = writeSWF(MINIMAL_MOVIE, { format: 'fws' });
    expect(result.diagnostics.filter((d) => d.severity === 'error')).toHaveLength(0);
  });

  it('returns null bytes for invalid frameCount', () => {
    const bad = { ...MINIMAL_MOVIE, frameCount: 99999 };
    const result = writeSWF(bad, { format: 'fws' });
    expect(result.bytes).toBeNull();
    expect(result.diagnostics.some((d) => d.severity === 'error')).toBe(true);
  });
});

describe('writeSWF — CWS', () => {
  it('writes correct CWS magic bytes', () => {
    const result = writeSWF(MINIMAL_MOVIE, { format: 'cws' });
    expect(result.bytes![0]).toBe(0x43); // C
    expect(result.bytes![1]).toBe(0x57); // W
    expect(result.bytes![2]).toBe(0x53); // S
  });

  it('FileLength field is the UNCOMPRESSED length (PROP-FL-002)', () => {
    const result = writeSWF(MINIMAL_MOVIE, { format: 'cws' });
    const cwsBytes = result.bytes!;
    const reportedLength = readUI32LE(cwsBytes, 4);
    // Decompress body to find actual uncompressed length
    const decompressed = inflate(cwsBytes.slice(8));
    expect(reportedLength).toBe(8 + decompressed.byteLength);
  });

  it('pako can decompress the body', () => {
    const result = writeSWF(MINIMAL_MOVIE, { format: 'cws' });
    const cwsBytes = result.bytes!;
    expect(() => inflate(cwsBytes.slice(8))).not.toThrow();
  });

  it('is deterministic for the same input (PROP-DT-001)', () => {
    const a = writeSWF(MINIMAL_MOVIE, { format: 'cws' });
    const b = writeSWF(MINIMAL_MOVIE, { format: 'cws' });
    expect(a.bytes).toEqual(b.bytes);
  });
});

describe('writeSWF — determinism (FWS)', () => {
  it('same movie produces byte-identical output twice', () => {
    const a = writeSWF(MINIMAL_MOVIE, { format: 'fws' });
    const b = writeSWF(MINIMAL_MOVIE, { format: 'fws' });
    expect(a.bytes).toEqual(b.bytes);
  });
});

// ─── Task 8: Integration — hardcoded digital-rain SWF ────────────────────────

describe('Integration: 60-frame digital-rain SWF', () => {
  const CANVAS_W = 11000; // twips (550pt × 20)
  const CANVAS_H = 8000;  // twips (400pt × 20)
  const FRAME_COUNT = 60;
  const DROP_WIDTH = 20;   // 1pt
  const DROP_HEIGHT = 100; // 5pt
  const DROP_SPEED = 40;   // twips per frame

  const dropShape: DefineShapeTag = {
    tagType: 32,
    shapeId: 1,
    shapeBounds: { xMin: 0, xMax: DROP_WIDTH, yMin: 0, yMax: DROP_HEIGHT },
    fillStyles: [{ type: 0x00, color: { r: 0, g: 255, b: 0, a: 255 } }],
    lineStyles: [],
    records: [
      { type: 'styleChange', moveTo: { x: 0, y: 0 }, fillStyle1: 1 },
      { type: 'straightEdge', deltaX: DROP_WIDTH, deltaY: 0 },
      { type: 'straightEdge', deltaX: 0, deltaY: DROP_HEIGHT },
      { type: 'straightEdge', deltaX: -DROP_WIDTH, deltaY: 0 },
      { type: 'straightEdge', deltaX: 0, deltaY: -DROP_HEIGHT },
      { type: 'end' },
    ],
  };

  const frames: SpriteControlTag[] = [];
  for (let f = 0; f < FRAME_COUNT; f++) {
    const y = (f * DROP_SPEED) % CANVAS_H;
    const po2: PlaceObject2Tag = {
      tagType: 26,
      isMove: f > 0,
      depth: 1,
      matrix: { translateX: 200, translateY: y },
    };
    if (f === 0) po2.characterId = 1;
    frames.push(po2);
    frames.push({ tagType: 1 } as ShowFrameTag);
  }

  const animSprite: DefineSpriteTag = {
    tagType: 39,
    spriteId: 2,
    frameCount: FRAME_COUNT,
    tags: frames,
  };

  const movie: SwfMovie = {
    version: 6,
    frameRate: 24,
    frameSize: { xMin: 0, xMax: CANVAS_W, yMin: 0, yMax: CANVAS_H },
    frameCount: 1,
    tags: [
      dropShape,
      animSprite,
      { tagType: 26, isMove: false, depth: 1, characterId: 2 } as PlaceObject2Tag,
      { tagType: 1 } as ShowFrameTag,
    ],
  };

  it('produces non-null bytes with no errors', () => {
    const result = writeSWF(movie, { format: 'fws' });
    expect(result.bytes).not.toBeNull();
    expect(result.diagnostics.filter((d) => d.severity === 'error')).toHaveLength(0);
  });

  it('FWS FileLength matches actual size', () => {
    const result = writeSWF(movie, { format: 'fws' });
    const bytes = result.bytes!;
    expect(readUI32LE(bytes, 4)).toBe(bytes.byteLength);
  });

  it('CWS FileLength matches uncompressed size', () => {
    const result = writeSWF(movie, { format: 'cws' });
    const cws = result.bytes!;
    const decompressed = inflate(cws.slice(8));
    expect(readUI32LE(cws, 4)).toBe(8 + decompressed.byteLength);
  });

  it('is deterministic (golden hash)', () => {
    const result = writeSWF(movie, { format: 'fws' });
    const bytes = result.bytes!;

    // Write fixture for manual Ruffle verification
    const fixtureDir = fileURLToPath(new URL('./fixtures', import.meta.url));
    mkdirSync(fixtureDir, { recursive: true });
    writeFileSync(new URL('./fixtures/rain-smoke.swf', import.meta.url), bytes);

// GOLDEN SHA-256: 2b609869d4d78ef75c92c81703bb1eb9807dff8c02c6762f14803a517776fc3b
    // Update intentionally only when the SWF binary format changes.
    const RAIN_SMOKE_GOLDEN_HASH =
      '2b609869d4d78ef75c92c81703bb1eb9807dff8c02c6762f14803a517776fc3b';
    const hash = createHash('sha256').update(bytes).digest('hex');
    expect(hash).toBe(RAIN_SMOKE_GOLDEN_HASH);
  });
});
