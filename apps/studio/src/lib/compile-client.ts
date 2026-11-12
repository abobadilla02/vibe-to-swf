import type { Diagnostic, Manifest } from '@vts/scene';
import type { CompileRequest, CompileResponse, Format } from '../worker/protocol';

/** The slice of the Worker API we use, so tests can pass a fake. */
export interface WorkerLike {
  postMessage(message: CompileRequest): void;
  terminate(): void;
  onmessage: ((event: { data: CompileResponse }) => void) | null;
  onerror: ((event: { message?: string }) => void) | null;
}

export type CompileOutcome =
  | { ok: true; bytes: Uint8Array; hash: string; manifest: Manifest; diagnostics: Diagnostic[] }
  | {
      ok: false;
      /** True when a newer request replaced this one; the caller should ignore it. */
      superseded: boolean;
      diagnostics: Diagnostic[];
    };

export const DEFAULT_TIMEOUT_MS = 20_000;

const failure = (code: string, message: string): CompileOutcome => ({
  ok: false,
  superseded: false,
  diagnostics: [{ severity: 'error', code, message, path: '/' }],
});

interface Pending {
  id: number;
  resolve: (outcome: CompileOutcome) => void;
  timer: ReturnType<typeof setTimeout>;
}

/**
 * Compiles in a Web Worker with three guarantees:
 *  - latest wins (REQ-WRK-002): a new request abandons the running one
 *  - a hung compile is cut off after `timeoutMs` (REQ-WRK-003)
 *  - after any abandonment or crash the next request gets a fresh worker
 *
 * Abandoning means terminating the worker, so stale work never delays the
 * newest request.
 */
export class CompileClient {
  private worker: WorkerLike | null = null;
  private pending: Pending | null = null;
  private nextId = 1;

  constructor(
    private readonly createWorker: () => WorkerLike,
    private readonly timeoutMs: number = DEFAULT_TIMEOUT_MS,
  ) {}

  compile(spec: unknown, format: Format): Promise<CompileOutcome> {
    if (this.pending !== null) {
      this.settle({ ok: false, superseded: true, diagnostics: [] });
      this.dropWorker();
    }

    const id = this.nextId++;
    const worker = this.ensureWorker();

    return new Promise<CompileOutcome>((resolve) => {
      const timer = setTimeout(() => {
        if (this.pending?.id !== id) return;
        this.settle(
          failure('COMPILE_TIMEOUT', `Compiling took longer than ${Math.round(this.timeoutMs / 1000)} seconds and was stopped. Try fewer frames or elements.`),
        );
        this.dropWorker();
      }, this.timeoutMs);

      this.pending = { id, resolve, timer };
      worker.postMessage({ id, spec, format });
    });
  }

  dispose(): void {
    this.settle({ ok: false, superseded: true, diagnostics: [] });
    this.dropWorker();
  }

  private ensureWorker(): WorkerLike {
    if (this.worker === null) {
      const worker = this.createWorker();
      worker.onmessage = (event) => this.handleMessage(event.data);
      worker.onerror = (event) => {
        this.settle(failure('COMPILE_FAILED', `The compile worker crashed${event.message ? `: ${event.message}` : ''}.`));
        this.dropWorker();
      };
      this.worker = worker;
    }
    return this.worker;
  }

  private handleMessage(response: CompileResponse): void {
    // Late answers from an abandoned request carry an old id and are ignored.
    if (this.pending === null || this.pending.id !== response.id) return;
    this.settle(
      response.ok
        ? { ok: true, bytes: response.bytes, hash: response.hash, manifest: response.manifest, diagnostics: response.diagnostics }
        : { ok: false, superseded: false, diagnostics: response.diagnostics },
    );
  }

  private settle(outcome: CompileOutcome): void {
    const pending = this.pending;
    if (pending === null) return;
    clearTimeout(pending.timer);
    this.pending = null;
    pending.resolve(outcome);
  }

  private dropWorker(): void {
    this.worker?.terminate();
    this.worker = null;
  }
}
