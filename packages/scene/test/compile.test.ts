import { mkdirSync, writeFileSync } from 'node:fs';
import { inflate } from 'pako';
import { describe, expect, it } from 'vitest';
import { parseSwfStructure } from '@vts/swf-oracle';
import { compile, type SceneSpec } from '../src/index.js';

/** MVP Demo A: pulsing neon green digital rain over 60 frames. */
export const DEMO_A: SceneSpec = {
  version: '1.0',
  seed: 2026,
  canvas: { width: 550, height: 400 },
  frameRate: 24,
  frameCount: 60,
  layers: [
    {
      id: 'rain-streams',
      generator: 'particle-stream',
      params: {
        count: 40,
        originX: 275,
        originY: 0,
        spread: 550,
        speedY: 6.667, // 400pt over 60 frames, so the loop is seamless
        stagger: 0,
      },
      shape: { type: 'rect', width: 3, height: 18, fill: '#39ff14' },
    },
    {
      id: 'rain-glow',
      generator: 'grid',
      params: {
        cols: 11,
        rows: 1,
        spacingX: 50,
        spacingY: 0,
        offsetX: 10,
        offsetY: 0,
        animate: { property: 'opacity', from: 0.2, to: 1, easing: 'pulse', cycle: true },
      },
      shape: { type: 'rect', width: 2, height: 400, fill: '#39ff1440' },
    },
  ],
};

function readUI32LE(b: Uint8Array, o: number): number {
  return (b[o]! | (b[o + 1]! << 8) | (b[o + 2]! << 16) | (b[o + 3]! << 24)) >>> 0;
}

describe('compile() — Demo A', () => {
  it('compiles with no error diagnostics', () => {
    const r = compile(DEMO_A, { format: 'fws' });
    expect(r.swfBytes).not.toBeNull();
    expect(r.diagnostics.filter((d) => d.severity === 'error')).toHaveLength(0);
  });

  it('passes the oracle (PROP-CMP-002)', () => {
    const r = compile(DEMO_A, { format: 'fws' });
    const o = parseSwfStructure(r.swfBytes!);
    expect(o.ok).toBe(true);
    expect(o.errors).toEqual([]);
  });

  it('CWS passes the oracle and FileLength is uncompressed length', () => {
    const r = compile(DEMO_A, { format: 'cws' });
    const o = parseSwfStructure(r.swfBytes!);
    expect(o.ok).toBe(true);
    const body = inflate(r.swfBytes!.slice(8));
    expect(readUI32LE(r.swfBytes!, 4)).toBe(8 + body.byteLength);
  });

  it('manifest.byteSize equals swfBytes.byteLength (PROP-CMP-003)', () => {
    const r = compile(DEMO_A, { format: 'fws' });
    expect(r.manifest.byteSize).toBe(r.swfBytes!.byteLength);
    expect(r.manifest.layerCount).toBe(2);
    expect(r.manifest.frameCount).toBe(60);
  });

  it('is deterministic (PROP-CMP-001)', () => {
    const a = compile(DEMO_A, { format: 'cws' });
    const b = compile(DEMO_A, { format: 'cws' });
    expect(a.swfBytes).toEqual(b.swfBytes);
    expect(a.hash).toBe(b.hash);
  });

  it('changing only the seed changes the output (PROP-CMP-004)', () => {
    const a = compile(DEMO_A, { format: 'fws' });
    const b = compile({ ...DEMO_A, seed: 7 }, { format: 'fws' });
    expect(a.hash).not.toBe(b.hash);
  });

  it('writes the demo-a.swf fixture and matches the golden hash', () => {
    const r = compile(DEMO_A, { format: 'fws' });
    mkdirSync(new URL('./fixtures', import.meta.url), { recursive: true });
    writeFileSync(new URL('./fixtures/demo-a.swf', import.meta.url), r.swfBytes!);
    expect(r.hash).toBe(DEMO_A_GOLDEN_HASH);
  });
});

// Updated intentionally only when the compile output format changes.
const DEMO_A_GOLDEN_HASH = 'c766c4121c07fa1901260dd4719c5602621d49d8deb91d7290e3d52c19c49036';

describe('compile() — Demo C (invalid spec)', () => {
  it('returns repairable diagnostics with JSON Pointer paths', () => {
    const bad = {
      ...DEMO_A,
      frameCount: 0,
      layers: [{ ...DEMO_A.layers[0]!, generator: 'spiral' }],
    } as unknown as SceneSpec;
    const r = compile(bad, { format: 'fws' });
    expect(r.swfBytes).toBeNull();
    expect(r.hash).toBeNull();
    const paths = r.diagnostics.map((d) => d.path);
    expect(paths).toContain('/frameCount');
    expect(paths).toContain('/layers/0/generator');
  });
});

// ─── Demo B: three concentric rings that rotate and pulse in different colors ─

const ringLayer = (
  id: string,
  outerRadius: number,
  innerRadius: number,
  sweep: number,
  fill: string,
  rotateTo: number,
  pulseCycles: number,
): SceneSpec['layers'][number] => ({
  id,
  generator: 'grid',
  params: {
    cols: 1,
    rows: 1,
    spacingX: 0,
    spacingY: 0,
    offsetX: 275, // canvas center: ring origin is its center
    offsetY: 200,
    animate: [
      { property: 'rotate', from: 0, to: rotateTo, easing: 'linear', cycle: true },
      { property: 'scale', from: 1, to: 1.1, easing: 'pulse', cycle: true, cycles: pulseCycles },
      { property: 'opacity', from: 0.55, to: 1, easing: 'pulse', cycle: true, cycles: pulseCycles },
    ],
  },
  shape: { type: 'ring', outerRadius, innerRadius, sweep, startAngle: 0, fill },
});

/** Whole turns only, so every ring returns to its start pose and the loop is seamless. */
export const DEMO_B: SceneSpec = {
  version: '1.0',
  seed: 7,
  canvas: { width: 550, height: 400 },
  frameRate: 30,
  frameCount: 90,
  layers: [
    ringLayer('ring-outer', 150, 136, 270, '#00e5ff', 360, 1),
    ringLayer('ring-middle', 105, 93, 300, '#ff2bd6', -360, 2),
    ringLayer('ring-inner', 66, 56, 240, '#ffe600', 720, 3),
  ],
};

// Updated intentionally only when the compile output format changes.
const DEMO_B_GOLDEN_HASH = '39731b2834ffe0ac6021f2c33820d296ab93ff3e68eabd4713274301d8b7b0d9';

describe('compile() — Demo B (concentric rotating, pulsing rings)', () => {
  it('compiles with no error diagnostics and passes the oracle', () => {
    const r = compile(DEMO_B, { format: 'fws' });
    expect(r.swfBytes).not.toBeNull();
    expect(r.diagnostics.filter((d) => d.severity === 'error')).toEqual([]);
    const o = parseSwfStructure(r.swfBytes!);
    expect(o.errors).toEqual([]);
    expect(o.ok).toBe(true);
  });

  it('has three different shapes and three sprites', () => {
    const r = compile(DEMO_B, { format: 'fws' });
    expect(r.manifest.layerCount).toBe(3);
    expect(r.manifest.characterCount).toBe(6);
    const tags = parseSwfStructure(r.swfBytes!).structure!.tags;
    expect(tags.filter((t) => t.tagType === 32)).toHaveLength(3);
    expect(tags.filter((t) => t.tagType === 39)).toHaveLength(3);
  });

  it('is deterministic in FWS and CWS', () => {
    for (const format of ['fws', 'cws'] as const) {
      const a = compile(DEMO_B, { format });
      const b = compile(DEMO_B, { format });
      expect(a.swfBytes).toEqual(b.swfBytes);
    }
  });

  it('CWS passes the oracle', () => {
    const r = compile(DEMO_B, { format: 'cws' });
    expect(parseSwfStructure(r.swfBytes!).ok).toBe(true);
  });

  it('writes the demo-b.swf fixture and matches the golden hash', () => {
    const r = compile(DEMO_B, { format: 'fws' });
    mkdirSync(new URL('./fixtures', import.meta.url), { recursive: true });
    writeFileSync(new URL('./fixtures/demo-b.swf', import.meta.url), r.swfBytes!);
    expect(r.hash).toBe(DEMO_B_GOLDEN_HASH);
  });
});
