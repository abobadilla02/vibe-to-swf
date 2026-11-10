import * as fc from 'fast-check';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { DEMO_A, DEMO_B, EXAMPLES, SCENE_LIMITS, SCENE_VOCABULARY } from '../src/index.js';
import { sha256Hex } from '../src/sha256.js';
import { validateSceneSpec } from '../src/passes/validate.js';

const text = (s: string) => new TextEncoder().encode(s);

describe('sha256Hex', () => {
  it('matches the FIPS 180-4 test vectors', () => {
    expect(sha256Hex(new Uint8Array(0))).toBe(
      'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
    );
    expect(sha256Hex(text('abc'))).toBe(
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    );
    expect(sha256Hex(text('abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq'))).toBe(
      '248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1',
    );
  });

  it('handles the padding boundaries (55, 56, 63, 64, 65 bytes)', () => {
    for (const n of [55, 56, 63, 64, 65, 119, 120, 128]) {
      const data = new Uint8Array(n).fill(0x61);
      expect(sha256Hex(data)).toBe(createHash('sha256').update(data).digest('hex'));
    }
  });

  it('PROP-WRK-001: equals node:crypto for arbitrary bytes', () => {
    fc.assert(
      fc.property(fc.uint8Array({ maxLength: 700 }), (data) => {
        expect(sha256Hex(data)).toBe(createHash('sha256').update(data).digest('hex'));
      }),
      { numRuns: 500 },
    );
  });

  it('hashes a multi-megabyte buffer like node:crypto', () => {
    const big = new Uint8Array(3_000_000).map((_, i) => (i * 31 + 7) & 0xff);
    expect(sha256Hex(big)).toBe(createHash('sha256').update(big).digest('hex'));
  });
});

describe('browser portability (REQ-WRK-004)', () => {
  function sourceFiles(dir: string): string[] {
    return readdirSync(dir).flatMap((name) => {
      const path = join(dir, name);
      return statSync(path).isDirectory() ? sourceFiles(path) : path.endsWith('.ts') ? [path] : [];
    });
  }

  it('no source file in packages/scene or packages/swf-core imports a Node built-in', () => {
    const roots = ['../src', '../../swf-core/src'].map((r) =>
      fileURLToPath(new URL(r, import.meta.url)),
    );
    const offenders = roots
      .flatMap(sourceFiles)
      .filter((f) => /from\s+['"](node:|fs|path|crypto|zlib|os|buffer)['"]/.test(readFileSync(f, 'utf8')));
    expect(offenders).toEqual([]);
  });
});

describe('shared examples and vocabulary', () => {
  it('every bundled example validates', () => {
    for (const example of EXAMPLES) {
      expect(validateSceneSpec(example.spec).diagnostics, example.id).toEqual([]);
    }
  });

  it('DEMO_A and DEMO_B are the exported examples', () => {
    expect(EXAMPLES.map((e) => e.spec)).toEqual([DEMO_A, DEMO_B]);
  });

  it('the validator accepts every vocabulary item and rejects others', () => {
    for (const property of SCENE_VOCABULARY.animateProperties) {
      for (const easing of SCENE_VOCABULARY.easings) {
        const spec = {
          ...DEMO_B,
          layers: [{
            ...DEMO_B.layers[0]!,
            params: { cols: 1, rows: 1, spacingX: 1, spacingY: 1, animate: { property, from: 0, to: 1, easing } },
          }],
        };
        expect(validateSceneSpec(spec).diagnostics, `${property}/${easing}`).toEqual([]);
      }
    }
    const bad = { ...DEMO_B, layers: [{ ...DEMO_B.layers[0]!, generator: 'spiral' }] };
    expect(validateSceneSpec(bad).diagnostics.length).toBeGreaterThan(0);
  });

  it('limits are enforced where they are declared', () => {
    const tooMany = { ...DEMO_A, frameCount: SCENE_LIMITS.maxFrames + 1 };
    expect(validateSceneSpec(tooMany).diagnostics.map((d) => d.path)).toContain('/frameCount');
    const tooBig = {
      ...DEMO_A,
      layers: [{
        ...DEMO_A.layers[0]!,
        shape: { type: 'rect', width: SCENE_LIMITS.maxShapeDimensionPt + 1, height: 1, fill: '#ffffff' },
      }],
    };
    expect(validateSceneSpec(tooBig).diagnostics.map((d) => d.path)).toContain('/layers/0/shape/width');
  });
});
