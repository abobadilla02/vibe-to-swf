import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CompileClient, type WorkerLike } from '../src/lib/compile-client';
import type { CompileRequest, CompileResponse } from '../src/worker/protocol';

/** A worker the test drives by hand. */
class FakeWorker implements WorkerLike {
  onmessage: WorkerLike['onmessage'] = null;
  onerror: WorkerLike['onerror'] = null;
  terminated = false;
  requests: CompileRequest[] = [];
  postMessage(message: CompileRequest): void {
    this.requests.push(message);
  }
  terminate(): void {
    this.terminated = true;
  }
  reply(response: CompileResponse): void {
    this.onmessage?.({ data: response });
  }
}

const manifest = {
  frameCount: 1, frameRate: 24, canvasWidthPt: 10, canvasHeightPt: 10,
  characterCount: 2, layerCount: 1, byteSize: 3,
};
const okReply = (id: number): CompileResponse => ({
  id, ok: true, bytes: new Uint8Array([1, 2, 3]), hash: 'h'.repeat(64), manifest, diagnostics: [],
});

let workers: FakeWorker[];
let client: CompileClient;

beforeEach(() => {
  vi.useFakeTimers();
  workers = [];
  client = new CompileClient(() => {
    const w = new FakeWorker();
    workers.push(w);
    return w;
  }, 1000);
});
afterEach(() => vi.useRealTimers());

describe('CompileClient', () => {
  it('sends the spec and format and resolves with the worker result', async () => {
    const p = client.compile({ a: 1 }, 'cws');
    expect(workers).toHaveLength(1);
    expect(workers[0]!.requests).toEqual([{ id: 1, spec: { a: 1 }, format: 'cws' }]);

    workers[0]!.reply(okReply(1));
    const out = await p;
    expect(out.ok).toBe(true);
    if (out.ok) expect(Array.from(out.bytes)).toEqual([1, 2, 3]);
  });

  it('resolves a failed compile with its diagnostics', async () => {
    const p = client.compile({}, 'fws');
    const diagnostics = [{ severity: 'error' as const, code: 'X', message: 'm', path: '/frameCount' }];
    workers[0]!.reply({ id: 1, ok: false, diagnostics });
    expect(await p).toEqual({ ok: false, superseded: false, diagnostics });
  });

  it('reuses one worker across sequential requests', async () => {
    const a = client.compile({}, 'cws');
    workers[0]!.reply(okReply(1));
    await a;
    const b = client.compile({}, 'cws');
    workers[0]!.reply(okReply(2));
    await b;
    expect(workers).toHaveLength(1);
    expect(workers[0]!.terminated).toBe(false);
  });

  it('latest wins: a newer request supersedes the running one and replaces its worker', async () => {
    const first = client.compile({ n: 1 }, 'cws');
    const second = client.compile({ n: 2 }, 'cws');

    expect(await first).toEqual({ ok: false, superseded: true, diagnostics: [] });
    expect(workers[0]!.terminated).toBe(true); // stale work is cut off, not waited for
    expect(workers).toHaveLength(2);

    workers[1]!.reply(okReply(2));
    expect((await second).ok).toBe(true);
  });

  it('ignores a late answer from an abandoned request', async () => {
    const first = client.compile({}, 'cws');
    const second = client.compile({}, 'cws');
    await first;

    workers[0]!.reply(okReply(1)); // arrives after being superseded
    workers[1]!.reply(okReply(2));
    const out = await second;
    expect(out.ok).toBe(true);
  });

  it('times out a hung compile, terminates the worker, and recovers with a fresh one', async () => {
    const p = client.compile({}, 'cws');
    vi.advanceTimersByTime(1000);

    const out = await p;
    expect(out.ok).toBe(false);
    if (!out.ok) {
      expect(out.superseded).toBe(false);
      expect(out.diagnostics[0]).toMatchObject({ code: 'COMPILE_TIMEOUT', severity: 'error' });
    }
    expect(workers[0]!.terminated).toBe(true);

    const next = client.compile({}, 'cws');
    expect(workers).toHaveLength(2);
    workers[1]!.reply(okReply(2));
    expect((await next).ok).toBe(true);
  });

  it('does not time out a request that finished in time', async () => {
    const p = client.compile({}, 'cws');
    workers[0]!.reply(okReply(1));
    await p;
    vi.advanceTimersByTime(5000);
    expect(workers[0]!.terminated).toBe(false);
  });

  it('turns a worker crash into a diagnostic and recovers', async () => {
    const p = client.compile({}, 'cws');
    workers[0]!.onerror?.({ message: 'boom' });
    const out = await p;
    expect(out.ok).toBe(false);
    if (!out.ok) expect(out.diagnostics[0]).toMatchObject({ code: 'COMPILE_FAILED' });
    expect(workers[0]!.terminated).toBe(true);
  });

  it('dispose settles a pending request as superseded and terminates the worker', async () => {
    const p = client.compile({}, 'cws');
    client.dispose();
    expect(await p).toEqual({ ok: false, superseded: true, diagnostics: [] });
    expect(workers[0]!.terminated).toBe(true);
  });
});
