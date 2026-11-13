import fc from 'fast-check';
import { compile, DEMO_A, DEMO_B, sha256Hex, type SceneSpec } from '@vts/scene';
import { describe, expect, it } from 'vitest';
import { MAX_SPEC_BYTES } from '../src/limits.js';
import {
  compileScene,
  decodeBase64,
  diffSwf,
  diffSwfBytes,
  inspectSwf,
  inspectSwfBytes,
  ToolInputError,
  validateScene,
} from '../src/tools.js';

const GOLDEN_A_FWS = '419aa34b02db050427d8d83f4ccb90c1dd1129afb9c5b942a45bc080e4456a92';
const GOLDEN_B_FWS = 'd62c9e58b7cd3ceb9af8518a5fcac61cca055aad5cb3ed5fa84b7f123d50e9d4';

const b64 = (b: Uint8Array) => Buffer.from(b).toString('base64');

describe('validate_scene', () => {
  it('accepts the demos, as an object or as text', () => {
    expect(validateScene(DEMO_A)).toEqual({ valid: true, diagnostics: [] });
    expect(validateScene(JSON.stringify(DEMO_B))).toEqual({ valid: true, diagnostics: [] });
  });

  it('reports JSON Pointer diagnostics for an invalid spec (Demo C)', () => {
    const bad = { ...DEMO_A, frameCount: 0 };
    const r = validateScene(bad);
    expect(r.valid).toBe(false);
    expect(r.diagnostics.length).toBeGreaterThan(0);
    for (const d of r.diagnostics) {
      expect(d.path.startsWith('/')).toBe(true);
      expect(d.message.length).toBeGreaterThan(0);
    }
  });

  it('treats a non-object as an invalid scene, not an input error', () => {
    expect(validateScene(42).valid).toBe(false);
    expect(validateScene(null).valid).toBe(false);
  });

  it.each(['', '   ', '{nope', 'undefined'])('rejects unreadable text %j as an input error', (text) => {
    expect(() => validateScene(text)).toThrow(ToolInputError);
  });

  it('rejects oversize input', () => {
    expect(() => validateScene('"' + 'x'.repeat(MAX_SPEC_BYTES) + '"')).toThrow(/larger than/);
  });

  // PROP-MCP-003
  it('PROP-MCP-003: never throws for JSON values, and valid iff no errors', () => {
    fc.assert(
      // A string input is JSON *text* by design, so values go in as objects/numbers/etc.
      // and, separately, as their JSON text.
      fc.property(fc.jsonValue(), (v) => {
        const inputs = typeof v === 'string' ? [JSON.stringify(v)] : [v, JSON.stringify(v)];
        return inputs.every((input) => {
          const r = validateScene(input);
          return r.valid === !r.diagnostics.some((d) => d.severity === 'error');
        });
      }),
      { numRuns: 1000 },
    );
  });
});

describe('compile_scene', () => {
  it('matches the golden hashes and decodes to those bytes (REQ-MCP-011)', () => {
    const a = compileScene(DEMO_A, 'fws');
    const b = compileScene(DEMO_B, 'fws');
    expect(a.ok && a.hash).toBe(GOLDEN_A_FWS);
    expect(b.ok && b.hash).toBe(GOLDEN_B_FWS);
    expect(sha256Hex(decodeBase64(a.swfBase64!, 'x'))).toBe(GOLDEN_A_FWS);
  });

  // PROP-MCP-001
  it.each([
    ['DEMO_A', DEMO_A],
    ['DEMO_B', DEMO_B],
  ] as const)('PROP-MCP-001: %s equals compile() for both formats', (_n, spec) => {
    for (const format of ['fws', 'cws'] as const) {
      const direct = compile(spec as SceneSpec, { format });
      const viaTool = compileScene(spec, format);
      expect(viaTool.ok).toBe(true);
      expect(viaTool.hash).toBe(direct.hash);
      expect(sha256Hex(decodeBase64(viaTool.swfBase64!, 'x'))).toBe(direct.hash);
    }
  });

  it('returns no file and explains why for an invalid spec', () => {
    const r = compileScene({ ...DEMO_A, layers: [] });
    expect(r.ok).toBe(false);
    expect(r.swfBase64).toBeUndefined();
    expect(r.hash).toBeUndefined();
    expect(r.diagnostics.length).toBeGreaterThan(0);
  });
});

describe('inspect_swf', () => {
  it('accepts a compiled file, FWS and CWS', () => {
    for (const format of ['fws', 'cws'] as const) {
      const r = inspectSwf(compileScene(DEMO_A, format).swfBase64!);
      expect(r.ok).toBe(true);
      expect(r.errors).toEqual([]);
      expect(r.structure?.backgroundColor).toEqual({ r: 0x10, g: 0x10, b: 0x18 });
      expect(r.structure?.signature).toBe(format === 'fws' ? 'FWS' : 'CWS');
    }
  });

  it('reports a damaged file as not ok instead of throwing', () => {
    const bytes = decodeBase64(compileScene(DEMO_A).swfBase64!, 'x').slice(0, 40);
    const r = inspectSwf(b64(bytes));
    expect(r.ok).toBe(false);
    expect(r.errors.length).toBeGreaterThan(0);
  });

  it.each(['', '!!!', 'ab=c', 'a'.repeat(5)])('rejects bad base64 %j as an input error', (text) => {
    expect(() => inspectSwf(text)).toThrow(ToolInputError);
  });

  // PROP-MCP-002
  it('PROP-MCP-002: never throws on arbitrary bytes, and a diff with itself is identical', () => {
    fc.assert(
      fc.property(fc.uint8Array({ maxLength: 200 }), (bytes) => {
        inspectSwfBytes(bytes);
        const d = diffSwfBytes(bytes, bytes);
        return d.identical && d.added.length === 0 && d.removed.length === 0 && d.changed.length === 0;
      }),
      { numRuns: 1000 },
    );
  });
});

describe('diff_swf', () => {
  const a = compileScene(DEMO_A).swfBase64!;
  const b = compileScene(DEMO_B).swfBase64!;

  it('says identical for the same file', () => {
    const d = diffSwf(a, a);
    expect(d.identical).toBe(true);
    expect(d.header).toEqual([]);
  });

  it('finds the difference between Demo A and Demo B', () => {
    const d = diffSwf(a, b);
    expect(d.identical).toBe(false);
    expect(d.okA && d.okB).toBe(true);
    expect(d.added.length + d.removed.length + d.changed.length).toBeGreaterThan(0);
  });

  it('shows a background-only change as a header difference plus one tag change', () => {
    const plain = compileScene({ ...DEMO_A, background: '#202020' }).swfBase64!;
    const d = diffSwf(a, plain);
    expect(d.header).toEqual([{ field: 'backgroundColor', a: { r: 16, g: 16, b: 24 }, b: { r: 32, g: 32, b: 32 } }]);
    expect(d.changed.map((c) => c.reason)).toEqual(['payload bytes differ']);
    expect(d.added).toEqual([]);
    expect(d.removed).toEqual([]);
  });

  it('compares across FWS and CWS', () => {
    const cws = compileScene(DEMO_A, 'cws').swfBase64!;
    const d = diffSwf(a, cws);
    expect(d.identical).toBe(false);
    expect(d.header.map((h) => h.field)).toContain('signature');
    // Same content: no tag differs.
    expect(d.changed).toEqual([]);
  });
});
