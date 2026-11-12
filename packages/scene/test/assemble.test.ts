import type { DefineSpriteTag, PlaceObject2Tag } from '@vts/swf-core';
import { describe, expect, it } from 'vitest';
import { applyAnimations } from '../src/animate.js';
import type { InstanceSpec, LayerIR, ShapeEntry, ShapeLibrary } from '../src/ir.js';
import { assembleMovie, instanceMatrix } from '../src/passes/assemble.js';

const inst = (over: Partial<InstanceSpec> = {}): InstanceSpec => ({
  x: 0, y: 0, scaleX: 1, scaleY: 1, rotation: 0, alpha: 1, ...over,
});

describe('instanceMatrix', () => {
  it('identity placement has only a translation', () => {
    expect(instanceMatrix(inst({ x: 40, y: 60 }))).toEqual({ translateX: 40, translateY: 60 });
  });

  it('scale-only placement sets just the scale fields', () => {
    expect(instanceMatrix(inst({ scaleX: 2, scaleY: 3 }))).toEqual({
      translateX: 0, translateY: 0, scaleX: 2, scaleY: 3,
    });
  });

  it('rotating 90 degrees clockwise maps +x to +y (screen space)', () => {
    const m = instanceMatrix(inst({ rotation: 90 }));
    // x' = ScaleX*x + RotateSkew1*y ; y' = RotateSkew0*x + ScaleY*y
    expect(m.scaleX!).toBeCloseTo(0, 12);
    expect(m.scaleY!).toBeCloseTo(0, 12);
    expect(m.rotateSkew0!).toBeCloseTo(1, 12);
    expect(m.rotateSkew1!).toBeCloseTo(-1, 12);
    const [x, y] = [1, 0];
    expect(m.scaleX! * x + m.rotateSkew1! * y).toBeCloseTo(0, 12);
    expect(m.rotateSkew0! * x + m.scaleY! * y).toBeCloseTo(1, 12);
  });

  it('rotation combines with scale', () => {
    const m = instanceMatrix(inst({ rotation: 180, scaleX: 2, scaleY: 2 }));
    expect(m.scaleX!).toBeCloseTo(-2, 12);
    expect(m.scaleY!).toBeCloseTo(-2, 12);
  });
});

describe('alpha handling in sprites', () => {
  const entry: ShapeEntry = {
    characterId: 1,
    shape: { type: 'rect', width: 1, height: 1, fill: '#fff000' },
    fillRgba: { r: 255, g: 240, b: 0, a: 255 },
  };
  const lib: ShapeLibrary = { entries: new Map([['k', entry]]), nextId: 2 };
  const layerWith = (alphas: number[]): LayerIR => ({
    layerSpec: {
      id: 'a',
      generator: 'grid',
      params: { cols: 1, rows: 1, spacingX: 1, spacingY: 1 },
      shape: entry.shape,
    },
    shapeEntry: entry,
    spriteId: 2,
    depthInMain: 1,
    frames: alphas.map((alpha) => [inst({ alpha })]),
  });

  it('emits an identity color transform when alpha returns to 1', () => {
    const movie = assembleMovie([layerWith([0.5, 1, 1])], lib, 100, 100, 24);
    const sprite = movie.tags.find((t) => t.tagType === 39) as DefineSpriteTag;
    const places = sprite.tags.filter((t) => t.tagType === 26) as PlaceObject2Tag[];

    expect(places[0]!.colorTransform).toEqual({ multA: 128 });
    // Without this reset, the 0.5 alpha from the previous frame would stick.
    expect(places[1]!.colorTransform).toEqual({ multA: 256 });
    // Alpha was already 1 on the previous frame, so nothing more is needed.
    expect(places[2]!.colorTransform).toBeUndefined();
  });

  it('never emits a color transform for fully opaque layers', () => {
    const movie = assembleMovie([layerWith([1, 1, 1])], lib, 100, 100, 24);
    const sprite = movie.tags.find((t) => t.tagType === 39) as DefineSpriteTag;
    const places = sprite.tags.filter((t) => t.tagType === 26) as PlaceObject2Tag[];
    expect(places.every((p) => p.colorTransform === undefined)).toBe(true);
  });
});

describe('applyAnimations', () => {
  it('applies several animations to different properties together', () => {
    const i = inst();
    applyAnimations(
      i,
      [
        { property: 'rotate', from: 0, to: 360, easing: 'linear', cycle: true },
        { property: 'scale', from: 1, to: 2, easing: 'pulse', cycle: true },
      ],
      15,
      60,
    );
    expect(i.rotation).toBeCloseTo(90, 9); // t = 0.25
    expect(i.scaleX).toBeCloseTo(1 + Math.sin(Math.PI * 0.25), 9);
    expect(i.scaleY).toBe(i.scaleX);
  });

  it('cycle loops seamlessly: frame 0 equals the start value and the last frame is one step short', () => {
    const a = { property: 'rotate' as const, from: 0, to: 360, easing: 'linear' as const, cycle: true };
    const first = inst();
    const last = inst();
    applyAnimations(first, a, 0, 60);
    applyAnimations(last, a, 59, 60);
    expect(first.rotation).toBe(0);
    expect(last.rotation).toBeCloseTo(354, 9);
  });

  it('cycles repeats the animation within one scene loop', () => {
    const a = { property: 'opacity' as const, from: 0, to: 1, easing: 'linear' as const, cycle: true, cycles: 2 };
    const half = inst();
    applyAnimations(half, a, 30, 60); // t = (30*2/60) % 1 = 0
    expect(half.alpha).toBe(0);
  });

  it('does nothing without animations', () => {
    const i = inst({ x: 5 });
    applyAnimations(i, undefined, 3, 10);
    expect(i).toEqual(inst({ x: 5 }));
  });
});

describe('assembleMovie — background', () => {
  const entry: ShapeEntry = {
    characterId: 1,
    shape: { type: 'rect', width: 1, height: 1, fill: '#ffffff' },
    fillRgba: { r: 255, g: 255, b: 255, a: 255 },
  };
  const lib: ShapeLibrary = { entries: new Map([['k', entry]]), nextId: 2 };
  const layer: LayerIR = {
    layerSpec: { id: 'a', generator: 'grid', params: { cols: 1, rows: 1, spacingX: 1, spacingY: 1 }, shape: entry.shape },
    shapeEntry: entry,
    spriteId: 2,
    depthInMain: 1,
    frames: [[inst()]],
  };

  it('puts SetBackgroundColor first, before every definition and the first ShowFrame', () => {
    const movie = assembleMovie([layer], lib, 100, 100, 24, 6, { r: 1, g: 2, b: 3 });
    expect(movie.tags[0]).toEqual({ tagType: 9, color: { r: 1, g: 2, b: 3 } });
    expect(movie.tags.filter((t) => t.tagType === 9)).toHaveLength(1);
    expect(movie.tags.findIndex((t) => t.tagType === 9)).toBeLessThan(movie.tags.findIndex((t) => t.tagType === 1));
  });

  it('adds nothing when no background is given', () => {
    const movie = assembleMovie([layer], lib, 100, 100, 24);
    expect(movie.tags.some((t) => t.tagType === 9)).toBe(false);
  });
});
