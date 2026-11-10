import type {
  DefineShapeTag,
  DefineSpriteTag,
  FillStyle,
  Matrix,
  PlaceObject2Tag,
  ShapeRecord,
  ShowFrameTag,
  SpriteControlTag,
  SwfMovie,
  SwfTag,
} from '@vts/swf-core';
import type { LayerIR, ShapeEntry, ShapeLibrary } from '../ir.js';
import { ptToTwips } from './quantize.js';

/**
 * Assemble the SwfMovie from quantised LayerIR data and the shape library.
 * All coordinates in LayerIR are already in twips after the quantize pass.
 */
export function assembleMovie(
  layers: LayerIR[],
  shapeLib: ShapeLibrary,
  canvasWidthPt: number,
  canvasHeightPt: number,
  frameRate: number,
  swfVersion = 6,
): SwfMovie {
  const tags: SwfTag[] = [];

  // 1. Emit one DefineShape per unique shape in the library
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
  const wTwips = ptToTwips(entry.widthPt);
  const hTwips = ptToTwips(entry.heightPt);

  const fill: FillStyle = { type: 0x00, color: entry.fillRgba };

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

// ─── Sprite assembly ──────────────────────────────────────────────────────────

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

      const matrix: Matrix = { translateX: inst.x, translateY: inst.y };
      if (inst.scaleX !== 1 || inst.scaleY !== 1) {
        matrix.scaleX = inst.scaleX;
        matrix.scaleY = inst.scaleY;
      }

      const po2: PlaceObject2Tag = { tagType: 26, isMove, depth, matrix };

      if (!isMove) {
        po2.characterId = shapeEntry.characterId;
      }

      // Apply alpha via color transform when alpha < 1
      if (inst.alpha < 1) {
        po2.colorTransform = {
          multA: Math.round(inst.alpha * 256),
        };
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
