import { BitReader, BitWriter, minSignedBits, minUnsignedBits } from '../bits.js';
import { decodeRect, encodeRect } from '../records/rect.js';
import { encodeLongTagHeader, patchTagLength } from './control.js';
import type {
  CurvedEdgeRecord,
  DefineShapeTag,
  Diagnostic,
  FillStyle,
  LineStyle,
  ShapeRecord,
  StraightEdgeRecord,
  StyleChangeRecord,
} from '../types.js';

// ─── FILLSTYLE encoding ────────────────────────────────────────────────────

function encodeFillStyle(fill: FillStyle, w: BitWriter): void {
  w.writeUI8(fill.type);
  if (fill.type === 0x00) {
    // Solid fill — RGBA
    w.writeUI8(fill.color.r);
    w.writeUI8(fill.color.g);
    w.writeUI8(fill.color.b);
    w.writeUI8(fill.color.a);
  }
}

function decodeFillStyle(r: BitReader): FillStyle {
  const type = r.readUI8();
  if (type === 0x00) {
    const color = {
      r: r.readUI8(),
      g: r.readUI8(),
      b: r.readUI8(),
      a: r.readUI8(),
    };
    return { type: 0x00, color };
  }
  throw new Error(`Unsupported fill style type: 0x${type.toString(16)}`);
}

// ─── LINESTYLE encoding ────────────────────────────────────────────────────

function encodeLineStyle(ls: LineStyle, w: BitWriter): void {
  w.writeUI16LE(ls.width);
  w.writeUI8(ls.color.r);
  w.writeUI8(ls.color.g);
  w.writeUI8(ls.color.b);
  w.writeUI8(ls.color.a);
}

function decodeLineStyle(r: BitReader): LineStyle {
  const width = r.readUI16LE();
  const color = { r: r.readUI8(), g: r.readUI8(), b: r.readUI8(), a: r.readUI8() };
  return { width, color };
}

// ─── SHAPERECORD encoding ──────────────────────────────────────────────────

function encodeStyleChangeRecord(
  rec: StyleChangeRecord,
  w: BitWriter,
  numFillBits: number,
  numLineBits: number,
): void {
  // TypeFlag = 0
  w.writeUB(0, 1);

  const stateMoveTo = rec.moveTo !== undefined ? 1 : 0;
  const stateFillStyle0 = rec.fillStyle0 !== undefined ? 1 : 0;
  const stateFillStyle1 = rec.fillStyle1 !== undefined ? 1 : 0;
  const stateLineStyle = rec.lineStyle !== undefined ? 1 : 0;
  const stateNewStyles = rec.newStyles !== undefined ? 1 : 0;

  w.writeUB(stateNewStyles, 1);
  w.writeUB(stateLineStyle, 1);
  w.writeUB(stateFillStyle1, 1);
  w.writeUB(stateFillStyle0, 1);
  w.writeUB(stateMoveTo, 1);

  if (stateMoveTo) {
    const moveBits = minSignedBits([rec.moveTo!.x, rec.moveTo!.y]);
    w.writeUB(moveBits, 5);
    w.writeSB(rec.moveTo!.x, moveBits);
    w.writeSB(rec.moveTo!.y, moveBits);
  }
  if (stateFillStyle0) w.writeUB(rec.fillStyle0!, numFillBits);
  if (stateFillStyle1) w.writeUB(rec.fillStyle1!, numFillBits);
  if (stateLineStyle) w.writeUB(rec.lineStyle!, numLineBits);
  // stateNewStyles handling omitted for v1 (would require updating numFillBits/numLineBits)
}

function decodeStyleChangeRecord(
  r: BitReader,
  numFillBits: number,
  numLineBits: number,
): StyleChangeRecord {
  const stateNewStyles = r.readUB(1) === 1;
  const stateLineStyle = r.readUB(1) === 1;
  const stateFillStyle1 = r.readUB(1) === 1;
  const stateFillStyle0 = r.readUB(1) === 1;
  const stateMoveTo = r.readUB(1) === 1;

  const rec: StyleChangeRecord = { type: 'styleChange' };

  if (stateMoveTo) {
    const moveBits = r.readUB(5);
    rec.moveTo = { x: r.readSB(moveBits), y: r.readSB(moveBits) };
  }
  if (stateFillStyle0) rec.fillStyle0 = r.readUB(numFillBits);
  if (stateFillStyle1) rec.fillStyle1 = r.readUB(numFillBits);
  if (stateLineStyle) rec.lineStyle = r.readUB(numLineBits);
  if (stateNewStyles) {
    // Read new style arrays — simplified for v1
    const fillCount = r.readUI8();
    const fillStyles: FillStyle[] = [];
    for (let i = 0; i < fillCount; i++) fillStyles.push(decodeFillStyle(r));
    const lineCount = r.readUI8();
    const lineStyles: LineStyle[] = [];
    for (let i = 0; i < lineCount; i++) lineStyles.push(decodeLineStyle(r));
    rec.newStyles = { fillStyles, lineStyles };
  }

  return rec;
}

/**
 * Edge records store (bits - 2) in a 4-bit field, so deltas wider than 17 bits
 * (|delta| >= 65536 twips, about 3276pt) cannot be represented. Fail loudly
 * instead of silently truncating the field and corrupting the shape.
 */
function assertEdgeBits(numBitsActual: number): void {
  if (numBitsActual > 17) {
    throw new RangeError(
      `Edge delta needs ${numBitsActual} bits; the maximum is 17 (|delta| < 65536 twips)`,
    );
  }
}

function encodeStraightEdgeRecord(
  rec: StraightEdgeRecord,
  w: BitWriter,
): void {
  // TypeFlag = 1, StraightFlag = 1
  w.writeUB(1, 1);
  w.writeUB(1, 1);

  const numBitsActual = Math.max(
    2,
    minSignedBits([rec.deltaX, rec.deltaY]),
  );
  assertEdgeBits(numBitsActual);
  const numBits = numBitsActual - 2; // stored as (actual - 2)
  w.writeUB(numBits, 4);

  const generalLineFlag =
    rec.deltaX !== 0 && rec.deltaY !== 0 ? 1 : 0;
  w.writeUB(generalLineFlag, 1);

  if (generalLineFlag) {
    w.writeSB(rec.deltaX, numBitsActual);
    w.writeSB(rec.deltaY, numBitsActual);
  } else {
    const vertLineFlag = rec.deltaX === 0 ? 1 : 0;
    w.writeUB(vertLineFlag, 1);
    if (vertLineFlag) {
      w.writeSB(rec.deltaY, numBitsActual);
    } else {
      w.writeSB(rec.deltaX, numBitsActual);
    }
  }
}

function decodeStraightEdgeRecord(r: BitReader): StraightEdgeRecord {
  const numBits = r.readUB(4) + 2;
  const generalLineFlag = r.readUB(1) === 1;

  let deltaX = 0;
  let deltaY = 0;

  if (generalLineFlag) {
    deltaX = r.readSB(numBits);
    deltaY = r.readSB(numBits);
  } else {
    const vertLineFlag = r.readUB(1) === 1;
    if (vertLineFlag) {
      deltaY = r.readSB(numBits);
    } else {
      deltaX = r.readSB(numBits);
    }
  }

  return { type: 'straightEdge', deltaX, deltaY };
}

function encodeCurvedEdgeRecord(
  rec: CurvedEdgeRecord,
  w: BitWriter,
): void {
  // TypeFlag = 1, StraightFlag = 0
  w.writeUB(1, 1);
  w.writeUB(0, 1);

  const numBitsActual = Math.max(
    2,
    minSignedBits([
      rec.controlDeltaX,
      rec.controlDeltaY,
      rec.anchorDeltaX,
      rec.anchorDeltaY,
    ]),
  );
  assertEdgeBits(numBitsActual);
  const numBits = numBitsActual - 2;
  w.writeUB(numBits, 4);
  w.writeSB(rec.controlDeltaX, numBitsActual);
  w.writeSB(rec.controlDeltaY, numBitsActual);
  w.writeSB(rec.anchorDeltaX, numBitsActual);
  w.writeSB(rec.anchorDeltaY, numBitsActual);
}

function decodeCurvedEdgeRecord(r: BitReader): CurvedEdgeRecord {
  const numBits = r.readUB(4) + 2;
  return {
    type: 'curvedEdge',
    controlDeltaX: r.readSB(numBits),
    controlDeltaY: r.readSB(numBits),
    anchorDeltaX: r.readSB(numBits),
    anchorDeltaY: r.readSB(numBits),
  };
}

// ─── Open path validation ──────────────────────────────────────────────────

function validateClosedPaths(
  records: ShapeRecord[],
  tagIndex: number,
): Diagnostic[] {
  const diags: Diagnostic[] = [];
  let curX = 0;
  let curY = 0;
  let startX = 0;
  let startY = 0;
  let inPath = false;
  // An open path only matters when something would be filled: a stroke-only path (a line)
  // is open by design. Style indices persist until changed, as in the format itself.
  let fill0 = 0;
  let fill1 = 0;
  const filled = (): boolean => fill0 > 0 || fill1 > 0;

  for (const rec of records) {
    if (rec.type === 'styleChange') {
      if (rec.fillStyle0 !== undefined) fill0 = rec.fillStyle0;
      if (rec.fillStyle1 !== undefined) fill1 = rec.fillStyle1;
    }
    if (rec.type === 'styleChange' && rec.moveTo !== undefined) {
      if (inPath && filled() && (curX !== startX || curY !== startY)) {
        diags.push({
          severity: 'warning',
          code: 'OPEN_PATH',
          message: `Shape path is not closed (ends at (${curX},${curY}), started at (${startX},${startY}))`,
          path: `/tags/${tagIndex}`,
        });
      }
      // MoveTo is ABSOLUTE (relative to the shape origin), not a delta.
      curX = rec.moveTo.x;
      curY = rec.moveTo.y;
      startX = curX;
      startY = curY;
      inPath = true;
    } else if (rec.type === 'straightEdge') {
      curX += rec.deltaX;
      curY += rec.deltaY;
    } else if (rec.type === 'curvedEdge') {
      // The anchor delta is relative to the CONTROL point, which is itself
      // relative to the current position.
      curX += rec.controlDeltaX + rec.anchorDeltaX;
      curY += rec.controlDeltaY + rec.anchorDeltaY;
    } else if (rec.type === 'end') {
      if (inPath && filled() && (curX !== startX || curY !== startY)) {
        diags.push({
          severity: 'warning',
          code: 'OPEN_PATH',
          message: `Shape path is not closed (ends at (${curX},${curY}), started at (${startX},${startY}))`,
          path: `/tags/${tagIndex}`,
        });
      }
      inPath = false;
    }
  }

  return diags;
}

// ─── DefineShape encode / decode ───────────────────────────────────────────

/**
 * Encode a DefineShape tag (tag type 2) into w.
 * Uses long-form tag header with backpatching.
 * Returns any diagnostics generated (open-path warnings, etc.).
 */
export function encodeDefineShape(
  tag: DefineShapeTag,
  w: BitWriter,
  tagIndex = 0,
): Diagnostic[] {
  const lengthOffset = encodeLongTagHeader(32, w);
  const payloadStart = w.currentOffset;

  // ShapeID
  w.writeUI16LE(tag.shapeId);

  // ShapeBounds RECT
  encodeRect(tag.shapeBounds, w);

  // FILLSTYLEARRAY
  w.writeUI8(tag.fillStyles.length);
  for (const fill of tag.fillStyles) {
    encodeFillStyle(fill, w);
  }

  // LINESTYLEARRAY
  w.writeUI8(tag.lineStyles.length);
  for (const ls of tag.lineStyles) {
    encodeLineStyle(ls, w);
  }

  // A style index larger than its style count cannot be represented: the field is only as wide as
  // the count needs, so the value would be silently truncated. Refuse, like an oversized edge delta.
  // (Records that bring new style arrays change the counts; this encoder does not emit those.)
  if (!tag.records.some((r) => r.type === 'styleChange' && r.newStyles !== undefined)) {
    for (const rec of tag.records) {
      if (rec.type !== 'styleChange') continue;
      const checks: Array<[string, number | undefined, number]> = [
        ['fillStyle0', rec.fillStyle0, tag.fillStyles.length],
        ['fillStyle1', rec.fillStyle1, tag.fillStyles.length],
        ['lineStyle', rec.lineStyle, tag.lineStyles.length],
      ];
      for (const [name, index, count] of checks) {
        if (index !== undefined && index > count) {
          throw new RangeError(`${name} index ${index} but the shape has only ${count} such style(s)`);
        }
      }
    }
  }

  // NumFillBits and NumLineBits (4 bits each, packed into one byte)
  const numFillBits = minUnsignedBits([tag.fillStyles.length]);
  const numLineBits = minUnsignedBits([tag.lineStyles.length]);
  w.writeUB(numFillBits, 4);
  w.writeUB(numLineBits, 4);
  // After writing 8 bits the stream is byte-aligned.

  // SHAPERECORDS
  for (const rec of tag.records) {
    if (rec.type === 'styleChange') {
      encodeStyleChangeRecord(rec, w, numFillBits, numLineBits);
    } else if (rec.type === 'straightEdge') {
      encodeStraightEdgeRecord(rec, w);
    } else if (rec.type === 'curvedEdge') {
      encodeCurvedEdgeRecord(rec, w);
    } else {
      // EndShapeRecord: 6 zero bits
      w.writeUB(0, 6);
      w.alignByte();
    }
  }

  // Patch payload length
  const payloadLength = w.currentOffset - payloadStart;
  patchTagLength(w, lengthOffset, payloadLength);

  // Validate closed paths
  return validateClosedPaths(tag.records, tagIndex);
}

/**
 * Decode a DefineShape tag payload.
 * r is positioned at the start of the payload (after the tag header).
 */
export function decodeDefineShape(
  r: BitReader,
  _payloadLength: number,
): DefineShapeTag {
  const shapeId = r.readUI16LE();
  const shapeBounds = decodeRect(r);

  // FILLSTYLEARRAY
  const fillCount = r.readUI8();
  const fillStyles: FillStyle[] = [];
  for (let i = 0; i < fillCount; i++) {
    fillStyles.push(decodeFillStyle(r));
  }

  // LINESTYLEARRAY
  const lineCount = r.readUI8();
  const lineStyles: LineStyle[] = [];
  for (let i = 0; i < lineCount; i++) {
    lineStyles.push(decodeLineStyle(r));
  }

  // NumFillBits and NumLineBits
  const numFillBits = r.readUB(4);
  const numLineBits = r.readUB(4);
  // After 8 bits the stream is byte-aligned.

  // SHAPERECORDS
  const records: ShapeRecord[] = [];
  for (;;) {
    const typeFlag = r.readUB(1);
    if (typeFlag === 0) {
      // Could be StyleChangeRecord or EndShapeRecord
      // Read 5 more flags
      const stateNewStyles = r.readUB(1);
      const stateLineStyle = r.readUB(1);
      const stateFillStyle1 = r.readUB(1);
      const stateFillStyle0 = r.readUB(1);
      const stateMoveTo = r.readUB(1);

      if (
        stateNewStyles === 0 &&
        stateLineStyle === 0 &&
        stateFillStyle1 === 0 &&
        stateFillStyle0 === 0 &&
        stateMoveTo === 0
      ) {
        // EndShapeRecord (all 6 bits were 0 including the typeFlag)
        r.alignByte();
        records.push({ type: 'end' });
        break;
      }

      // StyleChangeRecord — reconstruct from the already-read flags
      const rec: StyleChangeRecord = { type: 'styleChange' };

      if (stateMoveTo) {
        const moveBits = r.readUB(5);
        rec.moveTo = { x: r.readSB(moveBits), y: r.readSB(moveBits) };
      }
      if (stateFillStyle0) rec.fillStyle0 = r.readUB(numFillBits);
      if (stateFillStyle1) rec.fillStyle1 = r.readUB(numFillBits);
      if (stateLineStyle) rec.lineStyle = r.readUB(numLineBits);
      if (stateNewStyles) {
        const fCount = r.readUI8();
        const fs: FillStyle[] = [];
        for (let i = 0; i < fCount; i++) fs.push(decodeFillStyle(r));
        const lCount = r.readUI8();
        const ls: LineStyle[] = [];
        for (let i = 0; i < lCount; i++) ls.push(decodeLineStyle(r));
        rec.newStyles = { fillStyles: fs, lineStyles: ls };
      }

      records.push(rec);
    } else {
      // Edge record
      const straightFlag = r.readUB(1);
      if (straightFlag === 1) {
        records.push(decodeStraightEdgeRecord(r));
      } else {
        records.push(decodeCurvedEdgeRecord(r));
      }
    }
  }

  return { tagType: 32, shapeId, shapeBounds, fillStyles, lineStyles, records };
}
