import { describe, expect, it } from 'vitest';
import { validateSceneSpec } from '../src/passes/validate.js';

const base = (layer: object, over: object = {}) => ({
  version: '1.0',
  seed: 1,
  canvas: { width: 550, height: 400 },
  frameRate: 24,
  frameCount: 30,
  layers: [layer],
  ...over,
});

const gridLayer = (over: object = {}) => ({
  id: 'g',
  generator: 'grid',
  params: { cols: 2, rows: 2, spacingX: 10, spacingY: 10 },
  shape: { type: 'rect', width: 5, height: 5, fill: '#ffffff' },
  ...over,
});

const paths = (json: unknown) => validateSceneSpec(json).diagnostics.map((d) => d.path);

describe('validateSceneSpec — repairable diagnostics', () => {
  it('points at the exact missing generator param', () => {
    const layer = gridLayer({ params: { rows: 2, spacingX: 10, spacingY: 10 } });
    expect(paths(base(layer))).toContain('/layers/0/params/cols');
  });

  it('points at a missing shape field for the chosen shape type', () => {
    const layer = gridLayer({ shape: { type: 'ring', outerRadius: 20, fill: '#ffffff' } });
    expect(paths(base(layer))).toContain('/layers/0/shape/innerRadius');
  });

  it('rejects an unknown shape type', () => {
    const layer = gridLayer({ shape: { type: 'star', fill: '#ffffff' } });
    expect(paths(base(layer))).toContain('/layers/0/shape/type');
  });

  it('rejects innerRadius >= outerRadius with a semantic code', () => {
    const layer = gridLayer({ shape: { type: 'ring', outerRadius: 20, innerRadius: 20, fill: '#ffffff' } });
    const { diagnostics } = validateSceneSpec(base(layer));
    expect(diagnostics).toHaveLength(1);
    expect(diagnostics[0]).toMatchObject({
      code: 'INNER_RADIUS_TOO_LARGE',
      path: '/layers/0/shape/innerRadius',
    });
  });

  it('rejects a sweep outside (0, 360]', () => {
    const layer = gridLayer({ shape: { type: 'ring', outerRadius: 20, innerRadius: 10, sweep: 400, fill: '#ffffff' } });
    expect(paths(base(layer))).toContain('/layers/0/shape/sweep');
  });

  it('rejects duplicate layer ids at the second occurrence', () => {
    const json = base(gridLayer(), { layers: [gridLayer(), gridLayer()] });
    expect(validateSceneSpec(json).diagnostics).toEqual([
      expect.objectContaining({ code: 'DUPLICATE_LAYER_ID', path: '/layers/1/id' }),
    ]);
  });

  it('rejects an unknown animate property', () => {
    const layer = gridLayer({
      params: {
        cols: 1, rows: 1, spacingX: 1, spacingY: 1,
        animate: { property: 'wobble', from: 0, to: 1, easing: 'linear' },
      },
    });
    expect(paths(base(layer))).toContain('/layers/0/params/animate/property');
  });

  it('locates the bad item inside an animate array', () => {
    const ok = { property: 'rotate', from: 0, to: 360, easing: 'linear' };
    const layer = gridLayer({
      params: {
        cols: 1, rows: 1, spacingX: 1, spacingY: 1,
        animate: [ok, { ...ok, easing: 'bounce' }],
      },
    });
    expect(paths(base(layer))).toContain('/layers/0/params/animate/1/easing');
  });

  it('accepts a single animation or an array', () => {
    const one = { property: 'rotate', from: 0, to: 360, easing: 'linear', cycle: true, cycles: 2 };
    for (const animate of [one, [one, { ...one, property: 'scale' }]]) {
      const layer = gridLayer({ params: { cols: 1, rows: 1, spacingX: 1, spacingY: 1, animate } });
      expect(validateSceneSpec(base(layer)).diagnostics).toEqual([]);
    }
  });

  it('caps the total number of placements', () => {
    const layer = gridLayer({ params: { cols: 100, rows: 40, spacingX: 1, spacingY: 1 } });
    const { diagnostics } = validateSceneSpec(base(layer, { frameCount: 100 }));
    expect(diagnostics.some((d) => d.code === 'TOO_MANY_PLACEMENTS')).toBe(true);
  });

  it('reports every problem with a JSON Pointer path', () => {
    const { diagnostics } = validateSceneSpec(
      base(gridLayer({ generator: 'spiral' }), { frameCount: 0, frameRate: -1 }),
    );
    expect(diagnostics.length).toBeGreaterThanOrEqual(3);
    for (const d of diagnostics) {
      expect(d.severity).toBe('error');
      expect(d.path.startsWith('/')).toBe(true);
    }
  });

  it('accepts circle and full ring shapes', () => {
    for (const shape of [
      { type: 'circle', radius: 10, fill: '#ff0000' },
      { type: 'ring', outerRadius: 30, innerRadius: 20, fill: '#00ff00aa' },
    ]) {
      expect(validateSceneSpec(base(gridLayer({ shape }))).diagnostics).toEqual([]);
    }
  });
});
