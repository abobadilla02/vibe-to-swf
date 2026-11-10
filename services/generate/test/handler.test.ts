import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { createHandler, MAX_BODY_BYTES, type HttpEvent } from '../src/handler.js';
import { LlmError, type LlmClient } from '../src/llm.js';
import { scripted, TINY_JSON, TINY_SPEC, type Scripted } from './helpers.js';

const KEY = 'test-key-8f3a';

function setup(script: readonly Scripted[] = [TINY_JSON], env: Record<string, string | undefined> = {}) {
  const llm = scripted(script);
  const logs: Record<string, unknown>[] = [];
  const handler = createHandler({
    env: { API_KEY: KEY, ...env },
    llm,
    log: (e) => logs.push(e),
  });
  return { handler, llm, logs };
}

const post = (body: unknown, over: Partial<HttpEvent> = {}): HttpEvent => ({
  rawPath: '/generate',
  requestContext: { http: { method: 'POST' } },
  headers: { 'x-api-key': KEY, 'content-type': 'application/json' },
  body: typeof body === 'string' ? body : JSON.stringify(body),
  ...over,
});

const json = (r: { body: string }) => JSON.parse(r.body) as Record<string, any>;

describe('handler — success', () => {
  it('returns 200 with spec, hash, manifest, attempts and model', async () => {
    const { handler } = setup();
    const r = await handler(post({ prompt: 'pink dots' }));

    expect(r.statusCode).toBe(200);
    expect(r.headers['content-type']).toBe('application/json');
    expect(r.headers['cache-control']).toBe('no-store');
    const body = json(r);
    expect(body.sceneSpec).toEqual(TINY_SPEC);
    expect(body.hash).toMatch(/^[0-9a-f]{64}$/);
    expect(body.manifest).toMatchObject({ layerCount: 1, frameCount: 6 });
    expect(body.attempts).toEqual([{ attempt: 1, ok: true, diagnostics: [] }]);
    expect(body.model).toBe('global.anthropic.claude-sonnet-5-5');
  });

  it('accepts an API Gateway v1 event with mixed-case headers and a stage-less path', async () => {
    const { handler } = setup();
    const r = await handler({
      httpMethod: 'POST',
      path: '/generate/',
      headers: { 'X-Api-Key': KEY },
      body: JSON.stringify({ prompt: 'x' }),
    });
    expect(r.statusCode).toBe(200);
  });

  it('accepts a base64-encoded body', async () => {
    const { handler } = setup();
    const body = Buffer.from(JSON.stringify({ prompt: 'x' })).toString('base64');
    expect((await handler(post(body, { isBase64Encoded: true }))).statusCode).toBe(200);
  });

  it('accepts a prompt of exactly 500 characters, counting emoji as one', async () => {
    const { handler } = setup();
    expect((await handler(post({ prompt: '🌧'.repeat(500) }))).statusCode).toBe(200);
  });

  it('uses MAX_ATTEMPTS from the environment', async () => {
    const { handler, llm } = setup(['bad'], { MAX_ATTEMPTS: '2' });
    const r = await handler(post({ prompt: 'x' }));
    expect(r.statusCode).toBe(422);
    expect(llm.calls).toHaveLength(2);
  });
});

describe('handler — CORS', () => {
  it('answers OPTIONS with 204 and no auth', async () => {
    const { handler, llm } = setup();
    const r = await handler({ requestContext: { http: { method: 'OPTIONS' } }, rawPath: '/generate' });
    expect(r.statusCode).toBe(204);
    expect(r.body).toBe('');
    expect(r.headers['access-control-allow-origin']).toBe('*');
    expect(r.headers['access-control-allow-headers']).toContain('x-api-key');
    expect(llm.calls).toHaveLength(0);
  });

  it('uses ALLOWED_ORIGIN and varies on origin', async () => {
    const { handler } = setup([TINY_JSON], { ALLOWED_ORIGIN: 'https://studio.example' });
    const r = await handler(post({ prompt: 'x' }));
    expect(r.headers['access-control-allow-origin']).toBe('https://studio.example');
    expect(r.headers.vary).toBe('origin');
  });

  it('adds CORS headers to error responses too', async () => {
    const { handler } = setup();
    const r = await handler(post({ prompt: 'x' }, { headers: {} }));
    expect(r.statusCode).toBe(401);
    expect(r.headers['access-control-allow-origin']).toBe('*');
  });
});

describe('handler — authentication', () => {
  it.each([
    ['missing', {}],
    ['wrong', { 'x-api-key': 'nope' }],
    ['empty', { 'x-api-key': '' }],
    ['a prefix of the real key', { 'x-api-key': KEY.slice(0, -1) }],
    ['the real key plus a suffix', { 'x-api-key': `${KEY}x` }],
  ])('rejects a %s key with 401 and never calls the model', async (_name, headers) => {
    const { handler, llm } = setup();
    const r = await handler(post({ prompt: 'x' }, { headers }));
    expect(r.statusCode).toBe(401);
    expect(json(r).error.code).toBe('UNAUTHORIZED');
    expect(llm.calls).toHaveLength(0);
  });

  it('fails closed with 500 when API_KEY is unset, without naming the variable', async () => {
    const { handler, llm, logs } = setup([TINY_JSON], { API_KEY: undefined });
    const r = await handler(post({ prompt: 'x' }, { headers: { 'x-api-key': 'anything' } }));
    expect(r.statusCode).toBe(500);
    expect(json(r).error.code).toBe('INTERNAL');
    expect(r.body).not.toContain('API_KEY');
    expect(llm.calls).toHaveLength(0);
    expect(JSON.stringify(logs)).toContain('API_KEY is not set'); // the operator still sees why
  });
});

describe('handler — request validation', () => {
  it('404 for another path, 405 for another method', async () => {
    const { handler } = setup();
    expect((await handler(post({ prompt: 'x' }, { rawPath: '/other' }))).statusCode).toBe(404);
    const get = post({ prompt: 'x' }, { requestContext: { http: { method: 'GET' } } });
    const r = await handler(get);
    expect(r.statusCode).toBe(405);
    expect(json(r).error.code).toBe('METHOD_NOT_ALLOWED');
  });

  it('413 for a body over the limit', async () => {
    const { handler, llm } = setup();
    const r = await handler(post({ prompt: 'x'.repeat(MAX_BODY_BYTES) }));
    expect(r.statusCode).toBe(413);
    expect(json(r).error.code).toBe('PAYLOAD_TOO_LARGE');
    expect(llm.calls).toHaveLength(0);
  });

  it.each([
    ['invalid JSON', '{nope'],
    ['an empty body', ''],
    ['a JSON array', '[]'],
    ['a missing prompt', '{}'],
    ['a non-string prompt', '{"prompt": 5}'],
    ['a blank prompt', '{"prompt": "   "}'],
  ])('400 for %s', async (_name, body) => {
    const { handler, llm } = setup();
    const r = await handler(post(body));
    expect(r.statusCode).toBe(400);
    expect(json(r).error.code).toBe('BAD_REQUEST');
    expect(llm.calls).toHaveLength(0);
  });

  it('400 for a prompt over 500 characters', async () => {
    const { handler } = setup();
    const r = await handler(post({ prompt: 'x'.repeat(501) }));
    expect(r.statusCode).toBe(400);
    expect(json(r).error.message).toContain('500');
  });
});

describe('handler — generation failures', () => {
  it('422 SPEC_INVALID carries attempts and the last spec so it can be fixed by hand', async () => {
    const bad = JSON.stringify({ ...TINY_SPEC, frameCount: 0 });
    const { handler } = setup([bad]);
    const r = await handler(post({ prompt: 'x' }));

    expect(r.statusCode).toBe(422);
    const body = json(r);
    expect(body.error.code).toBe('SPEC_INVALID');
    expect(body.attempts).toHaveLength(3);
    expect(body.attempts[0].diagnostics[0].path).toBe('/frameCount');
    expect(body.lastSceneSpec).toEqual({ ...TINY_SPEC, frameCount: 0 });
  });

  it('422 UNSUPPORTED_REQUEST relays the model reason', async () => {
    const { handler } = setup(['{"unsupported":"Audio cannot be drawn."}']);
    const r = await handler(post({ prompt: 'sing' }));
    expect(r.statusCode).toBe(422);
    expect(json(r).error).toEqual({ code: 'UNSUPPORTED_REQUEST', message: 'Audio cannot be drawn.' });
  });

  it('429 when the model is throttled', async () => {
    const { handler } = setup([new LlmError('throttled', 'Bedrock call failed: ThrottlingException')]);
    const r = await handler(post({ prompt: 'x' }));
    expect(r.statusCode).toBe(429);
    expect(json(r).error.code).toBe('RATE_LIMITED');
  });

  it('502 for any other provider failure, without leaking upstream text', async () => {
    const secret = 'arn:aws:bedrock:us-east-1:123456789012:inference-profile/secret';
    const { handler, logs } = setup([new LlmError('upstream', `Bedrock call failed: AccessDenied ${secret}`)]);
    const r = await handler(post({ prompt: 'x' }));
    expect(r.statusCode).toBe(502);
    expect(json(r).error.code).toBe('UPSTREAM_ERROR');
    expect(r.body).not.toContain(secret);
    expect(JSON.stringify(logs)).toContain('AccessDenied'); // but operators can see it
  });

  it('500 INTERNAL for an unexpected error, with a generic body', async () => {
    const { handler } = setup([new TypeError('boom: internal detail')]);
    const r = await handler(post({ prompt: 'x' }));
    expect(r.statusCode).toBe(500);
    expect(r.body).not.toContain('boom');
    expect(json(r).error.code).toBe('INTERNAL');
  });
});

describe('handler — secrets and logs (REQ-SEC-003)', () => {
  it('never logs the prompt or the API key', async () => {
    const prompt = 'a very distinctive prompt about aardvarks';
    const { handler, logs } = setup([TINY_JSON]);
    await handler(post({ prompt }));
    await handler(post({ prompt }, { headers: { 'x-api-key': 'wrong-but-logged?' } }));

    const text = JSON.stringify(logs);
    expect(text).not.toContain(prompt);
    expect(text).not.toContain('aardvarks');
    expect(text).not.toContain(KEY);
    expect(text).not.toContain('wrong-but-logged');
    expect(logs[0]).toMatchObject({ event: 'generate', ok: true, promptChars: prompt.length, attempts: 1 });
  });

  it('never echoes the API key in any response', async () => {
    const { handler } = setup([TINY_JSON]);
    for (const e of [post({ prompt: 'x' }), post('{bad'), post({ prompt: 'x' }, { headers: {} })]) {
      expect((await handler(e)).body).not.toContain(KEY);
    }
  });
});

describe('handler — PROP-GEN-005', () => {
  const ALLOWED = new Set([200, 204, 400, 401, 404, 405, 413, 422, 429, 500, 502]);

  const events = fc.record({
    rawPath: fc.option(fc.oneof(fc.constant('/generate'), fc.string({ maxLength: 20 })), { nil: undefined }),
    httpMethod: fc.option(fc.constantFrom('POST', 'GET', 'OPTIONS', 'PUT', 'post', ''), { nil: undefined }),
    headers: fc.option(
      fc.dictionary(fc.constantFrom('x-api-key', 'X-API-KEY', 'content-type', 'origin'), fc.oneof(fc.constant(KEY), fc.string({ maxLength: 30 }))),
      { nil: null },
    ),
    body: fc.option(
      fc.oneof(
        fc.string({ maxLength: 120 }),
        fc.json(),
        fc.string({ maxLength: 60 }).map((p) => JSON.stringify({ prompt: p })),
        fc.string({ maxLength: 60 }).map((p) => Buffer.from(JSON.stringify({ prompt: p })).toString('base64')),
      ),
      { nil: null },
    ),
    isBase64Encoded: fc.option(fc.boolean(), { nil: undefined }),
  });

  it('never throws, and always returns a known status with a JSON body', async () => {
    const llm: LlmClient = { complete: async () => ({ text: TINY_JSON }) };
    const handler = createHandler({ env: { API_KEY: KEY }, llm, log: () => {} });

    await fc.assert(
      fc.asyncProperty(events, async (event) => {
        const r = await handler(event as HttpEvent);
        expect(ALLOWED.has(r.statusCode), String(r.statusCode)).toBe(true);
        expect(typeof r.headers['access-control-allow-origin']).toBe('string');
        if (r.statusCode !== 204) expect(() => JSON.parse(r.body)).not.toThrow();
        expect(r.body).not.toContain(KEY);
      }),
      { numRuns: 400 },
    );
  });
});
