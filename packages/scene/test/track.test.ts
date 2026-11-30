/**
 * scene-keyframes task 3: the track generator (REQ-KEY-012..016, PROP-KEY-001), plus the range
 * fixes it exposed (opacity clamping, transforms beyond SWF field limits).
 */
import { parseSwfStructure } from '@vts/swf-oracle';
import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { compile, DEMO_A, DEMO_B, evalTrack, type SceneSpec, type Track } from '../src/index.js';

const LINEAR_ISH = ['linear', 'easeIn', 'easeOut', 'easeInOut'] as const;

/** A strictly increasing keyframe list within 0..frameCount-1. */
const trackArb = (frameCount: number) =>
  fc
    .uniqueArray(fc.integer({ min: 0, max: frameCount - 1 }), { minLength: 1, maxLength: 12 })
    .chain((frames) => {
      const sorted = [...frames].sort((a, b) => a - b);
      return fc.tuple(
        ...sorted.map((frame) =>
          fc.record({
            frame: fc.constant(frame),
            value: fc.double({ min: -1000, max: 1000, noNaN: true, noDefaultInfinity: true }),
            easing: fc.constantFrom(...LINEAR_ISH),
          }),
        ),
      );
    })
    .map((keys) => keys as Track);

describe('evalTrack', () => {
  const t: Track = [
    { frame: 10, value: 0, easing: 'linear' },
    { frame: 20, value: 100, easing: 'easeIn' },
    { frame: 30, value: 50 },
  ];

  it('holds the first value before the first keyframe and the last after the last', () => {
    expect(evalTrack(t, 0, 7)).toBe(0);
    expect(evalTrack(t, 10, 7)).toBe(0);
    expect(evalTrack(t, 30, 7)).toBe(50);
    expect(evalTrack(t, 999, 7)).toBe(50);
  });

  it('uses the FIRST keyframe of a segment for the easing', () => {
    expect(evalTrack(t, 15, 7)).toBe(50); // linear from 0 to 100, halfway
    expect(evalTrack(t, 25, 7)).toBeCloseTo(100 + (50 - 100) * 0.25); // easeIn: t^2 = 0.25
  });

  it('falls back to the default when there is no track', () => {
    expect(evalTrack(undefined, 5, 1)).toBe(1);
    expect(evalTrack([], 5, 1)).toBe(1);
  });

  it('a single keyframe is a constant', () => {
    expect(evalTrack([{ frame: 5, value: 42 }], 0, 0)).toBe(42);
    expect(evalTrack([{ frame: 5, value: 42 }], 100, 0)).toBe(42);
  });

  // PROP-KEY-001
  it('PROP-KEY-001: exact at keyframes, and between the neighbouring values elsewhere', () => {
    fc.assert(
      fc.property(trackArb(120), fc.integer({ min: 0, max: 119 }), (track, f) => {
        const v = evalTrack(track, f, Number.NaN);
        const exact = track.find((k) => k.frame === f);
        if (exact !== undefined) return v === exact.value;
        const before = [...track].reverse().find((k) => k.frame < f);
        const after = track.find((k) => k.frame > f);
        if (before === undefined) return v === track[0]!.value;
        if (after === undefined) return v === track[track.length - 1]!.value;
        const lo = Math.min(before.value, after.value);
        const hi = Math.max(before.value, after.value);
        return v >= lo - 1e-9 && v <= hi + 1e-9;
      }),
      { numRuns: 1000 },
    );
  });

  it('REQ-KEY-014: the value at a frame does not depend on which frames were evaluated before', () => {
    fc.assert(
      fc.property(trackArb(60), fc.array(fc.integer({ min: 0, max: 59 }), { minLength: 1, maxLength: 20 }), (track, order) => {
        const fresh = order.map((f) => evalTrack(track, f, 0));
        const again = [...order].reverse().map((f) => evalTrack(track, f, 0)).reverse();
        return fresh.every((v, i) => Object.is(v, again[i]));
      }),
      { numRuns: 300 },
    );
  });
});

// ─── Through the whole pipeline ───────────────────────────────────────────────

function trackScene(elements: unknown[], shape: unknown = { type: 'circle', radius: 10, fill: '#ff0000' }, frameCount = 24): SceneSpec {
  return {
    version: '1.0',
    seed: 1,
    canvas: { width: 400, height: 300 },
    background: '#101018',
    frameRate: 24,
    frameCount,
    layers: [{ id: 'actor', generator: 'track', params: { elements }, shape }],
  } as unknown as SceneSpec;
}

/** The PlaceObject2 matrices of a one-layer, one-element scene, decoded from the actual bytes. */
async function placements(spec: SceneSpec) {
  const { BitReader, decodeTagHeader, decodePlaceObject2 } = await import('@vts/swf-core');
  const r = compile(spec, { format: 'fws' });
  const s = parseSwfStructure(r.swfBytes!).structure!;
  const sprite = s.tags.find((t) => t.tagType === 39)!;
  const reader = new BitReader(r.swfBytes!.subarray(sprite.offset));
  const { payloadLength } = decodeTagHeader(reader);
  const end = reader.offset + payloadLength;
  reader.readUI16LE(); // sprite id
  reader.readUI16LE(); // frame count
  const out: Array<Record<string, number | undefined>> = [];
  while (reader.offset < end) {
    const h = decodeTagHeader(reader);
    if (h.tagType === 26) {
      const p = decodePlaceObject2(reader, h.payloadLength);
      out.push({ ...p.matrix, multA: p.colorTransform?.multA });
    } else {
      for (let i = 0; i < h.payloadLength; i++) reader.readUI8();
    }
  }
  return out;
}

describe('a track layer compiles', () => {
  const walker = trackScene([
    {
      x: [
        { frame: 0, value: 50 },
        { frame: 12, value: 350, easing: 'easeInOut' },
        { frame: 23, value: 50 },
      ],
      y: [{ frame: 0, value: 150 }],
      opacity: [
        { frame: 0, value: 1 },
        { frame: 12, value: 0.5 },
        { frame: 23, value: 1 },
      ],
    },
  ]);

  it('produces bytes that pass the oracle, with no diagnostics', () => {
    const r = compile(walker, { format: 'fws' });
    expect(r.diagnostics).toEqual([]);
    expect(parseSwfStructure(r.swfBytes!).ok).toBe(true);
    expect(r.manifest.frameCount).toBe(24);
  });

  it('places the element exactly at each keyframe, in twips', async () => {
    const p = await placements(walker);
    expect(p).toHaveLength(24);
    expect([p[0]!.translateX, p[0]!.translateY]).toEqual([1000, 3000]);
    expect(p[12]!.translateX).toBe(7000);
    expect(p[23]!.translateX).toBe(1000);
  });

  it('moves in between, never outside the keyframe values', async () => {
    const xs = (await placements(walker)).map((m) => m.translateX!);
    expect(new Set(xs).size).toBeGreaterThan(10);
    expect(Math.min(...xs)).toBe(1000);
    expect(Math.max(...xs)).toBe(7000);
  });

  it('writes the opacity keyframes as the alpha multiplier, and resets it when it returns to 1', async () => {
    const p = await placements(walker);
    expect(p[0]!.multA).toBeUndefined();
    expect(p[12]!.multA).toBe(128);
    expect(p[23]!.multA).toBe(256);
  });

  it('applies rotation and uniform scale about the shape origin', async () => {
    const p = await placements(trackScene([{ x: [{ frame: 0, value: 100 }], y: [{ frame: 0, value: 100 }], rotate: [{ frame: 0, value: 90 }], scale: [{ frame: 0, value: 2 }] }]));
    expect(p[0]!.scaleX).toBeCloseTo(0, 4);
    expect(p[0]!.rotateSkew0).toBeCloseTo(2, 4);
    expect(p[0]!.rotateSkew1).toBeCloseTo(-2, 4);
  });

  it('several elements in one layer each follow their own tracks', async () => {
    const r = compile(
      trackScene([
        { x: [{ frame: 0, value: 10 }, { frame: 23, value: 100 }] },
        { x: [{ frame: 0, value: 300 }, { frame: 23, value: 200 }] },
      ]),
      { format: 'fws' },
    );
    expect(r.swfBytes).not.toBeNull();
    expect(parseSwfStructure(r.swfBytes!).ok).toBe(true);
  });

  it('works with a line shape (a stick that swings about its start)', () => {
    const r = compile(
      trackScene([{ x: [{ frame: 0, value: 200 }], y: [{ frame: 0, value: 50 }], rotate: [{ frame: 0, value: -30 }, { frame: 12, value: 30 }, { frame: 23, value: -30 }] }], {
        type: 'line',
        x2: 0,
        y2: 120,
        width: 4,
        stroke: '#ffffff',
      }),
      { format: 'cws' },
    );
    expect(r.diagnostics).toEqual([]);
    expect(parseSwfStructure(r.swfBytes!).ok).toBe(true);
  });

  it('a one-minute track scene fits (REQ-KEY-030)', () => {
    const r = compile(trackScene([{ x: [{ frame: 0, value: 0 }, { frame: 1439, value: 400 }] }], undefined, 1440), { format: 'cws' });
    expect(r.swfBytes).not.toBeNull();
    expect(r.manifest.frameCount).toBe(1440);
  });

  it('is deterministic', () => {
    expect(compile(walker, { format: 'fws' }).hash).toBe(compile(walker, { format: 'fws' }).hash);
  });
});

describe('keyframe value ranges are validated', () => {
  it.each([
    ['opacity', 1.5],
    ['opacity', -0.1],
    ['scale', 1001],
    ['x', 100_001],
    ['rotate', -100_001],
  ])('%s = %s is rejected with a pointer to the value', (property, value) => {
    const r = compile(trackScene([{ [property]: [{ frame: 0, value }] }]), { format: 'fws' });
    expect(r.swfBytes).toBeNull();
    expect(r.diagnostics.map((d) => d.code)).toEqual(['KEYFRAME_VALUE_RANGE']);
    expect(r.diagnostics[0]!.path).toBe(`/layers/0/params/elements/0/${property}/0/value`);
  });
});

// ─── Bugs this task exposed in existing code ──────────────────────────────────

function gridWith(animate: unknown): SceneSpec {
  return {
    version: '1.0',
    seed: 1,
    canvas: { width: 100, height: 100 },
    frameRate: 24,
    frameCount: 4,
    layers: [
      {
        id: 'a',
        generator: 'grid',
        params: { cols: 1, rows: 1, spacingX: 1, spacingY: 1, animate },
        shape: { type: 'circle', radius: 5, fill: '#ff0000' },
      },
    ],
  } as unknown as SceneSpec;
}

describe('existing animate: out-of-range values are reported or clamped, never corrupted', () => {
  it('an opacity of 100 no longer turns the element invisible: it is clamped to opaque', async () => {
    const multA = (await placements(gridWith({ property: 'opacity', from: 0.2, to: 100, easing: 'linear' }))).map((p) => p.multA);
    // frames: 0.2, then >= 1 from frame 1 on: the multiplier is 256 (opaque) once and then dropped.
    expect(multA[0]).toBe(51);
    expect(multA.slice(1).every((m) => m === undefined || m === 256)).toBe(true);
    expect(multA).toContain(256);
  });

  it('a negative opacity is clamped to transparent', async () => {
    const multA = (await placements(gridWith({ property: 'opacity', from: -5, to: -5, easing: 'linear' }))).map((p) => p.multA);
    expect(multA.every((m) => m === 0)).toBe(true);
  });

  it('a translate beyond what a SWF can store is a diagnostic, not a throw and not garbage', () => {
    const r = compile(gridWith({ property: 'translateX', from: 0, to: 6e7, easing: 'linear' }), { format: 'fws' });
    expect(r.swfBytes).toBeNull();
    expect(r.diagnostics.map((d) => d.code)).toEqual(['TRANSFORM_OUT_OF_RANGE']);
    expect(r.diagnostics[0]!.path).toBe('/layers/0');
  });

  it('a scale beyond what a SWF can store is a diagnostic', () => {
    const r = compile(gridWith({ property: 'scale', from: 1, to: 40000, easing: 'linear' }), { format: 'fws' });
    expect(r.diagnostics.map((d) => d.code)).toEqual(['TRANSFORM_OUT_OF_RANGE']);
  });

  it('a large but representable translate still compiles', () => {
    const r = compile(gridWith({ property: 'translateX', from: 0, to: 5e7, easing: 'linear' }), { format: 'fws' });
    expect(r.swfBytes).not.toBeNull();
    expect(parseSwfStructure(r.swfBytes!).ok).toBe(true);
  });
});

describe('REQ-KEY-050: the demos are byte-identical', () => {
  it('Demo A and Demo B keep their golden hashes', () => {
    expect(compile(DEMO_A, { format: 'fws' }).hash).toBe('419aa34b02db050427d8d83f4ccb90c1dd1129afb9c5b942a45bc080e4456a92');
    expect(compile(DEMO_B, { format: 'fws' }).hash).toBe('d62c9e58b7cd3ceb9af8518a5fcac61cca055aad5cb3ed5fa84b7f123d50e9d4');
  });
});
