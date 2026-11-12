import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { lineColumn, locate, parseJson } from '../src/lib/locate';

const SAMPLE = `{
  "seed": 7,
  "layers": [
    { "id": "a", "params": { "cols": 2 } },
    { "id": "b" }
  ],
  "note": "a \\"quoted\\" } brace"
}`;

const slice = (text: string, pointer: string) => {
  const found = locate(text, pointer);
  return found === null ? null : { ...found, text: text.slice(found.start, found.end) };
};

describe('locate — known documents', () => {
  it('finds values by pointer', () => {
    expect(slice(SAMPLE, '/seed')).toMatchObject({ exact: true, text: '7' });
    expect(slice(SAMPLE, '/layers/0/params/cols')).toMatchObject({ exact: true, text: '2' });
    expect(slice(SAMPLE, '/layers/1/id')).toMatchObject({ exact: true, text: '"b"' });
    expect(slice(SAMPLE, '/note')).toMatchObject({ exact: true, text: '"a \\"quoted\\" } brace"' });
  });

  it('documents the convention: "/" is the whole document even if the root has an empty key', () => {
    const text = '{"": 1}';
    const r = locate(text, '/')!;
    expect(text.slice(r.start, r.end)).toBe(text);
    // A nested empty key is still addressable.
    expect(slice('{"a": {"": 9}}', '/a/')).toMatchObject({ exact: true, text: '9' });
  });

  it('treats "/" and "" as the whole document', () => {
    for (const p of ['/', '']) {
      const r = locate(SAMPLE, p)!;
      expect(SAMPLE.slice(r.start, r.end)).toBe(SAMPLE);
      expect(r.exact).toBe(true);
    }
  });

  it('selects a whole object or array when the pointer targets one', () => {
    expect(slice(SAMPLE, '/layers/1')!.text).toBe('{ "id": "b" }');
    expect(slice(SAMPLE, '/layers/0/params')!.text).toBe('{ "cols": 2 }');
  });

  it('falls back to the nearest existing ancestor for a missing property', () => {
    // A required field that is absent: show the object that lacks it.
    expect(slice(SAMPLE, '/layers/1/params')).toMatchObject({ exact: false, text: '{ "id": "b" }' });
    expect(slice(SAMPLE, '/layers/0/params/rows')).toMatchObject({ exact: false, text: '{ "cols": 2 }' });
    expect(slice(SAMPLE, '/nothing/at/all')!.exact).toBe(false);
  });

  it('falls back for an out-of-range or non-numeric array index', () => {
    expect(slice(SAMPLE, '/layers/9')).toMatchObject({ exact: false });
    expect(slice(SAMPLE, '/layers/x')).toMatchObject({ exact: false });
    expect(slice(SAMPLE, '/layers/01')).toMatchObject({ exact: false }); // no leading zeros
  });

  it('un-escapes ~1 and ~0 in pointer tokens', () => {
    const text = '{"a/b": {"c~d": 5}}';
    expect(slice(text, '/a~1b/c~0d')).toMatchObject({ exact: true, text: '5' });
  });

  it('uses the last value for duplicate keys, like JSON.parse', () => {
    expect(slice('{"a": 1, "a": 2}', '/a')!.text).toBe('2');
  });

  it('returns null when the text is not valid JSON', () => {
    expect(locate('{"a": ', '/a')).toBeNull();
  });
});

describe('parseJson — syntax errors', () => {
  const err = (text: string) => {
    const r = parseJson(text);
    if (r.ok) throw new Error('expected a syntax error');
    return r;
  };

  it.each([
    ['{"a": }', 6, /Unexpected character/],
    ['{"a" 1}', 5, /Expected ':'/],
    ['{"a": 1,}', 8, /property name/],
    ['[1, 2', 5, /Expected ',' or '\]'/],
    ['{"a": 1} x', 9, /after the JSON value/],
    ['"abc', 0, /Unterminated string/],
    ['{"a": "x\ny"}', 8, /Control character/],
    ['{"a": "\\q"}', 7, /Invalid escape/],
    ['{"a": 01}', 7, /after the JSON value|Expected/],
    ['', 0, /end of input/],
  ])('reports %j at offset %i', (text, offset, message) => {
    const r = err(text);
    expect(r.offset).toBe(offset);
    expect(r.message).toMatch(message);
  });

  it('refuses absurd nesting instead of overflowing the stack', () => {
    const r = parseJson('['.repeat(5000));
    expect(r.ok).toBe(false);
  });

  it('computes 1-based line and column', () => {
    const text = 'ab\ncde\nf';
    expect(lineColumn(text, 0)).toEqual({ line: 1, column: 1 });
    expect(lineColumn(text, 4)).toEqual({ line: 2, column: 2 });
    expect(lineColumn(text, 7)).toEqual({ line: 3, column: 1 });
  });
});

// ─── Properties ──────────────────────────────────────────────────────────────

/** Every pointer that exists in `value`, with the value found there. */
function pointers(value: unknown, prefix = ''): Array<[string, unknown]> {
  const out: Array<[string, unknown]> = [[prefix, value]]; // the root is '' (RFC 6901)
  const esc = (k: string) => k.replace(/~/g, '~0').replace(/\//g, '~1');
  if (Array.isArray(value)) {
    value.forEach((v, i) => out.push(...pointers(v, `${prefix}/${i}`)));
  } else if (value !== null && typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) out.push(...pointers(v, `${prefix}/${esc(k)}`));
  }
  return out;
}

const json = fc.jsonValue({ maxDepth: 4 });

describe('locate — properties', () => {
  it('PROP-STU-001: every existing pointer resolves to a span that parses to the value there', () => {
    fc.assert(
      fc.property(json, fc.constantFrom(0, 2, '\t'), (value, indent) => {
        const text = JSON.stringify(value, null, indent);
        for (const [pointer, expected] of pointers(value)) {
          // By project convention '/' means the whole document, so an empty key at the
          // root (also '/' in RFC 6901) cannot be addressed. Scene Specs never have one.
          if (pointer === '/') continue;
          const found = locate(text, pointer);
          expect(found, pointer).not.toBeNull();
          expect(found!.exact).toBe(true);
          // Compare with what the text encodes: JSON.stringify writes -0 as 0.
          expect(JSON.parse(text.slice(found!.start, found!.end)), pointer).toEqual(JSON.parse(JSON.stringify(expected)));
        }
      }),
      { numRuns: 300 },
    );
  });

  it('a pointer that does not exist resolves to an ancestor that does', () => {
    fc.assert(
      fc.property(json, fc.string({ maxLength: 6 }), (value, junk) => {
        const text = JSON.stringify(value, null, 2);
        for (const [pointer] of pointers(value)) {
          const missing = `${pointer}/${junk.replace(/~/g, '~0').replace(/\//g, '~1')}`;
          const found = locate(text, missing)!;
          // Either it happened to exist, or we got a real, parseable ancestor span.
          expect(() => JSON.parse(text.slice(found.start, found.end))).not.toThrow();
          if (!found.exact) expect(found.end - found.start).toBeGreaterThan(0);
        }
      }),
      { numRuns: 150 },
    );
  });

  it('differential: accepts exactly the texts JSON.parse accepts', () => {
    const valid = json.map((v) => JSON.stringify(v, null, 2));
    // Mutations: drop, insert or replace one character in valid text, and raw noise.
    const mutated = fc
      .tuple(valid, fc.nat(), fc.constantFrom('', '{', '}', '[', ']', ',', ':', '"', '\\', 'x', ' ', '\n', '1', '-', '.'))
      .map(([text, at, ch]) => {
        const i = at % (text.length + 1);
        return text.slice(0, i) + ch + text.slice(i + 1);
      });
    const accepts = (t: string) => {
      try {
        JSON.parse(t);
        return true;
      } catch {
        return false;
      }
    };

    fc.assert(
      fc.property(fc.oneof(valid, mutated, fc.string({ maxLength: 40 })), (text) => {
        expect(parseJson(text).ok, JSON.stringify(text)).toBe(accepts(text));
      }),
      { numRuns: 2000 },
    );
  });
});
