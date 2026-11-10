import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { parseSwfStructure } from '@vts/swf-oracle';
import { compile, type SceneSpec } from '../src/index.js';

const hex = fc
  .tuple(fc.integer({ min: 0, max: 255 }), fc.integer({ min: 0, max: 255 }), fc.integer({ min: 0, max: 255 }))
  .map(([r, g, b]) => '#' + [r, g, b].map((n) => n.toString(16).padStart(2, '0')).join(''));

const shape = fc.record({
  type: fc.constant('rect' as const),
  width: fc.integer({ min: 1, max: 40 }),
  height: fc.integer({ min: 1, max: 40 }),
  fill: hex,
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
  layers: fc.array(layer, { minLength: 1, maxLength: 3 }),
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
