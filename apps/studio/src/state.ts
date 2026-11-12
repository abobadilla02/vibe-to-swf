import type { Diagnostic, Manifest } from '@vts/scene';
import type { Attempt } from './lib/generate-client';
import type { Format } from './worker/protocol';

export type Status = 'idle' | 'generating' | 'compiling' | 'ready' | 'error';
export type Source = 'example' | 'generated' | 'edited';

/** A diagnostic that may also point at a raw text offset (JSON syntax errors have no pointer). */
export type UiDiagnostic = Diagnostic & { offset?: number };

export interface Build {
  bytes: Uint8Array;
  hash: string;
  manifest: Manifest;
  format: Format;
  /** The exact editor text that produced these bytes. */
  specText: string;
}

export interface UiError {
  kind: string;
  message: string;
}

export interface State {
  status: Status;
  source: Source;
  /** Used for the download file name and the preview description. */
  name: string;
  prompt: string;
  specText: string;
  format: Format;
  build: Build | null;
  diagnostics: UiDiagnostic[];
  attempts: Attempt[];
  /** What the server compiled for the generated spec, for the determinism check. */
  server: { hash: string; specText: string } | null;
  error: UiError | null;
}

export const initialState: State = {
  status: 'idle',
  source: 'example',
  name: '',
  prompt: '',
  specText: '',
  format: 'cws',
  build: null,
  diagnostics: [],
  attempts: [],
  server: null,
  error: null,
};

export type Action =
  | { type: 'setPrompt'; prompt: string }
  | { type: 'editSpec'; text: string }
  | { type: 'setFormat'; format: Format }
  | { type: 'loadExample'; specText: string; name: string }
  | { type: 'generateStart' }
  | { type: 'generateOk'; specText: string; name: string; server: { hash: string; specText: string }; attempts: Attempt[] }
  | { type: 'generateFail'; error: UiError; attempts: Attempt[]; lastSpecText: string | null }
  | { type: 'generateCancelled' }
  | { type: 'compileStart' }
  | { type: 'compileOk'; build: Build; diagnostics: Diagnostic[] }
  | { type: 'compileFail'; diagnostics: UiDiagnostic[] };

export function reducer(state: State, action: Action): State {
  switch (action.type) {
    case 'setPrompt':
      return { ...state, prompt: action.prompt };

    case 'editSpec':
      return { ...state, specText: action.text, source: 'edited' };

    case 'setFormat':
      return { ...state, format: action.format };

    case 'loadExample':
      return {
        ...state,
        status: 'compiling',
        source: 'example',
        name: action.name,
        specText: action.specText,
        server: null,
        attempts: [],
        diagnostics: [],
        error: null,
      };

    case 'generateStart':
      // Keep the previous build visible while the model works.
      return { ...state, status: 'generating', attempts: [], diagnostics: [], error: null };

    case 'generateOk':
      return {
        ...state,
        status: 'compiling',
        source: 'generated',
        name: action.name,
        specText: action.specText,
        server: action.server,
        attempts: action.attempts,
        diagnostics: [],
        error: null,
      };

    case 'generateFail': {
      const last = action.attempts.at(-1);
      return {
        ...state,
        status: 'error',
        error: action.error,
        attempts: action.attempts,
        server: null,
        // Hand the model's last attempt to the user, with its problems, so they can fix it.
        ...(action.lastSpecText === null
          ? { diagnostics: [] }
          : { specText: action.lastSpecText, source: 'edited' as const, diagnostics: last?.diagnostics ?? [] }),
      };
    }

    case 'generateCancelled':
      return { ...state, status: state.build === null ? 'idle' : 'ready', error: null };

    case 'compileStart':
      return { ...state, status: 'compiling', error: null };

    case 'compileOk':
      return { ...state, status: 'ready', build: action.build, diagnostics: action.diagnostics, error: null };

    case 'compileFail': {
      const first = action.diagnostics.find((d) => d.severity === 'error') ?? action.diagnostics[0];
      return {
        ...state,
        status: 'error',
        diagnostics: action.diagnostics,
        error: { kind: 'compile', message: first ? first.message : 'The spec could not be compiled.' },
      };
    }
  }
}

export type HashCheck = 'match' | 'mismatch' | 'na';

/**
 * Compare the browser's bytes with the server's for the generated spec (REQ-STU-009).
 * Only meaningful when the build came from exactly the text the server compiled,
 * and in CWS, which is the format the server hashes.
 */
export function hashCheck(state: State): HashCheck {
  const { build, server } = state;
  if (build === null || server === null) return 'na';
  if (build.format !== 'cws' || build.specText !== server.specText) return 'na';
  return build.hash === server.hash ? 'match' : 'mismatch';
}

export function statusMessage(state: State): string {
  switch (state.status) {
    case 'idle':
      return 'Ready. Describe an animation, or load an example.';
    case 'generating':
      return 'Generating your scene. This can take a few seconds.';
    case 'compiling':
      return 'Compiling in your browser.';
    case 'ready':
      return state.build === null
        ? 'Ready.'
        : `Ready: ${state.name || 'scene'}, ${formatBytes(state.build.bytes.byteLength)} ${state.build.format.toUpperCase()}.`;
    case 'error':
      return state.error?.message ?? 'Something went wrong.';
  }
}

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} bytes`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(2)} MB`;
}
