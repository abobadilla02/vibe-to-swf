import { describe, expect, it } from 'vitest';
import { mulberry32 } from '@vts/swf-core';
import { generateGrid } from '../src/generators/grid.js';
import { generateParticleStream } from '../src/generators/particle-stream.js';
import { generateScatter } from '../src/generators/scatter.js';
import { generateWave } from '../src/generators/wave.js';
import type { GridParams, ShapeSpec } from '../src/schema/types.js';

const RECT_SHAPE: ShapeSpec = { type: 'rect', width: 5, height: 10, fill: '#00ff00' };
const noop = () => 0;

// ─── Grid ────────────────────────────────────────────────────────────────────

describe('generateGrid', () => {
  it('produces cols*rows elements per frame', () => {
    const params: GridParams = { cols: 3, rows: 4, spacingX: 10, spacingY: 10 };
    const frames = generateGrid(params, RECT_SHAPE, 5, noop);
    expect(frames).toHaveLength(5);
    for (const frame of frames) {
      expect(frame).toHaveLength(12); // 3*4
    }
  });

  it('positions elements at correct coordinates', () => {
    const params: GridParams = { cols: 2, rows: 2, spacingX: 20, spacingY: 15, offsetX: 5, offsetY: 5 };
    const frames = generateGrid(params, RECT_SHAPE, 1, noop);
    const frame = frames[0]!;
    expect(frame[0]).toMatchObject({ x: 5, y: 5 });   // col=0, row=0
    expect(frame[1]).toMatchObject({ x: 25, y: 5 });  // col=1, row=0
    expect(frame[2]).toMatchObject({ x: 5, y: 20 });  // col=0, row=1
    expect(frame[3]).toMatchObject({ x: 25, y: 20 }); // col=1, row=1
  });

  it('applies translateY animation', () => {
    const params: GridParams = {
      cols: 1, rows: 1, spacingX: 10, spacingY: 10,
      animate: { property: 'translateY', from: 0, to: 100, easing: 'linear', cycle: false },
    };
    const frames = generateGrid(params, RECT_SHAPE, 3, noop);
    expect(frames[0]![0]!.y).toBeCloseTo(0);
    expect(frames[1]![0]!.y).toBeCloseTo(50);
    expect(frames[2]![0]!.y).toBeCloseTo(100);
  });

  it('applies opacity animation', () => {
    const params: GridParams = {
      cols: 1, rows: 1, spacingX: 10, spacingY: 10,
      animate: { property: 'opacity', from: 0, to: 1, easing: 'linear', cycle: false },
    };
    const frames = generateGrid(params, RECT_SHAPE, 2, noop);
    expect(frames[0]![0]!.alpha).toBeCloseTo(0);
    expect(frames[1]![0]!.alpha).toBeCloseTo(1);
  });
});

// ─── Wave ─────────────────────────────────────────────────────────────────────

describe('generateWave', () => {
  it('produces `count` elements per frame', () => {
    const params = { count: 5, axis: 'y' as const, amplitude: 10, frequency: 1, speed: 0.1, baseY: 50, spacingX: 20 };
    const frames = generateWave(params, RECT_SHAPE, 10, noop);
    for (const frame of frames) expect(frame).toHaveLength(5);
  });

  it('wave y = baseY when amplitude = 0', () => {
    const params = { count: 3, axis: 'y' as const, amplitude: 0, frequency: 1, speed: 0, baseY: 100, spacingX: 10 };
    const frames = generateWave(params, RECT_SHAPE, 1, noop);
    for (const inst of frames[0]!) expect(inst.y).toBeCloseTo(100);
  });

  it('wave x positions are evenly spaced', () => {
    const params = { count: 3, axis: 'y' as const, amplitude: 0, frequency: 0, speed: 0, baseY: 0, spacingX: 15 };
    const frames = generateWave(params, RECT_SHAPE, 1, noop);
    expect(frames[0]![0]!.x).toBeCloseTo(0);
    expect(frames[0]![1]!.x).toBeCloseTo(15);
    expect(frames[0]![2]!.x).toBeCloseTo(30);
  });
});

// ─── ParticleStream ──────────────────────────────────────────────────────────

describe('generateParticleStream', () => {
  it('produces `count` elements per frame', () => {
    const rng = mulberry32(42);
    const params = { count: 5, originX: 50, originY: 0, spread: 20, speedY: 5 };
    const frames = generateParticleStream(params, RECT_SHAPE, 10, rng, 200, 200);
    for (const frame of frames) expect(frame).toHaveLength(5);
  });

  it('particles advance by speedY each frame before wrapping', () => {
    const rng = mulberry32(0); // seed 0 → spread=0 → all particles at origin
    const params = { count: 1, originX: 0, originY: 0, spread: 0, speedY: 10, speedX: 0 };
    const frames = generateParticleStream(params, RECT_SHAPE, 5, rng, 0, 0);
    // Without wrapping (canvasHeight=0), y should increase by 10 each frame
    expect(frames[0]![0]!.y).toBeCloseTo(0);
    expect(frames[1]![0]!.y).toBeCloseTo(10);
    expect(frames[4]![0]!.y).toBeCloseTo(40);
  });

  it('wraps on canvas exit', () => {
    const rng = mulberry32(0);
    const params = { count: 1, originX: 0, originY: 0, spread: 0, speedY: 50 };
    const frames = generateParticleStream(params, RECT_SHAPE, 10, rng, 0, 100);
    // y wraps at 100
    for (const frame of frames) {
      expect(frame[0]!.y).toBeGreaterThanOrEqual(0);
      expect(frame[0]!.y).toBeLessThan(100);
    }
  });
});

// ─── Scatter ─────────────────────────────────────────────────────────────────

describe('generateScatter', () => {
  it('produces `count` elements per frame', () => {
    const rng = mulberry32(1);
    const params = { count: 8, minX: 0, maxX: 100, minY: 0, maxY: 100 };
    const frames = generateScatter(params, RECT_SHAPE, 5, rng);
    for (const frame of frames) expect(frame).toHaveLength(8);
  });

  it('positions are stable across frames (static scatter)', () => {
    const rng = mulberry32(99);
    const params = { count: 3, minX: 0, maxX: 200, minY: 0, maxY: 200 };
    const frames = generateScatter(params, RECT_SHAPE, 4, rng);
    for (let e = 0; e < 3; e++) {
      const x0 = frames[0]![e]!.x;
      const y0 = frames[0]![e]!.y;
      for (const frame of frames) {
        expect(frame[e]!.x).toBe(x0);
        expect(frame[e]!.y).toBe(y0);
      }
    }
  });

  it('positions are within bounds', () => {
    const rng = mulberry32(7);
    const params = { count: 20, minX: 10, maxX: 50, minY: 5, maxY: 30 };
    const frames = generateScatter(params, RECT_SHAPE, 1, rng);
    for (const inst of frames[0]!) {
      expect(inst.x).toBeGreaterThanOrEqual(10);
      expect(inst.x).toBeLessThan(50);
      expect(inst.y).toBeGreaterThanOrEqual(5);
      expect(inst.y).toBeLessThan(30);
    }
  });
});

// ─── particle-stream: spreadY ────────────────────────────────────────────────

describe('generateParticleStream — spreadY', () => {
  const base = { count: 60, originX: 275, originY: 0, spread: 550, speedY: 400 / 60 };

  it('without spreadY every particle starts on the same row (the original behavior)', () => {
    const frames = generateParticleStream(base, RECT_SHAPE, 3, mulberry32(5), 550, 400);
    const ys = new Set(frames[0]!.map((p) => p.y));
    expect(ys.size).toBe(1);
  });

  it('spreadY 0 is the same as leaving it out, to the last bit', () => {
    const a = generateParticleStream(base, RECT_SHAPE, 5, mulberry32(5), 550, 400);
    const b = generateParticleStream({ ...base, spreadY: 0 }, RECT_SHAPE, 5, mulberry32(5), 550, 400);
    expect(b).toEqual(a);
  });

  it('spreadY gives each particle its own starting row inside [originY, originY + spreadY)', () => {
    const [frame0] = generateParticleStream({ ...base, spreadY: 400 }, RECT_SHAPE, 1, mulberry32(5), 550, 400);
    const ys = frame0!.map((p) => p.y);
    expect(new Set(ys).size).toBeGreaterThan(50);
    for (const y of ys) {
      expect(y).toBeGreaterThanOrEqual(0);
      expect(y).toBeLessThan(400);
    }
  });

  it('the rain fills the canvas: starting rows land in at least 6 of 8 horizontal bands', () => {
    const [frame0] = generateParticleStream({ ...base, spreadY: 400 }, RECT_SHAPE, 1, mulberry32(2026), 550, 400);
    const bands = new Set(frame0!.map((p) => Math.floor((p.y / 400) * 8)));
    expect(bands.size).toBeGreaterThanOrEqual(6);
  });

  it('is deterministic for a seed and different for another', () => {
    const run = (seed: number) =>
      generateParticleStream({ ...base, spreadY: 400 }, RECT_SHAPE, 4, mulberry32(seed), 550, 400);
    expect(run(9)).toEqual(run(9));
    expect(run(9)).not.toEqual(run(10));
  });

  it('still loops seamlessly: after frameCount steps every particle is back where it started', () => {
    const frameCount = 60;
    const frames = generateParticleStream(
      { ...base, spreadY: 400, speedY: 400 / frameCount },
      RECT_SHAPE,
      frameCount + 1,
      mulberry32(7),
      550,
      400,
    );
    frames[0]!.forEach((p, i) => {
      const last = frames[frameCount]![i]!;
      // Compare on the circle of height 400 so a wrap at the boundary is not a false alarm.
      const d = Math.abs(p.y - last.y);
      expect(Math.min(d, 400 - d)).toBeLessThan(1e-6);
    });
  });
});
