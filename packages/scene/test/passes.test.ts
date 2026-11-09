import { describe, expect, it } from 'vitest';
import { validateSceneSpec } from '../src/passes/validate.js';
import { buildShapeLibrary, getShapeEntry } from '../src/passes/shape-library.js';
import { ptToTwips } from '../src/passes/quantize.js';
import { parseHexColor } from '../src/color.js';
import { applyEasing, EASINGS } from '../src/easing.js';
import type { LayerSpec } from '../src/schema/types.js';

// ─── AJV validation ──────────────────────────────────────────────────────────

describe('validateSceneSpec', () => {
  const VALID_SPEC = {
    version: '1.0',
    seed: 42,
    canvas: { width: 550, height: 400 },
    frameRate: 24,
    frameCount: 60,
    layers: [{
      id: 'rain',
      generator: 'particle-stream',
      params: { count: 10, originX: 275, originY: 0, spread: 550, speedY: 10 },
      shape: { type: 'rect', width: 2, height: 10, fill: '#00ff00' },
    }],
  };

  it('valid spec returns no diagnostics', () => {
    const { spec, diagnostics } = validateSceneSpec(VALID_SPEC);
    expect(spec).not.toBeNull();
    expect(diagnostics).toHaveLength(0);
  });

  it('missing required field returns error with JSON Pointer', () => {
    const bad = { ...VALID_SPEC, frameCount: undefined };
    const { spec, diagnostics } = validateSceneSpec(bad);
    expect(spec).toBeNull();
    expect(diagnostics.some((d) => d.severity === 'error')).toBe(true);
  });

  it('invalid generator type returns error', () => {
    const bad = {
      ...VALID_SPEC,
      layers: [{ ...VALID_SPEC.layers[0], generator: 'unknown' }],
    };
    const { diagnostics } = validateSceneSpec(bad);
    expect(diagnostics.some((d) => d.severity === 'error')).toBe(true);
  });

  it('seed must be integer — float seed fails', () => {
    const bad = { ...VALID_SPEC, seed: 1.5 };
    const { diagnostics } = validateSceneSpec(bad);
    expect(diagnostics.some((d) => d.severity === 'error')).toBe(true);
  });

  it('invalid fill hex string fails', () => {
    const bad = {
      ...VALID_SPEC,
      layers: [{
        ...VALID_SPEC.layers[0],
        shape: { ...VALID_SPEC.layers[0]!.shape, fill: 'green' },
      }],
    };
    const { diagnostics } = validateSceneSpec(bad);
    expect(diagnostics.some((d) => d.severity === 'error')).toBe(true);
  });
});

// ─── Shape library ───────────────────────────────────────────────────────────

describe('buildShapeLibrary', () => {
  const layer1: LayerSpec = {
    id: 'a',
    generator: 'grid',
    params: { cols: 2, rows: 2, spacingX: 10, spacingY: 10 },
    shape: { type: 'rect', width: 5, height: 5, fill: '#00ff00' },
  };
  const layer2: LayerSpec = {
    id: 'b',
    generator: 'scatter',
    params: { count: 5, minX: 0, maxX: 100, minY: 0, maxY: 100 },
    shape: { type: 'rect', width: 5, height: 5, fill: '#00ff00' }, // same shape
  };
  const layer3: LayerSpec = {
    id: 'c',
    generator: 'wave',
    params: { count: 3, axis: 'y', amplitude: 10, frequency: 1, speed: 0.1, baseY: 50, spacingX: 20 },
    shape: { type: 'rect', width: 10, height: 10, fill: '#ff0000' }, // different
  };

  it('two layers with same shape → one character in library', () => {
    const lib = buildShapeLibrary([layer1, layer2]);
    expect(lib.entries.size).toBe(1);
  });

  it('two different shapes → two characters', () => {
    const lib = buildShapeLibrary([layer1, layer3]);
    expect(lib.entries.size).toBe(2);
  });

  it('character IDs start at 1', () => {
    const lib = buildShapeLibrary([layer1]);
    const entry = getShapeEntry(lib, layer1);
    expect(entry.characterId).toBe(1);
  });

  it('three layers: two same + one different → 2 shapes', () => {
    const lib = buildShapeLibrary([layer1, layer2, layer3]);
    expect(lib.entries.size).toBe(2);
  });
});

// ─── Quantize ─────────────────────────────────────────────────────────────────

describe('ptToTwips', () => {
  it('0.5pt → 10 twips', () => expect(ptToTwips(0.5)).toBe(10));
  it('1pt → 20 twips', () => expect(ptToTwips(1)).toBe(20));
  it('550pt → 11000 twips', () => expect(ptToTwips(550)).toBe(11000));
  it('400pt → 8000 twips', () => expect(ptToTwips(400)).toBe(8000));
});

// ─── Color parsing ────────────────────────────────────────────────────────────

describe('parseHexColor', () => {
  it('#00ff00 → {r:0, g:255, b:0, a:255}', () => {
    expect(parseHexColor('#00ff00')).toEqual({ r: 0, g: 255, b: 0, a: 255 });
  });

  it('#ff0000 → {r:255, g:0, b:0, a:255}', () => {
    expect(parseHexColor('#ff0000')).toEqual({ r: 255, g: 0, b: 0, a: 255 });
  });

  it('#00000080 → {r:0, g:0, b:0, a:128}', () => {
    expect(parseHexColor('#00000080')).toEqual({ r: 0, g: 0, b: 0, a: 128 });
  });

  it('invalid hex throws', () => {
    expect(() => parseHexColor('green')).toThrow();
  });
});

// ─── Easing ───────────────────────────────────────────────────────────────────

describe('EASINGS', () => {
  it('all easings return 0 at t=0 (except pulse)', () => {
    expect(EASINGS.linear(0)).toBe(0);
    expect(EASINGS.easeIn(0)).toBe(0);
    expect(EASINGS.easeOut(0)).toBe(0);
    expect(EASINGS.easeInOut(0)).toBe(0);
  });

  it('all easings return 1 at t=1 (except pulse which returns 0)', () => {
    expect(EASINGS.linear(1)).toBeCloseTo(1);
    expect(EASINGS.easeIn(1)).toBeCloseTo(1);
    expect(EASINGS.easeOut(1)).toBeCloseTo(1);
    expect(EASINGS.easeInOut(1)).toBeCloseTo(1);
    expect(EASINGS.pulse(1)).toBeCloseTo(0);
  });

  it('pulse peaks at t=0.5', () => {
    expect(EASINGS.pulse(0.5)).toBeCloseTo(1);
  });

  it('applyEasing interpolates correctly', () => {
    expect(applyEasing(0, 100, 0.5, 'linear')).toBeCloseTo(50);
    expect(applyEasing(0, 100, 0, 'linear')).toBeCloseTo(0);
    expect(applyEasing(0, 100, 1, 'linear')).toBeCloseTo(100);
  });
});
