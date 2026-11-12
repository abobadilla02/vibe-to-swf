import { mkdirSync, writeFileSync } from 'node:fs';
import { inflate } from 'pako';
import { describe, expect, it } from 'vitest';
import { parseSwfStructure } from '@vts/swf-oracle';
import { compile, DEMO_A, DEMO_B, type SceneSpec } from '../src/index.js';

function readUI32LE(b: Uint8Array, o: number): number {
  return (b[o]! | (b[o + 1]! << 8) | (b[o + 2]! << 16) | (b[o + 3]! << 24)) >>> 0;
}

// Updated intentionally only when the compile output format changes.
const DEMO_A_GOLDEN_HASH = '419aa34b02db050427d8d83f4ccb90c1dd1129afb9c5b942a45bc080e4456a92';
const DEMO_B_GOLDEN_HASH = 'd62c9e58b7cd3ceb9af8518a5fcac61cca055aad5cb3ed5fa84b7f123d50e9d4';

// What the same specs produced before `background` existed. Removing the field must
// reproduce these exactly (REQ-BG-002 / PROP-BG-001): the feature adds one tag and
// changes nothing else.
const DEMO_A_LEGACY_HASH = '1a88d0ab353775b0b0b31f90055c3b1cabb69c5cf83bc159fa61a92369f38ef6';
const DEMO_B_LEGACY_HASH = '39731b2834ffe0ac6021f2c33820d296ab93ff3e68eabd4713274301d8b7b0d9';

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

// ─── Background (REQ-BG-001..004) ────────────────────────────────────────────

describe('compile() — background', () => {
  const without = (spec: SceneSpec): SceneSpec => {
    const { background: _dropped, ...rest } = spec;
    return rest;
  };

  it('PROP-BG-001: a spec without background is byte-identical to before the feature existed', () => {
    expect(compile(without(DEMO_A), { format: 'fws' }).hash).toBe(DEMO_A_LEGACY_HASH);
    expect(compile(without(DEMO_B), { format: 'fws' }).hash).toBe(DEMO_B_LEGACY_HASH);
  });

  it('adds exactly one 5-byte tag: the file is 5 bytes larger in FWS', () => {
    const a = compile(without(DEMO_A), { format: 'fws' }).swfBytes!;
    const b = compile(DEMO_A, { format: 'fws' }).swfBytes!;
    expect(b.length - a.length).toBe(5);
  });

  it('PROP-BG-002: the oracle reads back the colour, and the tag is first in the stream', () => {
    for (const spec of [DEMO_A, DEMO_B]) {
      const parsed = parseSwfStructure(compile(spec, { format: 'fws' }).swfBytes!);
      expect(parsed.errors).toEqual([]);
      expect(parsed.structure?.backgroundColor).toEqual({ r: 0x10, g: 0x10, b: 0x18 });
      expect(parsed.structure?.tags[0]?.tagType).toBe(9);
    }
  });

  it('works in CWS too', () => {
    const parsed = parseSwfStructure(compile(DEMO_B, { format: 'cws' }).swfBytes!);
    expect(parsed.ok).toBe(true);
    expect(parsed.structure?.backgroundColor).toEqual({ r: 0x10, g: 0x10, b: 0x18 });
  });

  it('a spec with no background yields a file with no colour (a white stage), reported as absent', () => {
    const parsed = parseSwfStructure(compile(without(DEMO_A), { format: 'fws' }).swfBytes!);
    expect(parsed.structure?.backgroundColor).toBeUndefined();
  });

  it('uses whatever colour is given, case-insensitively', () => {
    const upper = compile({ ...DEMO_A, background: '#FF8000' }, { format: 'fws' });
    const lower = compile({ ...DEMO_A, background: '#ff8000' }, { format: 'fws' });
    expect(parseSwfStructure(upper.swfBytes!).structure?.backgroundColor).toEqual({ r: 255, g: 128, b: 0 });
    expect(upper.hash).toBe(lower.hash);
  });

  it('REQ-BG-003: an invalid background is reported at /background', () => {
    for (const bad of ['black', '#fff', '#10101880', '101018', '#GGGGGG', '']) {
      const r = compile({ ...DEMO_A, background: bad }, { format: 'fws' });
      expect(r.swfBytes, JSON.stringify(bad)).toBeNull();
      expect(r.diagnostics.map((d) => d.path), JSON.stringify(bad)).toContain('/background');
    }
    const notAString = compile({ ...DEMO_A, background: 5 } as unknown as SceneSpec, { format: 'fws' });
    expect(notAString.diagnostics.map((d) => d.path)).toContain('/background');
  });

  it('is deterministic with a background', () => {
    expect(compile(DEMO_A, { format: 'cws' }).swfBytes).toEqual(compile(DEMO_A, { format: 'cws' }).swfBytes);
  });
});
