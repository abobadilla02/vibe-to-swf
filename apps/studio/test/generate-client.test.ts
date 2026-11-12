import { describe, expect, it } from 'vitest';
import { requestScene, type GenerateConfig } from '../src/lib/generate-client';

const cfg: GenerateConfig = { url: 'https://gen.example/generate', apiKey: 'k-123' };

const reply = (status: number, body: unknown, raw = false) =>
  (async () => new Response(raw ? String(body) : JSON.stringify(body), { status })) as unknown as typeof fetch;

const SPEC = { version: '1.0', seed: 1 };
const manifest = { frameCount: 6, byteSize: 100 };

describe('requestScene — request', () => {
  it('POSTs the prompt as JSON with the API key header', async () => {
    let seen: { url: string; init: RequestInit } | undefined;
    const spy = (async (url: string, init: RequestInit) => {
      seen = { url, init };
      return new Response(JSON.stringify({ sceneSpec: SPEC, hash: 'abc', manifest, attempts: [], model: 'm' }));
    }) as unknown as typeof fetch;

    await requestScene('falling snow', cfg, spy);
    expect(seen!.url).toBe('https://gen.example/generate');
    expect(seen!.init.method).toBe('POST');
    expect(seen!.init.headers).toEqual({ 'content-type': 'application/json', 'x-api-key': 'k-123' });
    expect(JSON.parse(seen!.init.body as string)).toEqual({ prompt: 'falling snow' });
  });

  it('is misconfigured, without any network call, when no URL is set', async () => {
    let called = false;
    const spy = (async () => ((called = true), new Response('{}'))) as unknown as typeof fetch;
    const out = await requestScene('x', { url: '', apiKey: '' }, spy);
    expect(called).toBe(false);
    expect(out).toMatchObject({ ok: false, kind: 'misconfigured' });
  });
});

describe('requestScene — success', () => {
  it('returns the spec, server hash, manifest and attempts', async () => {
    const attempts = [{ attempt: 1, ok: true, diagnostics: [] }];
    const out = await requestScene('x', cfg, reply(200, { sceneSpec: SPEC, hash: 'abc', manifest, attempts, model: 'global.m' }));
    expect(out).toEqual({ ok: true, sceneSpec: SPEC, hash: 'abc', manifest, attempts, model: 'global.m' });
  });

  it('treats a 200 with an unreadable body as unavailable', async () => {
    expect(await requestScene('x', cfg, reply(200, { nope: 1 }))).toMatchObject({ ok: false, kind: 'unavailable' });
    expect(await requestScene('x', cfg, reply(200, 'not json', true))).toMatchObject({ ok: false, kind: 'unavailable' });
  });
});

describe('requestScene — errors map to plain messages (REQ-STU-010)', () => {
  const failure = async (status: number, body: unknown, raw = false) => {
    const out = await requestScene('x', cfg, reply(status, body, raw));
    if (out.ok) throw new Error('expected a failure');
    return out;
  };

  it('401 -> unauthorized', async () => {
    const out = await failure(401, { error: { code: 'UNAUTHORIZED', message: 'Missing or invalid API key.' } });
    expect(out.kind).toBe('unauthorized');
    expect(out.message).toMatch(/API key/);
  });

  it('422 SPEC_INVALID -> invalid, carrying attempts and the last spec for hand repair', async () => {
    const attempts = [{ attempt: 1, ok: false, diagnostics: [{ severity: 'error', code: 'C', message: 'm', path: '/frameCount' }] }];
    const out = await failure(422, { error: { code: 'SPEC_INVALID', message: 'No valid Scene Spec' }, attempts, lastSceneSpec: { frameCount: 0 } });
    expect(out.kind).toBe('invalid');
    expect(out.attempts).toEqual(attempts);
    expect(out.lastSceneSpec).toEqual({ frameCount: 0 });
  });

  it('422 UNSUPPORTED_REQUEST -> unsupported, relaying the model reason', async () => {
    const out = await failure(422, { error: { code: 'UNSUPPORTED_REQUEST', message: 'Audio cannot be drawn.' } });
    expect(out.kind).toBe('unsupported');
    expect(out.message).toContain('Audio cannot be drawn.');
  });

  it('429 -> rate_limited', async () => {
    expect((await failure(429, { error: { code: 'RATE_LIMITED', message: 'x' } })).kind).toBe('rate_limited');
  });

  it('400 and 413 -> bad_request, using the server message', async () => {
    expect(await failure(400, { error: { code: 'BAD_REQUEST', message: 'Prompt must be at most 500 characters.' } })).toMatchObject({
      kind: 'bad_request',
      message: 'Prompt must be at most 500 characters.',
    });
    expect((await failure(413, {})).kind).toBe('bad_request');
  });

  it.each([500, 502, 503, 504])('%i -> unavailable, even with an HTML body from a gateway', async (status) => {
    expect((await failure(status, '<html>Bad gateway</html>', true)).kind).toBe('unavailable');
  });

  it('a network failure -> offline', async () => {
    const down = (async () => {
      throw new TypeError('Failed to fetch');
    }) as unknown as typeof fetch;
    expect(await requestScene('x', cfg, down)).toMatchObject({ ok: false, kind: 'offline' });
  });

  it('an aborted request -> cancelled', async () => {
    const aborted = (async () => {
      throw new DOMException('aborted', 'AbortError');
    }) as unknown as typeof fetch;
    expect(await requestScene('x', cfg, aborted)).toMatchObject({ ok: false, kind: 'cancelled' });
  });

  it('never exposes raw server text for unexpected statuses', async () => {
    const out = await failure(500, { error: { code: 'INTERNAL', message: 'arn:aws:secret' } });
    expect(out.message).not.toContain('arn:aws');
  });
});
