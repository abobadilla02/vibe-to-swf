import { describe, expect, it } from 'vitest';
import { BitReader, BitWriter } from '../src/bits.js';
import { decodeDefineShape, encodeDefineShape } from '../src/tags/define-shape.js';
import { decodeDefineSprite, encodeDefineSprite } from '../src/tags/define-sprite.js';
import {
  decodeTagHeader,
  encodeEnd,
  encodeLongTagHeader,
  encodeRemoveObject2,
  encodeShowFrame,
  encodeTagHeader,
  patchTagLength,
} from '../src/tags/control.js';
import {
  decodePlaceObject2,
  encodePlaceObject2,
} from '../src/tags/place-object2.js';
import type {
  DefineShapeTag,
  DefineSpriteTag,
  PlaceObject2Tag,
  SpriteControlTag,
} from '../src/types.js';

// ─── Control tags ───────────────────────────────────────────────────────────

describe('encodeShowFrame', () => {
  it('produces exactly [0x40, 0x00]', () => {
    const w = new BitWriter();
    encodeShowFrame(w);
    expect(Array.from(w.getBytes())).toEqual([0x40, 0x00]);
  });
});

describe('encodeEnd', () => {
  it('produces exactly [0x00, 0x00]', () => {
    const w = new BitWriter();
    encodeEnd(w);
    expect(Array.from(w.getBytes())).toEqual([0x00, 0x00]);
  });
});

describe('encodeTagHeader', () => {
  it('short form: tagType=1, length=0 → [0x40, 0x00]', () => {
    const w = new BitWriter();
    encodeTagHeader(1, 0, w);
    expect(Array.from(w.getBytes())).toEqual([0x40, 0x00]);
  });

  it('long form: tagType=2, length=100 produces correct bytes', () => {
    // (2 << 6) | 0x3F = 128 | 63 = 191 = 0xBF
    const w = new BitWriter();
    encodeTagHeader(2, 100, w); // tag 2 is always long-form
    // UI16LE(0xBF) = [0xBF, 0x00]; SI32LE(100) = [0x64, 0x00, 0x00, 0x00]
    expect(Array.from(w.getBytes())).toEqual([0xbf, 0x00, 0x64, 0x00, 0x00, 0x00]);
  });

  it('long form: forced for payload ≥ 63 bytes', () => {
    const w = new BitWriter();
    encodeTagHeader(5, 63, w); // payload = 63, should be long form
    const r = new BitReader(w.getBytes());
    const { tagType, payloadLength } = decodeTagHeader(r);
    expect(tagType).toBe(5);
    expect(payloadLength).toBe(63);
  });
});

describe('decodeTagHeader', () => {
  it('round-trips short form', () => {
    const w = new BitWriter();
    encodeTagHeader(1, 0, w);
    const r = new BitReader(w.getBytes());
    const { tagType, payloadLength } = decodeTagHeader(r);
    expect(tagType).toBe(1);
    expect(payloadLength).toBe(0);
  });

  it('round-trips long form', () => {
    const w = new BitWriter();
    encodeTagHeader(2, 100, w);
    const r = new BitReader(w.getBytes());
    const { tagType, payloadLength } = decodeTagHeader(r);
    expect(tagType).toBe(2);
    expect(payloadLength).toBe(100);
  });

  it('backpatch test: long header placeholder → patch → read correct length', () => {
    const w = new BitWriter();
    const lengthOffset = encodeLongTagHeader(2, w);
    const payloadStart = w.currentOffset;
    // Write 200 bytes of fake payload
    for (let i = 0; i < 200; i++) w.writeUI8(i & 0xff);
    const payloadLen = w.currentOffset - payloadStart;
    patchTagLength(w, lengthOffset, payloadLen);

    const r = new BitReader(w.getBytes());
    const { tagType, payloadLength } = decodeTagHeader(r);
    expect(tagType).toBe(2);
    expect(payloadLength).toBe(200);
  });
});

describe('encodeRemoveObject2', () => {
  it('produces correct bytes for depth=5', () => {
    const w = new BitWriter();
    encodeRemoveObject2(5, w);
    const r = new BitReader(w.getBytes());
    const { tagType, payloadLength } = decodeTagHeader(r);
    expect(tagType).toBe(28);
    expect(payloadLength).toBe(2);
    expect(r.readUI16LE()).toBe(5);
  });
});

// ─── PlaceObject2 ────────────────────────────────────────────────────────────

describe('encodePlaceObject2 / decodePlaceObject2', () => {
  function roundtrip(tag: PlaceObject2Tag): PlaceObject2Tag {
    const w = new BitWriter();
    encodePlaceObject2(tag, w);
    const r = new BitReader(w.getBytes());
    const { tagType, payloadLength } = decodeTagHeader(r);
    expect(tagType).toBe(26);
    return decodePlaceObject2(r, payloadLength);
  }

  it('minimal place-new produces correct flag byte', () => {
    const w = new BitWriter();
    const tag: PlaceObject2Tag = {
      tagType: 26,
      isMove: false,
      depth: 1,
      characterId: 1,
    };
    encodePlaceObject2(tag, w);
    const bytes = Array.from(w.getBytes());
    // Short tag header: (26 << 6) | payloadLen = ...
    // flagByte should be 0x02 (HasCharacter=1, IsMove=0)
    const r = new BitReader(w.getBytes());
    const { tagType } = decodeTagHeader(r);
    expect(tagType).toBe(26);
    const flagByte = r.readUI8();
    expect(flagByte).toBe(0x02); // HasCharacter=1, IsMove=0
    expect(r.readUI16LE()).toBe(1); // depth
    expect(r.readUI16LE()).toBe(1); // characterId
  });

  it('round-trips minimal place-new', () => {
    const tag: PlaceObject2Tag = {
      tagType: 26,
      isMove: false,
      depth: 1,
      characterId: 42,
    };
    expect(roundtrip(tag)).toEqual(tag);
  });

  it('round-trips move (isMove=true, no characterId, with matrix)', () => {
    const tag: PlaceObject2Tag = {
      tagType: 26,
      isMove: true,
      depth: 3,
      matrix: { translateX: 100, translateY: 200 },
    };
    const result = roundtrip(tag);
    expect(result.isMove).toBe(true);
    expect(result.depth).toBe(3);
    expect(result.characterId).toBeUndefined();
    expect(result.matrix?.translateX).toBe(100);
    expect(result.matrix?.translateY).toBe(200);
  });

  it('round-trips all optional fields', () => {
    const tag: PlaceObject2Tag = {
      tagType: 26,
      isMove: false,
      depth: 2,
      characterId: 10,
      matrix: { translateX: 50, translateY: 60 },
      ratio: 32768,
      name: 'mySprite',
      clipDepth: 5,
    };
    const result = roundtrip(tag);
    expect(result.depth).toBe(2);
    expect(result.characterId).toBe(10);
    expect(result.ratio).toBe(32768);
    expect(result.name).toBe('mySprite');
    expect(result.clipDepth).toBe(5);
  });
});

// ─── DefineShape ─────────────────────────────────────────────────────────────

describe('encodeDefineShape / decodeDefineShape', () => {
  const greenSquare: DefineShapeTag = {
    tagType: 32,
    shapeId: 1,
    shapeBounds: { xMin: 0, xMax: 200, yMin: 0, yMax: 200 },
    fillStyles: [{ type: 0x00, color: { r: 0, g: 255, b: 0, a: 255 } }],
    lineStyles: [],
    records: [
      { type: 'styleChange', moveTo: { x: 0, y: 0 }, fillStyle1: 1 },
      { type: 'straightEdge', deltaX: 200, deltaY: 0 },
      { type: 'straightEdge', deltaX: 0, deltaY: 200 },
      { type: 'straightEdge', deltaX: -200, deltaY: 0 },
      { type: 'straightEdge', deltaX: 0, deltaY: -200 },
      { type: 'end' },
    ],
  };

  function roundtrip(tag: DefineShapeTag): DefineShapeTag {
    const w = new BitWriter();
    encodeDefineShape(tag, w, 0);
    const r = new BitReader(w.getBytes());
    const { tagType, payloadLength } = decodeTagHeader(r);
    expect(tagType).toBe(32);
    return decodeDefineShape(r, payloadLength);
  }

  it('green square round-trips without diagnostics', () => {
    const w = new BitWriter();
    const diags = encodeDefineShape(greenSquare, w, 0);
    expect(diags.filter((d) => d.severity === 'error')).toHaveLength(0);
    expect(diags.filter((d) => d.code === 'OPEN_PATH')).toHaveLength(0);
  });

  it('green square decode equals original', () => {
    const result = roundtrip(greenSquare);
    expect(result.shapeId).toBe(1);
    expect(result.fillStyles).toHaveLength(1);
    expect(result.fillStyles[0]!.color).toEqual({ r: 0, g: 255, b: 0, a: 255 });
    expect(result.records).toHaveLength(greenSquare.records.length);
  });

  it('open path produces a warning diagnostic', () => {
    const open: DefineShapeTag = {
      tagType: 32,
      shapeId: 2,
      shapeBounds: { xMin: 0, xMax: 100, yMin: 0, yMax: 100 },
      fillStyles: [{ type: 0x00, color: { r: 255, g: 0, b: 0, a: 255 } }],
      lineStyles: [],
      records: [
        { type: 'styleChange', moveTo: { x: 0, y: 0 }, fillStyle1: 1 },
        { type: 'straightEdge', deltaX: 100, deltaY: 0 },
        // Missing closing edges — open path
        { type: 'end' },
      ],
    };
    const w = new BitWriter();
    const diags = encodeDefineShape(open, w, 0);
    expect(diags.some((d) => d.code === 'OPEN_PATH')).toBe(true);
  });

  describe('stroke-only shapes (scene-keyframes REQ-KEY-003)', () => {
    const stroke: DefineShapeTag = {
      tagType: 32,
      shapeId: 7,
      shapeBounds: { xMin: -30, xMax: 130, yMin: -30, yMax: 430 },
      fillStyles: [],
      lineStyles: [{ width: 60, color: { r: 10, g: 20, b: 30, a: 200 } }],
      records: [
        { type: 'styleChange', moveTo: { x: 0, y: 0 }, lineStyle: 1 },
        { type: 'straightEdge', deltaX: 100, deltaY: 400 },
        { type: 'end' },
      ],
    };

    it('an open path with no fill is not reported as open', () => {
      const diags = encodeDefineShape(stroke, new BitWriter(), 0);
      expect(diags).toEqual([]);
    });

    it('an open path that has a fill still is', () => {
      const filledOpen: DefineShapeTag = {
        ...stroke,
        fillStyles: [{ type: 0x00, color: { r: 0, g: 0, b: 0, a: 255 } }],
        records: [
          { type: 'styleChange', moveTo: { x: 0, y: 0 }, lineStyle: 1, fillStyle1: 1 },
          { type: 'straightEdge', deltaX: 100, deltaY: 400 },
          { type: 'end' },
        ],
      };
      expect(encodeDefineShape(filledOpen, new BitWriter(), 0).some((d) => d.code === 'OPEN_PATH')).toBe(true);
    });

    it('a fill that was switched off before the path ends does not warn, one still active does', () => {
      const switchedOff: DefineShapeTag = {
        ...stroke,
        records: [
          { type: 'styleChange', moveTo: { x: 0, y: 0 }, fillStyle1: 0, lineStyle: 1 },
          { type: 'straightEdge', deltaX: 5, deltaY: 5 },
          { type: 'end' },
        ],
      };
      expect(encodeDefineShape(switchedOff, new BitWriter(), 0)).toEqual([]);
    });

    it('refuses a style index larger than the number of styles instead of truncating it', () => {
      const badLine: DefineShapeTag = {
        ...stroke,
        records: [{ type: 'styleChange', moveTo: { x: 0, y: 0 }, lineStyle: 2 }, { type: 'end' }],
      };
      expect(() => encodeDefineShape(badLine, new BitWriter(), 0)).toThrow(/lineStyle index 2/);
      const badFill: DefineShapeTag = {
        ...stroke,
        records: [{ type: 'styleChange', moveTo: { x: 0, y: 0 }, fillStyle1: 1 }, { type: 'end' }],
      };
      expect(() => encodeDefineShape(badFill, new BitWriter(), 0)).toThrow(/fillStyle1 index 1/);
    });

    it('round-trips the line style (width, RGBA) and the style index', () => {
      const w = new BitWriter();
      encodeDefineShape(stroke, w, 0);
      const r = new BitReader(w.getBytes());
      const { payloadLength } = decodeTagHeader(r);
      const back = decodeDefineShape(r, payloadLength);
      expect(back.lineStyles).toEqual(stroke.lineStyles);
      expect(back.fillStyles).toEqual([]);
      expect(back.records).toEqual(stroke.records);
    });
  });

  it('round-trips a shape with a curved edge', () => {
    const curvedShape: DefineShapeTag = {
      tagType: 32,
      shapeId: 3,
      shapeBounds: { xMin: 0, xMax: 100, yMin: 0, yMax: 100 },
      fillStyles: [{ type: 0x00, color: { r: 0, g: 0, b: 255, a: 255 } }],
      lineStyles: [],
      records: [
        { type: 'styleChange', moveTo: { x: 0, y: 50 }, fillStyle1: 1 },
        {
          type: 'curvedEdge',
          controlDeltaX: 50,
          controlDeltaY: -50,
          anchorDeltaX: 50,
          anchorDeltaY: 50,
        },
        {
          type: 'curvedEdge',
          controlDeltaX: -50,
          controlDeltaY: 50,
          anchorDeltaX: -50,
          anchorDeltaY: -50,
        },
        { type: 'end' },
      ],
    };
    const result = roundtrip(curvedShape);
    expect(result.records[1]!.type).toBe('curvedEdge');
  });
});

// ─── DefineSprite ─────────────────────────────────────────────────────────────

describe('encodeDefineSprite / decodeDefineSprite', () => {
  function roundtrip(tag: DefineSpriteTag): DefineSpriteTag {
    const w = new BitWriter();
    encodeDefineSprite(tag, w, 0);
    const r = new BitReader(w.getBytes());
    const { tagType, payloadLength } = decodeTagHeader(r);
    expect(tagType).toBe(39);
    return decodeDefineSprite(r, payloadLength);
  }

  it('3-frame sprite round-trips correctly', () => {
    const frames: SpriteControlTag[] = [];
    for (let f = 0; f < 3; f++) {
      frames.push({
        tagType: 26,
        isMove: f > 0,
        depth: 1,
        ...(f === 0 ? { characterId: 1 } : {}),
        matrix: { translateX: 0, translateY: f * 40 },
      } as SpriteControlTag);
      frames.push({ tagType: 1 });
    }

    const sprite: DefineSpriteTag = {
      tagType: 39,
      spriteId: 2,
      frameCount: 3,
      tags: frames,
    };

    const result = roundtrip(sprite);
    expect(result.spriteId).toBe(2);
    expect(result.frameCount).toBe(3);
    // Inner stream includes End tag appended by encoder
    const endTags = result.tags.filter((t) => t.tagType === 0);
    expect(endTags.length).toBeGreaterThan(0);
  });

  it('sprite with definition tag produces error diagnostic', () => {
    const sprite: DefineSpriteTag = {
      tagType: 39,
      spriteId: 5,
      frameCount: 1,
      tags: [
        // DefineShape inside sprite — illegal
        { tagType: 2 } as unknown as SpriteControlTag,
        { tagType: 1 },
      ],
    };
    const w = new BitWriter();
    const diags = encodeDefineSprite(sprite, w, 1);
    expect(diags.some((d) => d.code === 'DEFINITION_IN_SPRITE')).toBe(true);
  });

  it('inner tag stream ends with End tag bytes [0x00, 0x00]', () => {
    const sprite: DefineSpriteTag = {
      tagType: 39,
      spriteId: 1,
      frameCount: 1,
      tags: [{ tagType: 1 }], // ShowFrame
    };
    const w = new BitWriter();
    encodeDefineSprite(sprite, w, 0);
    const bytes = w.getBytes();
    // The last two bytes of the entire buffer should be [0x00, 0x00] (End tag)
    expect(bytes[bytes.length - 2]).toBe(0x00);
    expect(bytes[bytes.length - 1]).toBe(0x00);
  });
});

// ─── Curved edges and multi-contour shapes ───────────────────────────────────

describe('DefineShape path semantics', () => {
  const baseShape = (records: DefineShapeTag['records']): DefineShapeTag => ({
    tagType: 32,
    shapeId: 1,
    shapeBounds: { xMin: -100, xMax: 100, yMin: -100, yMax: 100 },
    fillStyles: [{ type: 0x00, color: { r: 255, g: 255, b: 255, a: 255 } }],
    lineStyles: [],
    records,
  });

  it('anchor delta is relative to the control point (curve chain closes)', () => {
    // (0,0) --curve: control +(10,0), anchor +(0,10) from control--> (10,10) --line--> (0,0)
    const shape = baseShape([
      { type: 'styleChange', moveTo: { x: 0, y: 0 }, fillStyle1: 1 },
      { type: 'curvedEdge', controlDeltaX: 10, controlDeltaY: 0, anchorDeltaX: 0, anchorDeltaY: 10 },
      { type: 'straightEdge', deltaX: -10, deltaY: -10 },
      { type: 'end' },
    ]);
    const diags = encodeDefineShape(shape, new BitWriter(), 0);
    expect(diags.filter((d) => d.code === 'OPEN_PATH')).toHaveLength(0);
  });

  it('moveTo is absolute: a closed second contour is not flagged', () => {
    const shape = baseShape([
      { type: 'styleChange', moveTo: { x: 40, y: 40 }, fillStyle1: 1 },
      { type: 'straightEdge', deltaX: 20, deltaY: 0 },
      { type: 'straightEdge', deltaX: 0, deltaY: 20 },
      { type: 'straightEdge', deltaX: -20, deltaY: 0 },
      { type: 'straightEdge', deltaX: 0, deltaY: -20 },
      { type: 'styleChange', moveTo: { x: -50, y: -50 } },
      { type: 'straightEdge', deltaX: 10, deltaY: 0 },
      { type: 'straightEdge', deltaX: 0, deltaY: 10 },
      { type: 'straightEdge', deltaX: -10, deltaY: -10 },
      { type: 'end' },
    ]);
    const diags = encodeDefineShape(shape, new BitWriter(), 0);
    expect(diags.filter((d) => d.code === 'OPEN_PATH')).toHaveLength(0);
  });

  it('an open second contour is flagged', () => {
    const shape = baseShape([
      { type: 'styleChange', moveTo: { x: 0, y: 0 }, fillStyle1: 1 },
      { type: 'straightEdge', deltaX: 10, deltaY: 0 },
      { type: 'straightEdge', deltaX: -10, deltaY: 0 },
      { type: 'styleChange', moveTo: { x: 50, y: 50 } },
      { type: 'straightEdge', deltaX: 10, deltaY: 0 },
      { type: 'end' },
    ]);
    const diags = encodeDefineShape(shape, new BitWriter(), 0);
    expect(diags.some((d) => d.code === 'OPEN_PATH')).toBe(true);
  });

  it('multi-contour curved shape round-trips', () => {
    const shape = baseShape([
      { type: 'styleChange', moveTo: { x: 100, y: 0 }, fillStyle1: 1 },
      { type: 'curvedEdge', controlDeltaX: 0, controlDeltaY: 100, anchorDeltaX: -100, anchorDeltaY: 0 },
      { type: 'curvedEdge', controlDeltaX: -100, controlDeltaY: 0, anchorDeltaX: 0, anchorDeltaY: -100 },
      { type: 'styleChange', moveTo: { x: 50, y: 0 } },
      { type: 'curvedEdge', controlDeltaX: 0, controlDeltaY: -50, anchorDeltaX: -50, anchorDeltaY: 0 },
      { type: 'end' },
    ]);
    const w = new BitWriter();
    encodeDefineShape(shape, w, 0);
    const r = new BitReader(w.getBytes());
    const { payloadLength } = decodeTagHeader(r);
    expect(decodeDefineShape(r, payloadLength).records).toEqual(shape.records);
  });

  it('throws instead of truncating an edge delta wider than 17 bits', () => {
    const shape = baseShape([
      { type: 'styleChange', moveTo: { x: 0, y: 0 }, fillStyle1: 1 },
      { type: 'straightEdge', deltaX: 70000, deltaY: 0 },
      { type: 'end' },
    ]);
    expect(() => encodeDefineShape(shape, new BitWriter(), 0)).toThrow(RangeError);
  });
});
