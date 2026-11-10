import * as fc from 'fast-check';
import { BitWriter, encodeDefineShape, type DefineShapeTag } from '@vts/swf-core';
import { describe, expect, it } from 'vitest';
import {
  arcError,
  arcSegmentCount,
  curvedShapeContours,
  DEFAULT_CURVE_TOLERANCE_PT,
  type Contour,
} from '../src/geometry/outline.js';
import { contoursToRecords } from '../src/passes/shape-records.js';
import type { CircleShape, RingShape } from '../src/schema/types.js';

const circle = (radius: number): CircleShape => ({ type: 'circle', radius, fill: '#ffffff' });
const ring = (
  outerRadius: number,
  innerRadius: number,
  sweep?: number,
  startAngle?: number,
): RingShape => ({
  type: 'ring',
  outerRadius,
  innerRadius,
  fill: '#ffffff',
  ...(sweep !== undefined ? { sweep } : {}),
  ...(startAngle !== undefined ? { startAngle } : {}),
});

/** Evaluate a quadratic Bézier at t. */
function quadAt(p0: [number, number], c: [number, number], p1: [number, number], t: number) {
  const u = 1 - t;
  return [
    u * u * p0[0] + 2 * u * t * c[0] + t * t * p1[0],
    u * u * p0[1] + 2 * u * t * c[1] + t * t * p1[1],
  ] as const;
}

/** Largest |distance-from-origin - radius| over all sampled points of a circle contour. */
function maxRadialError(contour: Contour, radius: number): number {
  let prev: [number, number] = [contour.startX, contour.startY];
  let worst = 0;
  for (const seg of contour.segs) {
    if (seg.kind !== 'quad') continue;
    for (let i = 0; i <= 20; i++) {
      const [x, y] = quadAt(prev, [seg.cx, seg.cy], [seg.x, seg.y], i / 20);
      worst = Math.max(worst, Math.abs(Math.hypot(x, y) - radius));
    }
    prev = [seg.x, seg.y];
  }
  return worst;
}

/** Shoelace area over the contour's anchor points (sign gives winding). */
function signedArea(contour: Contour): number {
  const pts: Array<[number, number]> = [[contour.startX, contour.startY]];
  for (const s of contour.segs) pts.push([s.x, s.y]);
  let a = 0;
  for (let i = 0; i < pts.length - 1; i++) {
    a += pts[i]![0] * pts[i + 1]![1] - pts[i + 1]![0] * pts[i]![1];
  }
  return a / 2;
}

function shapeTag(shape: CircleShape | RingShape): DefineShapeTag {
  const half = Math.ceil(('radius' in shape ? shape.radius : shape.outerRadius) * 20);
  return {
    tagType: 32,
    shapeId: 1,
    shapeBounds: { xMin: -half, xMax: half, yMin: -half, yMax: half },
    fillStyles: [{ type: 0x00, color: { r: 255, g: 255, b: 255, a: 255 } }],
    lineStyles: [],
    records: contoursToRecords(curvedShapeContours(shape)),
  };
}

describe('arc approximation', () => {
  it('uses at least 4 segments for a full circle (each arc <= 90 degrees)', () => {
    expect(arcSegmentCount(1, Math.PI * 2, DEFAULT_CURVE_TOLERANCE_PT)).toBeGreaterThanOrEqual(4);
  });

  it('segment count meets the tolerance and is minimal', () => {
    for (const r of [10, 50, 100, 300, 800]) {
      const n = arcSegmentCount(r, Math.PI * 2, DEFAULT_CURVE_TOLERANCE_PT);
      expect(arcError(r, (Math.PI * 2) / n)).toBeLessThanOrEqual(DEFAULT_CURVE_TOLERANCE_PT);
      if (n > 4) {
        expect(arcError(r, (Math.PI * 2) / (n - 1))).toBeGreaterThan(DEFAULT_CURVE_TOLERANCE_PT);
      }
    }
  });

  it('every sampled point of a circle stays within the error budget (property)', () => {
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 1000 }), (r) => {
        const [contour] = curvedShapeContours(circle(r));
        expect(maxRadialError(contour!, r)).toBeLessThanOrEqual(DEFAULT_CURVE_TOLERANCE_PT + 1e-9);
      }),
      { numRuns: 200 },
    );
  });

  it('a tighter tolerance produces more segments', () => {
    const loose = curvedShapeContours(circle(100), 1)[0]!.segs.length;
    const tight = curvedShapeContours(circle(100), 0.01)[0]!.segs.length;
    expect(tight).toBeGreaterThan(loose);
  });
});

describe('contours', () => {
  it('circle -> 1 contour, full ring -> 2, partial ring -> 1', () => {
    expect(curvedShapeContours(circle(10))).toHaveLength(1);
    expect(curvedShapeContours(ring(20, 10))).toHaveLength(2);
    expect(curvedShapeContours(ring(20, 10, 270))).toHaveLength(1);
  });

  it('outer contour winds opposite to the inner hole (material stays on the right)', () => {
    const [outer, inner] = curvedShapeContours(ring(50, 40));
    expect(signedArea(outer!)).toBeGreaterThan(0);
    expect(signedArea(inner!)).toBeLessThan(0);
  });

  it('a partial ring starts on the outer edge at startAngle', () => {
    const [c] = curvedShapeContours(ring(10, 5, 90, 90));
    expect(c!.startX).toBeCloseTo(0, 9); // cos 90 deg
    expect(c!.startY).toBeCloseTo(10, 9); // sin 90 deg * outer
  });
});

describe('contoursToRecords', () => {
  it('ends with an EndShapeRecord and only the first contour sets the fill style', () => {
    const records = contoursToRecords(curvedShapeContours(ring(20, 10)));
    expect(records[records.length - 1]).toEqual({ type: 'end' });
    const styleChanges = records.filter((r) => r.type === 'styleChange');
    expect(styleChanges).toHaveLength(2);
    expect(styleChanges[0]).toHaveProperty('fillStyle1', 1);
    expect(styleChanges[1]).not.toHaveProperty('fillStyle1');
  });

  it('never emits a negative zero', () => {
    const json = JSON.stringify(contoursToRecords(curvedShapeContours(ring(33, 21, 200, 17))));
    expect(json).not.toContain('-0,');
    expect(
      contoursToRecords(curvedShapeContours(circle(7))).some((r) =>
        Object.values(r).some((v) => Object.is(v, -0)),
      ),
    ).toBe(false);
  });

  it('circles and rings produce closed paths through the real encoder (property)', () => {
    const shapes = fc.oneof(
      fc.integer({ min: 1, max: 1000 }).map(circle),
      fc
        .record({
          outer: fc.integer({ min: 4, max: 1000 }),
          gap: fc.integer({ min: 1, max: 3 }),
          sweep: fc.integer({ min: 1, max: 360 }),
          start: fc.integer({ min: -720, max: 720 }),
        })
        .map(({ outer, gap, sweep, start }) => ring(outer, outer - gap, sweep, start)),
    );
    fc.assert(
      fc.property(shapes, (shape) => {
        const diags = encodeDefineShape(shapeTag(shape), new BitWriter(), 0);
        expect(diags.filter((d) => d.code === 'OPEN_PATH')).toEqual([]);
      }),
      { numRuns: 300 },
    );
  });
});
