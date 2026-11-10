import * as fc from 'fast-check';
import { compile, validateSceneSpec } from '@vts/scene';
import { describe, expect, it } from 'vitest';
import { generateScene } from '../src/generate.js';
import { LlmError, type Turn } from '../src/llm.js';
import { scripted, TINY_JSON, TINY_SPEC } from './helpers.js';

const invalidFrameCount = JSON.stringify({ ...TINY_SPEC, frameCount: 0 });

describe('generateScene — outcomes', () => {
  it('returns the spec, the server hash and a manifest on the first try', async () => {
    const llm = scripted([{ text: TINY_JSON, usage: { inputTokens: 100, outputTokens: 40 } }]);
    const r = await generateScene('dots', llm);

    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.sceneSpec).toEqual(TINY_SPEC);
    expect(r.hash).toBe(compile(TINY_SPEC, { format: 'cws' }).hash);
    expect(r.manifest).toMatchObject({ layerCount: 1, frameCount: 6 });
    expect(r.attempts).toEqual([{ attempt: 1, ok: true, diagnostics: [] }]);
    expect(r.usage).toEqual({ inputTokens: 100, outputTokens: 40 });
    expect(llm.calls).toHaveLength(1);
  });

  it('wraps the request in <request> tags in the first user turn, never in the system prompt', async () => {
    const llm = scripted([TINY_JSON]);
    await generateScene('falling snow', llm);
    expect(llm.calls[0]![0]).toEqual({ role: 'user', text: '<request>\nfalling snow\n</request>' });
    expect(llm.systems[0]).not.toContain('falling snow');
  });

  it('accepts a reply wrapped in prose and a code fence', async () => {
    const r = await generateScene('x', scripted([`Here you go:\n\`\`\`json\n${TINY_JSON}\n\`\`\``]));
    expect(r.ok).toBe(true);
  });

  it('repairs a reply that is not JSON, and tells the model why', async () => {
    const llm = scripted(['Sure, I can do that!', TINY_JSON]);
    const r = await generateScene('x', llm);

    expect(r.ok).toBe(true);
    expect(r.attempts).toHaveLength(2);
    expect(r.attempts[0]).toMatchObject({ ok: false });
    expect(r.attempts[0]!.diagnostics[0]).toMatchObject({ code: 'NOT_JSON', path: '/' });
    const repair = llm.calls[1]!.at(-1)!;
    expect(repair.role).toBe('user');
    expect((repair as { text: string }).text).toContain('NOT_JSON');
  });

  it('repairs a schema violation and sends the JSON Pointer back', async () => {
    const llm = scripted([invalidFrameCount, TINY_JSON]);
    const r = await generateScene('x', llm);

    expect(r.ok).toBe(true);
    expect(r.attempts[0]!.diagnostics.map((d) => d.path)).toContain('/frameCount');
    expect((llm.calls[1]!.at(-1) as { text: string }).text).toContain('"path":"/frameCount"');
  });

  it('repairs a semantic violation (ring with inner radius too large)', async () => {
    const bad = {
      ...TINY_SPEC,
      layers: [{ ...TINY_SPEC.layers[0]!, shape: { type: 'ring', outerRadius: 5, innerRadius: 9, fill: '#ffffff' } }],
    };
    const r = await generateScene('x', scripted([JSON.stringify(bad), TINY_JSON]));
    expect(r.ok).toBe(true);
    expect(r.attempts[0]!.diagnostics[0]).toMatchObject({
      code: 'INNER_RADIUS_TOO_LARGE',
      path: '/layers/0/shape/innerRadius',
    });
  });

  it('treats a max_tokens stop as a failed attempt and asks for something smaller', async () => {
    const llm = scripted([{ text: '{"version": "1.0", "seed"', stopReason: 'max_tokens' }, TINY_JSON]);
    const r = await generateScene('x', llm);
    expect(r.ok).toBe(true);
    expect(r.attempts[0]!.diagnostics[0]!.code).toBe('OUTPUT_TRUNCATED');
  });

  it('gives up with SPEC_INVALID after the budget and returns the last parsed object', async () => {
    const llm = scripted([invalidFrameCount]);
    const r = await generateScene('x', llm, { maxAttempts: 3 });

    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.code).toBe('SPEC_INVALID');
    expect(r.attempts).toHaveLength(3);
    expect(r.attempts.every((a) => !a.ok)).toBe(true);
    expect(r.lastSceneSpec).toEqual({ ...TINY_SPEC, frameCount: 0 });
    expect(llm.calls).toHaveLength(3);
  });

  it('returns lastSceneSpec null when nothing ever parsed', async () => {
    const r = await generateScene('x', scripted(['nope']), { maxAttempts: 2 });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.lastSceneSpec).toBeNull();
  });

  it('stops immediately on {"unsupported": ...} and relays the reason', async () => {
    const llm = scripted(['{"unsupported": "Audio cannot be drawn."}']);
    const r = await generateScene('play a song', llm);

    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.code).toBe('UNSUPPORTED_REQUEST');
    expect(r.message).toBe('Audio cannot be drawn.');
    expect(llm.calls).toHaveLength(1);
  });

  it('does not treat "unsupported" plus other keys as the escape hatch', async () => {
    const llm = scripted([JSON.stringify({ ...TINY_SPEC, unsupported: 'x' }), TINY_JSON]);
    const r = await generateScene('x', llm);
    expect(llm.calls).toHaveLength(2); // went through validation, not the escape hatch
    expect(r.attempts[0]!.ok).toBe(false);
  });

  it.each(['refusal', 'guardrail_intervened', 'content_filtered'])(
    'does not retry after a %s stop',
    async (stopReason) => {
      const llm = scripted([{ text: '', stopReason }]);
      const r = await generateScene('x', llm);
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.code).toBe('UNSUPPORTED_REQUEST');
      expect(llm.calls).toHaveLength(1);
    },
  );

  it('clamps the attempt budget to 1..4', async () => {
    const many = scripted(['bad']);
    await generateScene('x', many, { maxAttempts: 99 });
    expect(many.calls).toHaveLength(4);

    const none = scripted(['bad']);
    await generateScene('x', none, { maxAttempts: 0 });
    expect(none.calls).toHaveLength(1);
  });

  it('lets provider errors propagate to the caller', async () => {
    const llm = scripted([new LlmError('throttled', 'Bedrock call failed: ThrottlingException')]);
    await expect(generateScene('x', llm)).rejects.toBeInstanceOf(LlmError);
  });
});

describe('generateScene — conversation', () => {
  it('replays provider content blocks unchanged (REQ-PRM-006)', async () => {
    const provider = [{ reasoningContent: { reasoningText: { text: 'hmm', signature: 'sig' } } }, { text: 'nope' }];
    const llm = scripted([{ text: 'nope', provider }, TINY_JSON]);
    await generateScene('x', llm);

    const replayed = llm.calls[1]![1] as Extract<Turn, { role: 'assistant' }>;
    expect(replayed.role).toBe('assistant');
    expect(replayed.provider).toEqual(provider);
  });

  it('PROP-GEN-004: every call sees the previous history unchanged, plus one reply and one repair', async () => {
    await fc.assert(
      fc.asyncProperty(fc.array(fc.string({ maxLength: 80 }), { minLength: 1, maxLength: 4 }), async (replies) => {
        // Only invalid replies, so all four attempts happen.
        const safe = replies.map((s) => `x${s.replace(/[{}]/g, '')}`);
        const llm = scripted(safe);
        await generateScene('prompt', llm, { maxAttempts: 4 });

        for (let i = 1; i < llm.calls.length; i++) {
          const prev = llm.calls[i - 1]!;
          const cur = llm.calls[i]!;
          expect(cur.slice(0, prev.length)).toEqual(prev);
          expect(cur).toHaveLength(prev.length + 2);
          expect(cur[prev.length]!.role).toBe('assistant');
          expect(cur[prev.length + 1]!.role).toBe('user');
        }
      }),
      { numRuns: 100 },
    );
  });
});

describe('generateScene — properties', () => {
  const mutated = fc.oneof(
    fc.constant(TINY_JSON),
    fc.string({ maxLength: 120 }),
    fc.json(),
    fc.integer({ min: -5, max: 5000 }).map((n) => JSON.stringify({ ...TINY_SPEC, frameCount: n })),
    fc.double({ noNaN: true }).map((n) => JSON.stringify({ ...TINY_SPEC, seed: n })),
    fc.constant('{"unsupported":"no"}'),
  );

  it('PROP-GEN-002/003: any success is sound, and calls never exceed the budget', async () => {
    await fc.assert(
      fc.asyncProperty(fc.array(mutated, { minLength: 1, maxLength: 5 }), fc.integer({ min: 0, max: 6 }), async (replies, budget) => {
        const llm = scripted(replies);
        const r = await generateScene('x', llm, { maxAttempts: budget });

        expect(llm.calls.length).toBeLessThanOrEqual(Math.min(4, Math.max(1, budget)));
        expect(r.attempts.length).toBeLessThanOrEqual(llm.calls.length);

        if (r.ok) {
          expect(validateSceneSpec(r.sceneSpec).diagnostics).toEqual([]);
          const c = compile(r.sceneSpec, { format: 'cws' });
          expect(c.swfBytes).not.toBeNull();
          expect(c.diagnostics.filter((d) => d.severity === 'error')).toEqual([]);
          expect(c.hash).toBe(r.hash);
        }
      }),
      { numRuns: 150 },
    );
  });
});
