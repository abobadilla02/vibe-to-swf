import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { extractJsonObject } from '../src/extract.js';

describe('extractJsonObject', () => {
  it('parses a bare object', () => {
    expect(extractJsonObject('{"a":1}')).toEqual({ ok: true, value: { a: 1 } });
  });

  it('tolerates a leading sentence and a markdown fence', () => {
    const text = 'Sure! Here is your scene:\n```json\n{"a": {"b": [1, 2]}}\n```\nEnjoy.';
    expect(extractJsonObject(text)).toEqual({ ok: true, value: { a: { b: [1, 2] } } });
  });

  it('does not count braces inside strings or escaped quotes', () => {
    const text = '{"s": "a } b { \\" }", "n": 2}';
    expect(extractJsonObject(text)).toEqual({ ok: true, value: { s: 'a } b { " }', n: 2 } });
  });

  it('takes the first object when several follow', () => {
    expect(extractJsonObject('{"a":1} {"b":2}')).toEqual({ ok: true, value: { a: 1 } });
  });

  it.each([
    ['empty text', ''],
    ['no object', 'I cannot draw that.'],
    ['an array', '[1,2,3]'],
    ['truncated output', '{"a": {"b": 1'],
    ['invalid JSON inside braces', '{a: 1}'],
    ['trailing comma', '{"a": 1,}'],
  ])('reports NOT_JSON with path "/" for %s', (_name, text) => {
    const r = extractJsonObject(text);
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.diagnostic).toMatchObject({ severity: 'error', code: 'NOT_JSON', path: '/' });
      expect(r.diagnostic.message.length).toBeGreaterThan(10);
    }
  });

  it('PROP-GEN-001: never throws and always returns an object or a NOT_JSON diagnostic', () => {
    fc.assert(
      fc.property(fc.string({ maxLength: 400 }), (text) => {
        const r = extractJsonObject(text);
        if (r.ok) {
          expect(typeof r.value).toBe('object');
          expect(Array.isArray(r.value)).toBe(false);
        } else {
          expect(r.diagnostic.code).toBe('NOT_JSON');
        }
      }),
      { numRuns: 1000 },
    );
  });

  it('PROP-GEN-001: recovers any JSON object wrapped in arbitrary prose without braces', () => {
    const prose = fc.string({ maxLength: 60 }).map((s) => s.replace(/[{}]/g, ' '));
    fc.assert(
      fc.property(fc.dictionary(fc.string({ maxLength: 8 }), fc.jsonValue()), prose, prose, (obj, before, after) => {
        const r = extractJsonObject(`${before}${JSON.stringify(obj)}${after}`);
        expect(r.ok).toBe(true);
        if (r.ok) expect(r.value).toEqual(JSON.parse(JSON.stringify(obj)));
      }),
      { numRuns: 500 },
    );
  });
});
