import type { ShapeRecord } from '@vts/swf-core';
import type { Contour } from '../geometry/outline.js';
import { ptToTwips } from './quantize.js';

/**
 * Convert closed float-point contours into SWF SHAPERECORDs.
 *
 * Quantization order matters: every point is rounded to ABSOLUTE twips first,
 * and only then are relative edge deltas derived from the rounded values.
 * Rounding deltas individually would accumulate error and leave contours open.
 *
 * The final segment of every contour is forced to end exactly on the rounded
 * start point, so closure holds by construction.
 *
 * Contours all use fillStyle1 (the right side of travel); the style persists
 * across contours, so only the first record sets it.
 */
export function contoursToRecords(contours: Contour[]): ShapeRecord[] {
  const records: ShapeRecord[] = [];

  contours.forEach((contour, i) => {
    const sx = ptToTwips(contour.startX);
    const sy = ptToTwips(contour.startY);

    records.push(
      i === 0
        ? { type: 'styleChange', moveTo: { x: sx, y: sy }, fillStyle1: 1 }
        : { type: 'styleChange', moveTo: { x: sx, y: sy } },
    );

    let curX = sx;
    let curY = sy;

    contour.segs.forEach((seg, j) => {
      const last = j === contour.segs.length - 1;
      const ex = last ? sx : ptToTwips(seg.x);
      const ey = last ? sy : ptToTwips(seg.y);

      if (seg.kind === 'line') {
        const dx = ex - curX;
        const dy = ey - curY;
        if (dx !== 0 || dy !== 0) {
          records.push({ type: 'straightEdge', deltaX: dx, deltaY: dy });
        }
      } else {
        const qx = ptToTwips(seg.cx);
        const qy = ptToTwips(seg.cy);
        records.push({
          type: 'curvedEdge',
          controlDeltaX: qx - curX,
          controlDeltaY: qy - curY,
          // SWF: the anchor delta is relative to the control point.
          anchorDeltaX: ex - qx,
          anchorDeltaY: ey - qy,
        });
      }

      curX = ex;
      curY = ey;
    });
  });

  records.push({ type: 'end' });
  return records;
}
