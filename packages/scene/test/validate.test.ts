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

describe('validateSceneSpec — unknown keys are repairable errors', () => {
  const grid = (params: object = {}, shape: object = { type: 'rect', width: 5, height: 5, fill: '#ffffff' }) =>
    gridLayer({ params: { cols: 1, rows: 1, spacingX: 1, spacingY: 1, ...params }, shape });

  it('reports a misspelled optional param at its own pointer instead of ignoring it', () => {
    const { diagnostics } = validateSceneSpec(base(grid({ offsetx: 10 })));
    expect(diagnostics).toEqual([
      expect.objectContaining({ code: 'SCHEMA_VIOLATION', path: '/layers/0/params/offsetx' }),
    ]);
    expect(diagnostics[0]!.message).toContain('additional properties');
  });

  it('rejects unknown keys at the root, canvas, layer and shape', () => {
    expect(paths({ ...base(grid()), comment: 'hi' })).toContain('/comment');
    expect(paths(base(grid(), { canvas: { width: 10, height: 10, depth: 3 } }))).toContain('/canvas/depth');
    expect(paths(base({ ...grid(), blendMode: 'add' }))).toContain('/layers/0/blendMode');
    expect(
      paths(base(grid({}, { type: 'rect', width: 5, height: 5, fill: '#ffffff', radius: 3 }))),
    ).toContain('/layers/0/shape/radius');
  });

  it('keeps shape fields per type: a circle cannot carry width, a ring cannot carry radius', () => {
    expect(paths(base(grid({}, { type: 'circle', radius: 4, width: 2, fill: '#ffffff' })))).toContain(
      '/layers/0/shape/width',
    );
    expect(
      paths(base(grid({}, { type: 'ring', outerRadius: 9, innerRadius: 4, radius: 3, fill: '#ffffff' }))),
    ).toContain('/layers/0/shape/radius');
  });

  it('rejects parameters that belong to a different generator', () => {
    const layer = gridLayer({
      generator: 'wave',
      params: { count: 3, axis: 'y', amplitude: 1, frequency: 1, speed: 1, baseY: 1, spacingX: 1, cols: 2 },
    });
    expect(paths(base(layer))).toContain('/layers/0/params/cols');
  });

  it('rejects unknown keys inside an animation', () => {
    const layer = grid({
      animate: { property: 'rotate', from: 0, to: 1, easing: 'linear', speed: 3 },
    });
    expect(paths(base(layer))).toContain('/layers/0/params/animate/speed');
  });

  it('does not raise noise for a shape with an unknown type', () => {
    const found = paths(base(grid({}, { type: 'star', fill: '#ffffff' })));
    expect(found).toContain('/layers/0/shape/type');
    expect(found.filter((p) => p.startsWith('/layers/0/shape')).length).toBe(1);
  });
});

describe('validateSceneSpec — particle-stream spreadY', () => {
  const stream = (extra: object) =>
    gridLayer({
      generator: 'particle-stream',
      params: { count: 5, originX: 0, originY: 0, spread: 10, speedY: 1, ...extra },
    });

  it('accepts spreadY', () => {
    expect(validateSceneSpec(base(stream({ spreadY: 400 }))).diagnostics).toEqual([]);
  });

  it('rejects a negative spreadY at its own pointer', () => {
    expect(paths(base(stream({ spreadY: -1 })))).toContain('/layers/0/params/spreadY');
  });

  it('still rejects spreadY on a generator that does not have it', () => {
    const layer = gridLayer({
      generator: 'scatter',
      params: { count: 3, minX: 0, maxX: 1, minY: 0, maxY: 1, spreadY: 5 },
    });
    expect(paths(base(layer))).toContain('/layers/0/params/spreadY');
  });
});
