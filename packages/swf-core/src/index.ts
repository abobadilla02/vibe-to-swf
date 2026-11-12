// Public API surface for @vts/swf-core

// Types
export type {
  ColorTransform,
  CurvedEdgeRecord,
  DefineShapeTag,
  DefineSpriteTag,
  Diagnostic,
  EndTag,
  FillStyle,
  LineStyle,
  Matrix,
  PlaceObject2Tag,
  Rect,
  Rgb,
  Rgba,
  RemoveObject2Tag,
  SetBackgroundColorTag,
  ShapeRecord,
  ShowFrameTag,
  SpriteControlTag,
  StyleChangeRecord,
  StraightEdgeRecord,
  SwfMovie,
  SwfTag,
  Twips,
  WriteOptions,
  WriteResult,
} from './types.js';

// Bit-stream utilities
export { BitReader, BitWriter, minSignedBits, minUnsignedBits } from './bits.js';

// RNG
export { mulberry32 } from './rng.js';

// Records
export { encodeRect, decodeRect } from './records/rect.js';
export { encodeMatrix, decodeMatrix } from './records/matrix.js';
export { encodeCxFormWithAlpha, decodeCxFormWithAlpha } from './records/cxform.js';

// Tag encoders/decoders
export { encodeDefineShape, decodeDefineShape } from './tags/define-shape.js';
export { encodeDefineSprite, decodeDefineSprite } from './tags/define-sprite.js';
export {
  encodePlaceObject2,
  decodePlaceObject2,
} from './tags/place-object2.js';
export {
  encodeTagHeader,
  encodeLongTagHeader,
  patchTagLength,
  encodeShowFrame,
  encodeEnd,
  encodeRemoveObject2,
  encodeSetBackgroundColor,
  decodeSetBackgroundColor,
  decodeTagHeader,
} from './tags/control.js';

// Top-level writer
export { writeSWF } from './writer.js';
