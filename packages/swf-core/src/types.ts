/**
 * Core value types for the SWF binary codec.
 * All coordinates are in twips (1/20th of a point).
 */

/** Integer twip coordinate. 1 twip = 1/20th of a point. */
export type Twips = number;

/** SWF RECT record — bounding box in twips. */
export interface Rect {
  xMin: Twips;
  xMax: Twips;
  yMin: Twips;
  yMax: Twips;
}

/**
 * SWF MATRIX record.
 * Scale and rotate are floats (stored as 16.16 fixed-point).
 * Translate is in twips.
 * Omit scaleX/scaleY to get identity scale (1.0).
 * Omit rotateSkew0/rotateSkew1 to get identity rotation (0.0).
 */
export interface Matrix {
  scaleX?: number;
  scaleY?: number;
  rotateSkew0?: number;
  rotateSkew1?: number;
  translateX: Twips;
  translateY: Twips;
}

/** RGBA color — used in fill styles and CXFORM add terms. */
export interface Rgba {
  r: number; // 0–255
  g: number;
  b: number;
  a: number; // 0–255, 255 = fully opaque
}

/** RGB color — used in line styles for DefineShape. */
export interface Rgb {
  r: number;
  g: number;
  b: number;
}

/** Solid fill style (type 0x00). Extend for gradients/bitmaps later. */
export type FillStyle = { type: 0x00; color: Rgba };

/** Line style: stroke width in twips + RGB color. */
export interface LineStyle {
  width: Twips;
  color: Rgba; // DefineShape3 line styles carry alpha
}

/** Color transform with alpha (CXFORMWITHALPHA). */
export interface ColorTransform {
  multR?: number;
  multG?: number;
  multB?: number;
  multA?: number;
  addR?: number;
  addG?: number;
  addB?: number;
  addA?: number;
}

// ─── Shape records ─────────────────────────────────────────────────────────

export type StyleChangeRecord = {
  type: 'styleChange';
  moveTo?: { x: Twips; y: Twips };
  fillStyle0?: number; // 1-based index; 0 = none
  fillStyle1?: number;
  lineStyle?: number;
  newStyles?: { fillStyles: FillStyle[]; lineStyles: LineStyle[] };
};

export type StraightEdgeRecord = {
  type: 'straightEdge';
  deltaX: Twips;
  deltaY: Twips;
};

export type CurvedEdgeRecord = {
  type: 'curvedEdge';
  controlDeltaX: Twips;
  controlDeltaY: Twips;
  anchorDeltaX: Twips;
  anchorDeltaY: Twips;
};

export type EndShapeRecord = { type: 'end' };

export type ShapeRecord =
  | StyleChangeRecord
  | StraightEdgeRecord
  | CurvedEdgeRecord
  | EndShapeRecord;

// ─── Tags ──────────────────────────────────────────────────────────────────

export type DefineShapeTag = {
  tagType: 32;
  shapeId: number;
  shapeBounds: Rect;
  fillStyles: FillStyle[];
  lineStyles: LineStyle[];
  records: ShapeRecord[];
};

/** Stage colour (tag 9). Opaque RGB: SWF has no alpha here. At most one, before the first ShowFrame. */
export type SetBackgroundColorTag = { tagType: 9; color: Rgb };

export type ShowFrameTag = { tagType: 1 };
export type EndTag = { tagType: 0 };
export type RemoveObject2Tag = { tagType: 28; depth: number };

export type PlaceObject2Tag = {
  tagType: 26;
  isMove: boolean;
  depth: number;
  characterId?: number;
  matrix?: Matrix;
  colorTransform?: ColorTransform;
  ratio?: number;
  name?: string;
  clipDepth?: number;
};

export type SpriteControlTag =
  | PlaceObject2Tag
  | RemoveObject2Tag
  | ShowFrameTag
  | EndTag;

export type DefineSpriteTag = {
  tagType: 39;
  spriteId: number;
  frameCount: number;
  tags: SpriteControlTag[];
};

export type SwfTag =
  | DefineShapeTag
  | DefineSpriteTag
  | PlaceObject2Tag
  | RemoveObject2Tag
  | SetBackgroundColorTag
  | ShowFrameTag
  | EndTag;

// ─── Movie / options / result ───────────────────────────────────────────────

export interface SwfMovie {
  version: number;
  frameRate: number; // fps — encoded as 8.8 fixed-point UI16
  frameSize: Rect;
  frameCount: number;
  tags: SwfTag[];
}

export interface WriteOptions {
  format: 'fws' | 'cws';
}

export interface Diagnostic {
  severity: 'error' | 'warning';
  code: string;
  message: string;
  path: string; // JSON Pointer
}

export interface WriteResult {
  bytes: Uint8Array | null;
  diagnostics: Diagnostic[];
}
