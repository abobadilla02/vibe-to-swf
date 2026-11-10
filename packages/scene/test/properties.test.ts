import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { parseSwfStructure } from '@vts/swf-oracle';
import { compile, type SceneSpec } from '../src/index.js';

const hex = fc
  .tuple(fc.integer({ min: 0, max: 255 }), fc.integer({ min: 0, max: 255 }), fc.integer({ min: 0, max: 255 }))
  .map(([r, g, b]) => '#' + [r, g, b].map((n) => n.toString(16).padStart(2, '0')).join(''));

const rect = fc.record({
  type: fc.constant('rect' as const),
  width: fc.integer({ min: 1, max: 40 }),
  height: fc.integer({ min: 1, max: 40 }),
  fill: hex,
});

const circle = fc.record({
  type: fc.constant('circle' as const),
  radius: fc.integer({ min: 1, max: 150 }),
  fill: hex,
});

const ring = fc
  .record({
    type: fc.constant('ring' as const),
    outerRadius: fc.integer({ min: 4, max: 150 }),
    gap: fc.integer({ min: 1, max: 3 }),
    startAngle: fc.integer({ min: -720, max: 720 }),
    sweep: fc.integer({ min: 10, max: 360 }),
    fill: hex,
  })
  .map(({ gap, ...r }) => ({ ...r, innerRadius: r.outerRadius - gap }));

const shape = fc.oneof(rect, circle, ring);

const animation = fc.record({
  property: fc.constantFrom('rotate', 'scale', 'opacity', 'translateX', 'translateY'),
  from: fc.integer({ min: 0, max: 2 }),
  to: fc.integer({ min: 0, max: 360 }),
  easing: fc.constantFrom('linear', 'easeIn', 'easeOut', 'easeInOut', 'pulse'),
  cycle: fc.boolean(),
  cycles: fc.integer({ min: 1, max: 4 }),
});

const layer = fc.oneof(
  fc.record({
    id: fc.constant('g'),
    generator: fc.constant('grid' as const),
    params: fc.record({
      cols: fc.integer({ min: 1, max: 5 }),
      rows: fc.integer({ min: 1, max: 5 }),
      spacingX: fc.integer({ min: 1, max: 50 }),
      spacingY: fc.integer({ min: 1, max: 50 }),
      animate: fc.array(animation, { minLength: 1, maxLength: 3 }),
    }),
    shape,
  }),
  fc.record({
    id: fc.constant('p'),
    generator: fc.constant('particle-stream' as const),
    params: fc.record({
      count: fc.integer({ min: 1, max: 10 }),
      originX: fc.integer({ min: 0, max: 500 }),
      originY: fc.integer({ min: 0, max: 100 }),
      spread: fc.integer({ min: 0, max: 300 }),
      speedY: fc.integer({ min: 1, max: 20 }),
    }),
    shape,
  }),
  fc.record({
    id: fc.constant('s'),
    generator: fc.constant('scatter' as const),
    params: fc.record({
      count: fc.integer({ min: 1, max: 10 }),
      minX: fc.constant(0),
      maxX: fc.constant(500),
      minY: fc.constant(0),
      maxY: fc.constant(350),
    }),
    shape,
  }),
);

const spec: fc.Arbitrary<SceneSpec> = fc.record({
  version: fc.constant('1.0' as const),
  seed: fc.integer({ min: 0, max: 2 ** 31 }),
  canvas: fc.constant({ width: 550, height: 400 }),
  frameRate: fc.integer({ min: 1, max: 30 }),
  frameCount: fc.integer({ min: 1, max: 12 }),
  layers: fc
    .array(layer, { minLength: 1, maxLength: 3 })
    // Layer ids must be unique, so derive them from position.
    .map((ls) => ls.map((l, i) => ({ ...l, id: `layer-${i}` }))),
}) as fc.Arbitrary<SceneSpec>;

describe('scene properties', () => {
  it('PROP-CMP-001: compile is deterministic', () => {
    fc.assert(
      fc.property(spec, (s) => {
        const a = compile(s, { format: 'cws' });
        const b = compile(s, { format: 'cws' });
        expect(a.swfBytes).toEqual(b.swfBytes);
      }),
      { numRuns: 100 },
    );
  });

  it('PROP-CMP-002/003: output passes oracle and manifest size matches', () => {
    fc.assert(
      fc.property(spec, (s) => {
        const r = compile(s, { format: 'fws' });
        expect(r.swfBytes).not.toBeNull();
        expect(parseSwfStructure(r.swfBytes!).ok).toBe(true);
        expect(r.manifest.byteSize).toBe(r.swfBytes!.byteLength);
      }),
      { numRuns: 100 },
    );
  });
});
