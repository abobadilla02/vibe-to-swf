import type { Diagnostic, Manifest } from '@vts/scene';

export type Format = 'fws' | 'cws';

export interface CompileRequest {
  id: number;
  spec: unknown;
  format: Format;
}

export type CompileResponse =
  | { id: number; ok: true; bytes: Uint8Array; hash: string; manifest: Manifest; diagnostics: Diagnostic[] }
  | { id: number; ok: false; diagnostics: Diagnostic[] };
