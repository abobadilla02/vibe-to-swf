/// Runs compile() off the main thread (REQ-WRK-001). No network, no DOM.
import { compile, type SceneSpec } from '@vts/scene';
import type { CompileRequest, CompileResponse } from './protocol';

interface WorkerScope {
  onmessage: ((event: MessageEvent<CompileRequest>) => void) | null;
  postMessage(message: CompileResponse, transfer: Transferable[]): void;
}
const scope = self as unknown as WorkerScope;

scope.onmessage = (event) => {
  const { id, spec, format } = event.data;
  try {
    const result = compile(spec as SceneSpec, { format });
    if (result.swfBytes === null || result.hash === null) {
      scope.postMessage({ id, ok: false, diagnostics: result.diagnostics }, []);
      return;
    }
    // Transfer, not copy: the bytes can be hundreds of kilobytes.
    scope.postMessage(
      { id, ok: true, bytes: result.swfBytes, hash: result.hash, manifest: result.manifest, diagnostics: result.diagnostics },
      [result.swfBytes.buffer],
    );
  } catch (e) {
    const detail = e instanceof Error ? e.message.slice(0, 300) : 'unknown error';
    scope.postMessage(
      { id, ok: false, diagnostics: [{ severity: 'error', code: 'COMPILE_FAILED', message: `Compile failed: ${detail}`, path: '/' }] },
      [],
    );
  }
};
