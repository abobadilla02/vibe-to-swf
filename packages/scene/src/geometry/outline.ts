/**
 * Vector outlines for circle and ring shapes, in float points.
 *
 * SWF has only quadratic Béziers, so arcs are approximated by quadratic
 * segments whose control point is the intersection of the end tangents.
 * The segment count is chosen so the radial error stays within a tolerance.
 *
 * Winding: angles increase clockwise on screen (y points down). SWF fills the
 * RIGHT side of a path (fillStyle1), so:
 *   - outer contours run with INCREASING angle  (material on the right)
 *   - inner contours (holes) run with DECREASING angle (material still on the right)
 */

import type { CircleShape, RingShape, ShapeSpec } from '../schema/types.js';

/** Default curve error budget: 0.5pt = 10 twips (see steering swf-format-notes). */
export const DEFAULT_CURVE_TOLERANCE_PT = 0.5;

export type PathSeg =
  | { kind: 'line'; x: number; y: number }
  | { kind: 'quad'; cx: number; cy: number; x: number; y: number };

/** A closed contour: starts at (startX, startY) and ends back there. */
export interface Contour {
  startX: number;
  startY: number;
  segs: PathSeg[];
}

const MAX_SEGMENTS = 512;

/**
 * Maximum radial deviation of a quadratic arc approximation spanning
 * `sweep` radians on a circle of `radius`. For half-angle h the curve midpoint
 * sits at r * (cos h + 1/cos h) / 2, so the error is r (1 - cos h)^2 / (2 cos h).
 */
export function arcError(radius: number, sweep: number): number {
  const c = Math.cos(Math.abs(sweep) / 2);
  return (radius * (1 - c) * (1 - c)) / (2 * c);
}

/** Smallest segment count (each at most 90 degrees) meeting the tolerance. */
export function arcSegmentCount(radius: number, sweep: number, tolerancePt: number): number {
  const abs = Math.abs(sweep);
  let n = Math.max(1, Math.ceil(abs / (Math.PI / 2)));
  while (n < MAX_SEGMENTS && arcError(radius, abs / n) > tolerancePt) n++;
  return n;
}

/** Quadratic segments approximating an arc from angle a0 to a1 (radians, either direction). */
function arcSegs(r: number, a0: number, a1: number, tolerancePt: number): PathSeg[] {
  const n = arcSegmentCount(r, a1 - a0, tolerancePt);
  const step = (a1 - a0) / n;
  const k = r / Math.cos(step / 2); // control point radius
  const segs: PathSeg[] = [];
  for (let i = 0; i < n; i++) {
    const mid = a0 + (i + 0.5) * step;
    const end = a0 + (i + 1) * step;
    segs.push({
      kind: 'quad',
      cx: k * Math.cos(mid),
      cy: k * Math.sin(mid),
      x: r * Math.cos(end),
      y: r * Math.sin(end),
    });
  }
  return segs;
}

function circleContour(r: number, clockwise: boolean, tolerancePt: number): Contour {
  const a1 = clockwise ? Math.PI * 2 : -Math.PI * 2;
  return { startX: r, startY: 0, segs: arcSegs(r, 0, a1, tolerancePt) };
}

function ringContours(shape: RingShape, tolerancePt: number): Contour[] {
  const outer = shape.outerRadius;
  const inner = shape.innerRadius;
  const sweepDeg = shape.sweep ?? 360;

  if (sweepDeg >= 360) {
    return [circleContour(outer, true, tolerancePt), circleContour(inner, false, tolerancePt)];
  }

  const a0 = ((shape.startAngle ?? 0) * Math.PI) / 180;
  const a1 = a0 + (sweepDeg * Math.PI) / 180;
  const startX = outer * Math.cos(a0);
  const startY = outer * Math.sin(a0);

  // Annular sector: outer arc forward, radial edge in, inner arc back, radial edge out.
  const segs: PathSeg[] = [
    ...arcSegs(outer, a0, a1, tolerancePt),
    { kind: 'line', x: inner * Math.cos(a1), y: inner * Math.sin(a1) },
    ...arcSegs(inner, a1, a0, tolerancePt),
    { kind: 'line', x: startX, y: startY },
  ];
  return [{ startX, startY, segs }];
}

/** Closed contours for a circle or ring, centered on the origin. */
export function curvedShapeContours(
  shape: CircleShape | RingShape,
  tolerancePt = DEFAULT_CURVE_TOLERANCE_PT,
): Contour[] {
  return shape.type === 'circle'
    ? [circleContour(shape.radius, true, tolerancePt)]
    : ringContours(shape, tolerancePt);
}

/** Half-extent of a shape's bounding box about its origin, for circle/ring. */
export function curvedShapeHalfExtent(shape: CircleShape | RingShape): number {
  return shape.type === 'circle' ? shape.radius : shape.outerRadius;
}

export function isCurvedShape(shape: ShapeSpec): shape is CircleShape | RingShape {
  return shape.type === 'circle' || shape.type === 'ring';
}
