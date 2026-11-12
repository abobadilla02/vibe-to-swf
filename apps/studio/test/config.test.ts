import * as fc from 'fast-check';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { loadConfig, type RuntimeConfig } from '../src/config';

const FALLBACK: RuntimeConfig = { generateUrl: 'http://localhost:9000/generate', apiKey: 'dev-key' };

const respond = (status: number, body: string, contentType = 'application/json') =>
  (async () => new Response(body, { status, headers: { 'content-type': contentType } })) as unknown as typeof fetch;
const json = (value: unknown) => respond(200, JSON.stringify(value));

describe('loadConfig — the file wins', () => {
  it('uses the values from config.json', async () => {
    const out = await loadConfig(FALLBACK, json({ generateUrl: 'https://x.lambda-url.us-east-1.on.aws/generate', apiKey: 'prod-key' }));
    expect(out).toEqual({ generateUrl: 'https://x.lambda-url.us-east-1.on.aws/generate', apiKey: 'prod-key' });
  });

  it('overrides field by field: a missing field keeps the build-time value', async () => {
    expect(await loadConfig(FALLBACK, json({ apiKey: 'only-key' }))).toEqual({ generateUrl: FALLBACK.generateUrl, apiKey: 'only-key' });
    expect(await loadConfig(FALLBACK, json({ generateUrl: 'https://a.example/generate' }))).toEqual({
      generateUrl: 'https://a.example/generate',
      apiKey: 'dev-key',
    });
  });

  it('trims whitespace', async () => {
    const out = await loadConfig(FALLBACK, json({ generateUrl: '  https://a.example/generate  ', apiKey: ' k ' }));
    expect(out).toEqual({ generateUrl: 'https://a.example/generate', apiKey: 'k' });
  });

  it('requests ./config.json without using the HTTP cache', async () => {
    let seen: { url: string; init: RequestInit } | undefined;
    const spy = (async (url: string, init: RequestInit) => {
      seen = { url, init };
      return new Response('{}');
    }) as unknown as typeof fetch;
    await loadConfig(FALLBACK, spy);
    expect(seen!.url).toBe('./config.json');
    expect(seen!.init.cache).toBe('no-store');
  });
});

describe('loadConfig — anything wrong means "use the fallback"', () => {
  it.each([
    ['a 404', respond(404, 'not found', 'text/plain')],
    ['a 500', respond(500, '{"generateUrl":"https://a.example"}')],
    ['index.html served for a missing file', respond(200, '<!doctype html><html></html>', 'text/html')],
    ['an empty body', respond(200, '')],
    ['a JSON array', json([1, 2])],
    ['JSON null', json(null)],
    ['a JSON string', json('hello')],
  ])('%s', async (_name, fetchImpl) => {
    expect(await loadConfig(FALLBACK, fetchImpl)).toEqual(FALLBACK);
  });

  it('a network error', async () => {
    const down = (async () => {
      throw new TypeError('Failed to fetch');
    }) as unknown as typeof fetch;
    expect(await loadConfig(FALLBACK, down)).toEqual(FALLBACK);
  });

  it.each([
    ['javascript:alert(1)'],
    ['data:text/plain,hi'],
    ['file:///etc/passwd'],
    ['not a url'],
    [''],
  ])('refuses the generateUrl %j and keeps the fallback URL', async (bad) => {
    const out = await loadConfig(FALLBACK, json({ generateUrl: bad, apiKey: 'k' }));
    expect(out.generateUrl).toBe(FALLBACK.generateUrl);
    expect(out.apiKey).toBe('k');
  });

  it('ignores fields of the wrong type', async () => {
    expect(await loadConfig(FALLBACK, json({ generateUrl: 5, apiKey: { a: 1 } }))).toEqual(FALLBACK);
  });

  it('with an empty fallback and no file, generation stays disabled', async () => {
    const empty: RuntimeConfig = { generateUrl: '', apiKey: '' };
    expect(await loadConfig(empty, respond(404, ''))).toEqual(empty);
  });
});

describe('loadConfig — never waits forever', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('aborts a hung request after the timeout and uses the fallback', async () => {
    const hung = ((_url: string, init: RequestInit) =>
      new Promise((_resolve, reject) => {
        init.signal!.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
      })) as unknown as typeof fetch;

    const pending = loadConfig(FALLBACK, hung, './config.json', 3000);
    await vi.advanceTimersByTimeAsync(3000);
    expect(await pending).toEqual(FALLBACK);
  });
});

describe('loadConfig — property', () => {
  it('for any JSON body the result is two strings and loading never throws', async () => {
    await fc.assert(
      fc.asyncProperty(fc.jsonValue(), async (body) => {
        const out = await loadConfig(FALLBACK, json(body));
        expect(typeof out.generateUrl).toBe('string');
        expect(typeof out.apiKey).toBe('string');
        // The URL is either the safe fallback or an http(s) URL.
        expect(out.generateUrl === FALLBACK.generateUrl || /^https?:\/\//.test(out.generateUrl)).toBe(true);
      }),
      { numRuns: 300 },
    );
  });
});
