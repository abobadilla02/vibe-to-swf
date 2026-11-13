/**
 * The four tools as plain functions. No MCP types here: server.ts adapts them.
 * All validation and compile logic comes from @vts/scene (REQ-MCP-010).
 */
import { inflateSync } from 'node:zlib';
import { compile, sha256Hex, validateSceneSpec, type Diagnostic, type Manifest, type SceneSpec } from '@vts/scene';
import { parseSwfStructure, type SwfStructure } from '@vts/swf-oracle';
import { MAX_OUTPUT_BASE64, MAX_SPEC_BYTES, MAX_SWF_BYTES } from './limits.js';

/** Input the tool cannot interpret at all (REQ-MCP-020). Becomes `isError: true`. */
export class ToolInputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ToolInputError';
  }
}

// ─── Input decoding ───────────────────────────────────────────────────────────

/** Accept a spec as a JSON value or as JSON text. */
export function decodeSpec(input: unknown): unknown {
  if (typeof input !== 'string') {
    let size: number;
    try {
      size = Buffer.byteLength(JSON.stringify(input) ?? '', 'utf8');
    } catch {
      throw new ToolInputError('The scene is not JSON-serializable.');
    }
    if (size > MAX_SPEC_BYTES) throw new ToolInputError(`The scene is larger than ${MAX_SPEC_BYTES} bytes.`);
    return input;
  }
  if (Buffer.byteLength(input, 'utf8') > MAX_SPEC_BYTES) {
    throw new ToolInputError(`The scene text is larger than ${MAX_SPEC_BYTES} bytes.`);
  }
  if (input.trim() === '') throw new ToolInputError('The scene text is empty.');
  try {
    return JSON.parse(input) as unknown;
  } catch (e) {
    throw new ToolInputError(`The scene text is not valid JSON: ${(e as Error).message}`);
  }
}

const BASE64 = /^[A-Za-z0-9+/]*={0,2}$/;

/** Decode strict base64 into bytes, checking the size before allocating. */
export function decodeBase64(input: string, what: string): Uint8Array {
  const text = input.replace(/\s+/g, '');
  if (text === '') throw new ToolInputError(`${what} is empty.`);
  if (!BASE64.test(text) || text.length % 4 === 1) throw new ToolInputError(`${what} is not valid base64.`);
  const approx = Math.floor((text.length * 3) / 4);
  if (approx > MAX_SWF_BYTES) throw new ToolInputError(`${what} is larger than ${MAX_SWF_BYTES} bytes.`);
  return new Uint8Array(Buffer.from(text, 'base64'));
}

// ─── validate_scene ───────────────────────────────────────────────────────────

export interface ValidateResult {
  valid: boolean;
  diagnostics: Diagnostic[];
}

export function validateScene(input: unknown): ValidateResult {
  const json = decodeSpec(input);
  const { spec, diagnostics } = validateSceneSpec(json);
  // `valid` follows the validator's own verdict: a spec is returned only when it passed.
  return { valid: spec !== null && !diagnostics.some((d) => d.severity === 'error'), diagnostics };
}

// ─── compile_scene ────────────────────────────────────────────────────────────

export interface CompileToolResult {
  ok: boolean;
  diagnostics: Diagnostic[];
  manifest?: Manifest;
  hash?: string;
  swfBase64?: string;
  /** Set when the file was produced but is too large to return inline. */
  omitted?: string;
}

export function compileScene(input: unknown, format: 'fws' | 'cws' = 'fws'): CompileToolResult {
  const json = decodeSpec(input);
  const result = compile(json as SceneSpec, { format });
  const diagnostics = [...result.diagnostics];
  if (result.swfBytes === null || diagnostics.some((d) => d.severity === 'error')) {
    return { ok: false, diagnostics };
  }

  // Never return a file the independent oracle rejects (REQ-MCP-012).
  const verdict = parseSwfStructure(result.swfBytes);
  if (!verdict.ok) {
    for (const message of verdict.errors) {
      diagnostics.push({ severity: 'error', code: 'ORACLE_REJECTED', path: '/', message });
    }
    return { ok: false, diagnostics };
  }

  const base: CompileToolResult = { ok: true, diagnostics, manifest: result.manifest, hash: result.hash ?? sha256Hex(result.swfBytes) };
  const swfBase64 = Buffer.from(result.swfBytes).toString('base64');
  if (swfBase64.length > MAX_OUTPUT_BASE64) {
    return { ...base, omitted: `The file is ${result.swfBytes.byteLength} bytes, too large to return inline.` };
  }
  return { ...base, swfBase64 };
}

// ─── inspect_swf ──────────────────────────────────────────────────────────────

export interface InspectResult {
  ok: boolean;
  errors: string[];
  structure?: SwfStructure;
  hash: string;
}

export function inspectSwfBytes(bytes: Uint8Array): InspectResult {
  const verdict = guardedOracle(bytes);
  return {
    ok: verdict.ok,
    errors: verdict.errors,
    ...(verdict.structure === undefined ? {} : { structure: verdict.structure }),
    hash: sha256Hex(bytes),
  };
}

export function inspectSwf(base64: string): InspectResult {
  return inspectSwfBytes(decodeBase64(base64, 'The SWF'));
}

/** The oracle should not throw, but this tool promises it never will (PROP-MCP-002). */
function guardedOracle(bytes: Uint8Array): { ok: boolean; errors: string[]; structure?: SwfStructure } {
  try {
    return parseSwfStructure(bytes);
  } catch (e) {
    return { ok: false, errors: [`The oracle could not read this file: ${(e as Error).message}`] };
  }
}

// ─── diff_swf ─────────────────────────────────────────────────────────────────

export interface TagRef {
  index: number;
  tagType: number;
  payloadLength: number;
}

export interface DiffResult {
  identical: boolean;
  hashA: string;
  hashB: string;
  okA: boolean;
  okB: boolean;
  errorsA: string[];
  errorsB: string[];
  /** Header fields that differ, as `{ field, a, b }`. */
  header: Array<{ field: string; a: unknown; b: unknown }>;
  /** Tags only in B (by position). */
  added: TagRef[];
  /** Tags only in A (by position). */
  removed: TagRef[];
  /** Same position, different type, length or bytes. */
  changed: Array<{ index: number; a: TagRef; b: TagRef; reason: string }>;
}

/** The uncompressed stream, so tag bytes can be compared for CWS as well as FWS. */
function uncompressed(bytes: Uint8Array, structure: SwfStructure): Uint8Array {
  if (structure.signature === 'FWS') return bytes;
  const body = inflateSync(bytes.subarray(8));
  const out = new Uint8Array(8 + body.length);
  out.set(bytes.subarray(0, 8), 0);
  out.set(body, 8);
  return out;
}

function tagList(bytes: Uint8Array, structure: SwfStructure | undefined): Array<TagRef & { digest: string }> {
  if (structure === undefined) return [];
  let stream: Uint8Array;
  try {
    stream = uncompressed(bytes, structure);
  } catch {
    return structure.tags.map((t, index) => ({ index, tagType: t.tagType, payloadLength: t.payloadLength, digest: '' }));
  }
  return structure.tags.map((t, index) => {
    const end = structure.tags[index + 1]?.offset ?? stream.length;
    return {
      index,
      tagType: t.tagType,
      payloadLength: t.payloadLength,
      digest: sha256Hex(stream.subarray(t.offset, end)),
    };
  });
}

const HEADER_FIELDS = ['signature', 'version', 'fileLengthField', 'actualUncompressedLength', 'frameRateFixed', 'frameCount'] as const;

export function diffSwfBytes(a: Uint8Array, b: Uint8Array): DiffResult {
  const ra = guardedOracle(a);
  const rb = guardedOracle(b);
  const hashA = sha256Hex(a);
  const hashB = sha256Hex(b);

  const header: DiffResult['header'] = [];
  if (ra.structure !== undefined && rb.structure !== undefined) {
    for (const field of HEADER_FIELDS) {
      if (ra.structure[field] !== rb.structure[field]) header.push({ field, a: ra.structure[field], b: rb.structure[field] });
    }
    const ca = ra.structure.backgroundColor;
    const cb = rb.structure.backgroundColor;
    if (JSON.stringify(ca) !== JSON.stringify(cb)) header.push({ field: 'backgroundColor', a: ca ?? null, b: cb ?? null });
  }

  const ta = tagList(a, ra.structure);
  const tb = tagList(b, rb.structure);
  const ref = (t: TagRef): TagRef => ({ index: t.index, tagType: t.tagType, payloadLength: t.payloadLength });
  const changed: DiffResult['changed'] = [];
  for (let i = 0; i < Math.min(ta.length, tb.length); i++) {
    const x = ta[i]!;
    const y = tb[i]!;
    if (x.tagType !== y.tagType) changed.push({ index: i, a: ref(x), b: ref(y), reason: 'tag type differs' });
    else if (x.payloadLength !== y.payloadLength) changed.push({ index: i, a: ref(x), b: ref(y), reason: 'payload length differs' });
    else if (x.digest !== y.digest) changed.push({ index: i, a: ref(x), b: ref(y), reason: 'payload bytes differ' });
  }

  return {
    identical: hashA === hashB,
    hashA,
    hashB,
    okA: ra.ok,
    okB: rb.ok,
    errorsA: ra.errors,
    errorsB: rb.errors,
    header,
    added: tb.slice(ta.length).map(ref),
    removed: ta.slice(tb.length).map(ref),
    changed,
  };
}

export function diffSwf(base64A: string, base64B: string): DiffResult {
  return diffSwfBytes(decodeBase64(base64A, 'SWF A'), decodeBase64(base64B, 'SWF B'));
}
