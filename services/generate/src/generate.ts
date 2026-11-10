/**
 * Prompt -> validated Scene Spec, with a bounded repair loop.
 *
 * Pure orchestration: the model is an injected LlmClient, so this runs (and is
 * tested) with no network. Everything the model returns is untrusted: it only
 * leaves this function after passing schema validation, semantic validation and
 * a trial compile.
 */

import {
  compile,
  validateSceneSpec,
  type CompileResult,
  type Diagnostic,
  type Manifest,
  type SceneSpec,
} from '@vts/scene';
import { extractJsonObject } from './extract.js';
import type { LlmClient, LlmUsage, Turn } from './llm.js';
import { buildRepairTurn, buildSystemPrompt, buildUserTurn } from './prompt.js';

export interface Attempt {
  attempt: number;
  ok: boolean;
  diagnostics: Diagnostic[];
}

export interface GenerateOptions {
  /** Model calls allowed, clamped to 1..4. Default 3. */
  maxAttempts?: number;
}

export type GenerateResult =
  | {
      ok: true;
      sceneSpec: SceneSpec;
      /** SHA-256 of the CWS bytes the server compiled; the browser compares its own. */
      hash: string;
      manifest: Manifest;
      attempts: Attempt[];
      usage: LlmUsage;
    }
  | {
      ok: false;
      code: 'SPEC_INVALID' | 'UNSUPPORTED_REQUEST';
      message: string;
      attempts: Attempt[];
      /** The last parseable object the model produced, so a human can fix it by hand. */
      lastSceneSpec: unknown;
      usage: LlmUsage;
    };

export const DEFAULT_MAX_ATTEMPTS = 3;

const DECLINED = new Set(['refusal', 'guardrail_intervened', 'content_filtered']);

const diag = (code: string, message: string, path = '/'): Diagnostic => ({
  severity: 'error',
  code,
  message,
  path,
});

/** `{"unsupported": "reason"}` and nothing else. */
function unsupportedReason(value: Record<string, unknown>): string | null {
  const keys = Object.keys(value);
  return keys.length === 1 && keys[0] === 'unsupported' && typeof value.unsupported === 'string'
    ? value.unsupported.slice(0, 300)
    : null;
}

export async function generateScene(
  prompt: string,
  llm: LlmClient,
  options: GenerateOptions = {},
): Promise<GenerateResult> {
  const budget = Math.min(4, Math.max(1, Math.trunc(options.maxAttempts ?? DEFAULT_MAX_ATTEMPTS)));
  const system = buildSystemPrompt();
  const turns: Turn[] = [{ role: 'user', text: buildUserTurn(prompt) }];
  const attempts: Attempt[] = [];
  const usage: LlmUsage = { inputTokens: 0, outputTokens: 0 };
  let lastSceneSpec: unknown = null;

  for (let attempt = 1; attempt <= budget; attempt++) {
    // Snapshot: the client sees the history as it is now and cannot alter ours.
    const reply = await llm.complete(system, turns.slice());
    usage.inputTokens += reply.usage?.inputTokens ?? 0;
    usage.outputTokens += reply.usage?.outputTokens ?? 0;

    // Append-only: the reply (with any provider reasoning blocks) is kept verbatim.
    turns.push(
      reply.provider === undefined
        ? { role: 'assistant', text: reply.text }
        : { role: 'assistant', text: reply.text, provider: reply.provider },
    );

    if (reply.stopReason !== undefined && DECLINED.has(reply.stopReason)) {
      attempts.push({ attempt, ok: false, diagnostics: [diag('MODEL_DECLINED', 'The model declined this request.')] });
      return { ok: false, code: 'UNSUPPORTED_REQUEST', message: 'The model declined this request.', attempts, lastSceneSpec, usage };
    }

    let diagnostics: Diagnostic[];

    if (reply.stopReason === 'max_tokens') {
      diagnostics = [
        diag(
          'OUTPUT_TRUNCATED',
          'The reply hit the length limit and was cut off. Reply with a smaller, simpler spec: fewer layers and elements.',
        ),
      ];
    } else {
      const extracted = extractJsonObject(reply.text);
      if (!extracted.ok) {
        diagnostics = [extracted.diagnostic];
      } else {
        const reason = unsupportedReason(extracted.value);
        if (reason !== null) {
          attempts.push({ attempt, ok: true, diagnostics: [] });
          return { ok: false, code: 'UNSUPPORTED_REQUEST', message: reason, attempts, lastSceneSpec, usage };
        }

        lastSceneSpec = extracted.value;
        const validated = validateSceneSpec(extracted.value);
        if (validated.spec === null) {
          diagnostics = validated.diagnostics;
        } else {
          const trial = trialCompile(validated.spec);
          if (trial.result !== undefined) {
            attempts.push({ attempt, ok: true, diagnostics: [] });
            return {
              ok: true,
              sceneSpec: validated.spec,
              hash: trial.result.hash!,
              manifest: trial.result.manifest,
              attempts,
              usage,
            };
          }
          diagnostics = trial.errors;
        }
      }
    }

    attempts.push({ attempt, ok: false, diagnostics });
    if (attempt < budget) turns.push({ role: 'user', text: buildRepairTurn(diagnostics) });
  }

  return {
    ok: false,
    code: 'SPEC_INVALID',
    message: `No valid Scene Spec after ${budget} attempt${budget === 1 ? '' : 's'}.`,
    attempts,
    lastSceneSpec,
    usage,
  };
}

/**
 * Compile `spec` once. Returns the result when it produced clean bytes, otherwise the
 * error diagnostics. Never throws.
 */
function trialCompile(spec: SceneSpec): { result?: CompileResult; errors: Diagnostic[] } {
  try {
    const result = compile(spec, { format: 'cws' });
    const errors = result.diagnostics.filter((d) => d.severity === 'error');
    if (errors.length > 0) return { errors };
    if (result.swfBytes === null || result.hash === null) {
      return { errors: [diag('COMPILE_FAILED', 'The spec did not compile to a SWF.')] };
    }
    return { result, errors: [] };
  } catch (e) {
    const detail = e instanceof Error ? e.message.slice(0, 200) : 'unknown error';
    return { errors: [diag('COMPILE_FAILED', `The spec could not be compiled: ${detail}`)] };
  }
}
