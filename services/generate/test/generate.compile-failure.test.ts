import { describe, expect, it, vi } from 'vitest';
import { scripted, TINY_JSON } from './helpers.js';

// A spec can pass validation and still fail to compile (for example the encoder
// rejects a value). Mock compile() so the first call throws, then behaves.
vi.mock('@vts/scene', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@vts/scene')>();
  let calls = 0;
  return {
    ...actual,
    compile: (...args: Parameters<typeof actual.compile>) => {
      calls++;
      if (calls === 1) throw new RangeError('Edge delta needs 18 bits; the maximum is 17');
      return actual.compile(...args);
    },
  };
});

const { generateScene } = await import('../src/generate.js');

describe('generateScene — compile-time failure', () => {
  it('turns a throwing compile into a COMPILE_FAILED diagnostic and repairs it', async () => {
    const llm = scripted([TINY_JSON, TINY_JSON]);
    const r = await generateScene('x', llm);

    expect(r.ok).toBe(true);
    expect(r.attempts[0]!.ok).toBe(false);
    expect(r.attempts[0]!.diagnostics[0]).toMatchObject({ code: 'COMPILE_FAILED', path: '/' });
    expect(r.attempts[0]!.diagnostics[0]!.message).toContain('Edge delta needs 18 bits');
    expect(llm.calls).toHaveLength(2);
  });
});
