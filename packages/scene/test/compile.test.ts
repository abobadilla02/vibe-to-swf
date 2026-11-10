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
const DEMO_A_GOLDEN_HASH = '7ec400b7bada45496218ee64cd0d0ecbb2aa14f446ec1ae6aa915a8cf8df7b2d';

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
