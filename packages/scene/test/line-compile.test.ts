/**
 * scene-keyframes task 2: the line shape, from Scene Spec to bytes
 * (REQ-KEY-003, 004, PROP-KEY-004).
 */
import { BitReader, decodeDefineShape, decodeTagHeader } from '@vts/swf-core';
import { parseSwfStructure } from '@vts/swf-oracle';
import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { compile, DEMO_A, DEMO_B, type SceneSpec } from '../src/index.js';

const hexByte = fc.integer({ min: 0, max: 255 }).map((n) => n.toString(16).padStart(2, '0'));
const strokeColor = fc.tuple(hexByte, hexByte, hexByte, hexByte).map(([r, g, b, a]) => `#${r}${g}${b}${a}`);

/** A one-element grid layer carrying a line, so a line goes through the whole pipeline. */
function lineScene(shape: Record<string, unknown>, extraLayers: unknown[] = []): SceneSpec {
  return {
    version: '1.0',
    seed: 3,
    canvas: { width: 300, height: 300 },
    frameRate: 24,
    frameCount: 6,
    layers: [
      {
        id: 'line',
        generator: 'grid',
        params: {
          cols: 1,
          rows: 1,
          spacingX: 1,
          spacingY: 1,
          offsetX: 150,
          offsetY: 150,
          animate: { property: 'rotate', from: 0, to: 90, easing: 'linear' },
        },
        shape,
      },
      ...extraLayers,
    ],
  } as unknown as SceneSpec;
}

const aLine = { type: 'line', x2: 60, y2: -40, width: 4, stroke: '#ff8800' };

/** Decode every DefineShape3 in an uncompressed file, using the oracle's tag offsets. */
function shapesIn(bytes: Uint8Array) {
  const structure = parseSwfStructure(bytes).structure!;
  return structure.tags
    .filter((t) => t.tagType === 32)
    .map((t) => {
      const r = new BitReader(bytes.subarray(t.offset));
      const { payloadLength } = decodeTagHeader(r);
      return decodeDefineShape(r, payloadLength);
    });
}

describe('a line compiles to a stroked shape', () => {
  const result = compile(lineScene(aLine), { format: 'fws' });

  it('compiles with no diagnostics at all (an open stroke is not an "open path")', () => {
    expect(result.swfBytes).not.toBeNull();
    expect(result.diagnostics).toEqual([]);
  });

  it('passes the independent oracle, including the shape bounds', () => {
    const o = parseSwfStructure(result.swfBytes!);
    expect(o.errors).toEqual([]);
    expect(o.ok).toBe(true);
  });

  it('has one line style, no fill style, and the stroke colour and width in twips', () => {
    const [shape] = shapesIn(result.swfBytes!);
    expect(shape!.fillStyles).toEqual([]);
    expect(shape!.lineStyles).toEqual([{ width: 80, color: { r: 255, g: 136, b: 0, a: 255 } }]);
  });

  it('draws from the origin to (x2, y2) in twips with a single edge', () => {
    const [shape] = shapesIn(result.swfBytes!);
    expect(shape!.records).toEqual([
      { type: 'styleChange', moveTo: { x: 0, y: 0 }, lineStyle: 1 },
      { type: 'straightEdge', deltaX: 1200, deltaY: -800 },
      { type: 'end' },
    ]);
  });

  it('declares bounds that contain both ends expanded by half the stroke', () => {
    const [shape] = shapesIn(result.swfBytes!);
    expect(shape!.shapeBounds).toEqual({ xMin: -40, xMax: 1240, yMin: -840, yMax: 40 });
  });

  it('is deterministic and does not change the demos', () => {
    expect(compile(lineScene(aLine), { format: 'fws' }).hash).toBe(result.hash);
    expect(compile(DEMO_A, { format: 'fws' }).hash).toBe('419aa34b02db050427d8d83f4ccb90c1dd1129afb9c5b942a45bc080e4456a92');
    expect(compile(DEMO_B, { format: 'fws' }).hash).toBe('d62c9e58b7cd3ceb9af8518a5fcac61cca055aad5cb3ed5fa84b7f123d50e9d4');
  });

  it('also compiles as CWS', () => {
    const cws = compile(lineScene(aLine), { format: 'cws' });
    expect(cws.swfBytes).not.toBeNull();
    expect(parseSwfStructure(cws.swfBytes!).ok).toBe(true);
  });
});

describe('quantization of strokes', () => {
  it('a very thin stroke never becomes a zero-width hairline', () => {
    const [shape] = shapesIn(compile(lineScene({ ...aLine, width: 0.5 }), { format: 'fws' }).swfBytes!);
    expect(shape!.lineStyles[0]!.width).toBe(10);
    // The writer's own floor, for widths that would round below one twip, is covered by the
    // validator's 0.5 pt minimum; the max(1, ...) in the writer is a second guard.
  });

  it('keeps an alpha stroke colour', () => {
    const [shape] = shapesIn(compile(lineScene({ ...aLine, stroke: '#00ff8880' }), { format: 'fws' }).swfBytes!);
    expect(shape!.lineStyles[0]!.color).toEqual({ r: 0, g: 255, b: 136, a: 128 });
  });

  it('a line that rounds to nothing is refused by the validator, not drawn', () => {
    const r = compile(lineScene({ ...aLine, x2: 0.02, y2: 0.01 }), { format: 'fws' });
    expect(r.swfBytes).toBeNull();
    expect(r.diagnostics.map((d) => d.code)).toEqual(['LINE_NO_LENGTH']);
  });
});

describe('identical lines share one character (REQ-KEY-004)', () => {
  const twin = (shape: Record<string, unknown>) => ({
    id: 'twin',
    generator: 'grid',
    params: { cols: 1, rows: 1, spacingX: 1, spacingY: 1, offsetX: 50, offsetY: 50 },
    shape,
  });

  it('same vector, width and colour: one DefineShape3', () => {
    const r = compile(lineScene(aLine, [twin({ ...aLine })]), { format: 'fws' });
    expect(shapesIn(r.swfBytes!)).toHaveLength(1);
  });

  it.each([
    ['colour', { stroke: '#000000' }],
    ['width', { width: 5 }],
    ['length', { x2: 61 }],
    ['direction', { y2: 40 }],
  ])('a different %s is a different character', (_name, change) => {
    const r = compile(lineScene(aLine, [twin({ ...aLine, ...change })]), { format: 'fws' });
    expect(shapesIn(r.swfBytes!)).toHaveLength(2);
  });

  it('a rect with the same colour does not collide with a line', () => {
    const rect = { type: 'rect', width: 60, height: 40, fill: '#ff8800' };
    const r = compile(lineScene(aLine, [twin(rect)]), { format: 'fws' });
    const shapes = shapesIn(r.swfBytes!);
    expect(shapes).toHaveLength(2);
    expect(shapes.filter((s) => s.lineStyles.length === 1)).toHaveLength(1);
    expect(shapes.filter((s) => s.fillStyles.length === 1)).toHaveLength(1);
  });
});

describe('PROP-KEY-004: any valid line compiles, passes the oracle and decodes back', () => {
  it('holds for random lines', () => {
    fc.assert(
      fc.property(
        fc.double({ min: -700, max: 700, noNaN: true, noDefaultInfinity: true }),
        fc.double({ min: -700, max: 700, noNaN: true, noDefaultInfinity: true }),
        fc.double({ min: 0.5, max: 50, noNaN: true, noDefaultInfinity: true }),
        strokeColor,
        (x2, y2, width, stroke) => {
          const spec = lineScene({ type: 'line', x2, y2, width, stroke });
          const result = compile(spec, { format: 'fws' });
          const longEnough = Math.round(x2 * 20) !== 0 || Math.round(y2 * 20) !== 0;
          const shortEnough = Math.hypot(x2, y2) <= 1000;
          if (!longEnough || !shortEnough) return result.swfBytes === null; // refused, never drawn wrongly
          if (result.swfBytes === null) return false;
          if (!parseSwfStructure(result.swfBytes).ok) return false;

          const [shape] = shapesIn(result.swfBytes);
          if (shape === undefined || shape.lineStyles.length !== 1 || shape.fillStyles.length !== 0) return false;
          const dx = Math.round(x2 * 20) + 0;
          const dy = Math.round(y2 * 20) + 0;
          const half = Math.ceil(shape.lineStyles[0]!.width / 2);
          const b = shape.shapeBounds;
          const edge = shape.records[1];
          return (
            edge?.type === 'straightEdge' &&
            edge.deltaX === dx &&
            edge.deltaY === dy &&
            b.xMin <= Math.min(0, dx) - half &&
            b.xMax >= Math.max(0, dx) + half &&
            b.yMin <= Math.min(0, dy) - half &&
            b.yMax >= Math.max(0, dy) + half &&
            compile(spec, { format: 'fws' }).hash === result.hash
          );
        },
      ),
      { numRuns: 1000 },
    );
  });
});
