import type {
  DefineShapeTag,
  DefineSpriteTag,
  FillStyle,
  Matrix,
  PlaceObject2Tag,
  Rgb,
  ShapeRecord,
  ShowFrameTag,
  SpriteControlTag,
  SwfMovie,
  SwfTag,
} from '@vts/swf-core';
import {
  curvedShapeContours,
  curvedShapeHalfExtent,
  DEFAULT_CURVE_TOLERANCE_PT,
} from '../geometry/outline.js';
import type { InstanceSpec, LayerIR, ShapeEntry, ShapeLibrary } from '../ir.js';
import type { LineShape } from '../schema/types.js';
import { ptToTwips } from './quantize.js';
import { contoursToRecords } from './shape-records.js';

/**
 * Assemble the SwfMovie from quantised LayerIR data and the shape library.
 * Instance positions are already in twips after the quantize pass; shape
 * outlines are quantized here, once, from float points to absolute twips.
 */
export function assembleMovie(
  layers: LayerIR[],
  shapeLib: ShapeLibrary,
  canvasWidthPt: number,
  canvasHeightPt: number,
  frameRate: number,
  swfVersion = 6,
  background?: Rgb,
): SwfMovie {
  const tags: SwfTag[] = [];

  // The stage colour must come before the first ShowFrame; first of all is simplest.
  // Without it the stage is white in every player, so the file carries its own.
  if (background !== undefined) tags.push({ tagType: 9, color: background });

  // 1. Emit one DefineShape3 per unique shape in the library
  for (const [, entry] of shapeLib.entries) {
    tags.push(makeDefineShape(entry));
  }

  // 2. Emit one DefineSprite per layer
  for (const layer of layers) {
    tags.push(makeDefineSprite(layer));
  }

  // 3. Main timeline: place each sprite on its depth, then ShowFrame
  for (const layer of layers) {
    tags.push({
      tagType: 26,
      isMove: false,
      depth: layer.depthInMain,
      characterId: layer.spriteId,
    } as PlaceObject2Tag);
  }
  tags.push({ tagType: 1 } as ShowFrameTag);

  return {
    version: swfVersion,
    frameRate,
    frameSize: {
      xMin: 0,
      xMax: ptToTwips(canvasWidthPt),
      yMin: 0,
      yMax: ptToTwips(canvasHeightPt),
    },
    // The main timeline has exactly one ShowFrame; the animation frames live
    // inside each layer's DefineSprite, which loops on its own.
    frameCount: 1,
    tags,
  };
}

// ─── Shape assembly ──────────────────────────────────────────────────────────

function makeDefineShape(entry: ShapeEntry): DefineShapeTag {
  const fill: FillStyle = { type: 0x00, color: entry.fillRgba };
  const shape = entry.shape;

  if (shape.type === 'rect') {
    const wTwips = ptToTwips(shape.width);
    const hTwips = ptToTwips(shape.height);
    const records: ShapeRecord[] = [
      { type: 'styleChange', moveTo: { x: 0, y: 0 }, fillStyle1: 1 },
      { type: 'straightEdge', deltaX: wTwips, deltaY: 0 },
      { type: 'straightEdge', deltaX: 0, deltaY: hTwips },
      { type: 'straightEdge', deltaX: -wTwips, deltaY: 0 },
      { type: 'straightEdge', deltaX: 0, deltaY: -hTwips },
      { type: 'end' },
    ];
    return {
      tagType: 32,
      shapeId: entry.characterId,
      shapeBounds: { xMin: 0, xMax: wTwips, yMin: 0, yMax: hTwips },
      fillStyles: [fill],
      lineStyles: [],
      records,
    };
  }

  if (shape.type === 'line') {
    return makeDefineLine(entry, shape);
  }
  // circle / ring: centered on the origin
  const records = contoursToRecords(curvedShapeContours(shape, DEFAULT_CURVE_TOLERANCE_PT));
  const half = ptToTwips(curvedShapeHalfExtent(shape));
  return {
    tagType: 32,
    shapeId: entry.characterId,
    shapeBounds: { xMin: -half, xMax: half, yMin: -half, yMax: half },
    fillStyles: [fill],
    lineStyles: [],
    records,
  };
}

/**
 * A stroked line: one line style, no fill, one straight edge from the origin.
 *
 * The end point is quantized to absolute twips first and the edge delta taken from it, like
 * every other shape. The width is at least 1 twip so a thin stroke never becomes a zero-width
 * hairline by rounding. Bounds contain both endpoints expanded by half the stroke width,
 * rounded outward, because the stroke extends past its centre line.
 */
function makeDefineLine(entry: ShapeEntry, shape: LineShape): DefineShapeTag {
  const x2 = ptToTwips(shape.x2);
  const y2 = ptToTwips(shape.y2);
  const width = Math.max(1, ptToTwips(shape.width));
  const half = Math.ceil(width / 2);
  const records: ShapeRecord[] = [
    { type: 'styleChange', moveTo: { x: 0, y: 0 }, lineStyle: 1 },
    { type: 'straightEdge', deltaX: x2, deltaY: y2 },
    { type: 'end' },
  ];
  return {
    tagType: 32,
    shapeId: entry.characterId,
    shapeBounds: {
      xMin: Math.min(0, x2) - half,
      xMax: Math.max(0, x2) + half,
      yMin: Math.min(0, y2) - half,
      yMax: Math.max(0, y2) + half,
    },
    fillStyles: [],
    // For a line, the entry's colour is the stroke colour.
    lineStyles: [{ width, color: entry.fillRgba }],
    records,
  };
}

// ─── Sprite assembly ──────────────────────────────────────────────────────────

/**
 * Build the placement MATRIX for an instance (position already in twips).
 *
 * SWF maps x' = ScaleX*x + RotateSkew1*y + TX, y' = RotateSkew0*x + ScaleY*y + TY.
 * A clockwise-on-screen rotation by θ with scales (sx, sy) is therefore
 *   ScaleX = sx cosθ, RotateSkew0 = sx sinθ, RotateSkew1 = -sy sinθ, ScaleY = sy cosθ.
 */
export function instanceMatrix(inst: InstanceSpec): Matrix {
  const matrix: Matrix = { translateX: inst.x, translateY: inst.y };

  if (inst.rotation !== 0) {
    const theta = (inst.rotation * Math.PI) / 180;
    const cos = Math.cos(theta);
    const sin = Math.sin(theta);
    matrix.scaleX = inst.scaleX * cos;
    matrix.scaleY = inst.scaleY * cos;
    matrix.rotateSkew0 = inst.scaleX * sin;
    matrix.rotateSkew1 = -inst.scaleY * sin;
  } else if (inst.scaleX !== 1 || inst.scaleY !== 1) {
    matrix.scaleX = inst.scaleX;
    matrix.scaleY = inst.scaleY;
  }

  return matrix;
}

const clamp01 = (v: number): number => Math.min(1, Math.max(0, v));

function makeDefineSprite(layer: LayerIR): DefineSpriteTag {
  const { frames, shapeEntry, spriteId } = layer;
  const frameCount = frames.length;
  const innerTags: SpriteControlTag[] = [];

  for (let f = 0; f < frameCount; f++) {
    const frameInstances = frames[f]!;
    for (let e = 0; e < frameInstances.length; e++) {
      const inst = frameInstances[e]!;
      const depth = e + 1;
      const isMove = f > 0;

      const po2: PlaceObject2Tag = {
        tagType: 26,
        isMove,
        depth,
        matrix: instanceMatrix(inst),
      };

      if (!isMove) {
        po2.characterId = shapeEntry.characterId;
      }

      // A color transform persists on the display object until replaced. So we
      // must also emit one when alpha returns to 1, or the previous (<1) alpha
      // would stick.
      //
      // Opacity means 0..1. It is clamped here, where it becomes the alpha multiplier: a value of
      // 64 or more used to overflow the colour transform and draw the element fully transparent.
      const alpha = clamp01(inst.alpha);
      const prevAlpha = f > 0 ? clamp01(frames[f - 1]![e]?.alpha ?? 1) : 1;
      if (alpha < 1 || prevAlpha < 1) {
        po2.colorTransform = { multA: Math.round(alpha * 256) };
      }

      innerTags.push(po2);
    }

    innerTags.push({ tagType: 1 } as ShowFrameTag);
  }

  return {
    tagType: 39,
    spriteId,
    frameCount,
    tags: innerTags,
  };
}
