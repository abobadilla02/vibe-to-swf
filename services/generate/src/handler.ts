import { createHash, timingSafeEqual } from 'node:crypto';
import { createBedrockClient } from './bedrock.js';
import { ConfigError, readConfig, type Env, type ServiceConfig } from './config.js';
import { generateScene } from './generate.js';
import { LlmError, type LlmClient } from './llm.js';

/** The parts of a Lambda Function URL (payload v2) or API Gateway proxy (v1) event we read. */
export interface HttpEvent {
  rawPath?: string;
  path?: string;
  httpMethod?: string;
  requestContext?: { http?: { method?: string; path?: string } };
  headers?: Record<string, string | undefined> | null;
  body?: string | null;
  isBase64Encoded?: boolean;
}

export interface HttpResult {
  statusCode: number;
  headers: Record<string, string>;
  body: string;
}

export interface HandlerDeps {
  env?: Env;
  /** Injected in tests; defaults to a Bedrock client built from the environment. */
  llm?: LlmClient;
  log?: (entry: Record<string, unknown>) => void;
  now?: () => number;
}

export const MAX_BODY_BYTES = 4096;
export const MAX_PROMPT_CHARS = 500;

type ErrorCode =
  | 'BAD_REQUEST' | 'UNAUTHORIZED' | 'NOT_FOUND' | 'METHOD_NOT_ALLOWED' | 'PAYLOAD_TOO_LARGE'
  | 'SPEC_INVALID' | 'UNSUPPORTED_REQUEST' | 'RATE_LIMITED' | 'UPSTREAM_ERROR' | 'INTERNAL';

const STATUS: Record<ErrorCode, number> = {
  BAD_REQUEST: 400,
  UNAUTHORIZED: 401,
  NOT_FOUND: 404,
  METHOD_NOT_ALLOWED: 405,
  PAYLOAD_TOO_LARGE: 413,
  SPEC_INVALID: 422,
  UNSUPPORTED_REQUEST: 422,
  RATE_LIMITED: 429,
  UPSTREAM_ERROR: 502,
  INTERNAL: 500,
};

const lowerKeys = (h: HttpEvent['headers']): Record<string, string> => {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(h ?? {})) if (typeof v === 'string') out[k.toLowerCase()] = v;
  return out;
};

/** Constant-time comparison; hashing first makes the inputs equal length. */
function keysMatch(provided: string | undefined, expected: string): boolean {
  const a = createHash('sha256').update(provided ?? '').digest();
  const b = createHash('sha256').update(expected).digest();
  return timingSafeEqual(a, b) && provided !== undefined;
}

export function createHandler(deps: HandlerDeps = {}): (event: HttpEvent) => Promise<HttpResult> {
  const env = deps.env ?? process.env;
  const now = deps.now ?? Date.now;
  const log = deps.log ?? ((entry) => console.log(JSON.stringify(entry)));

  let config: ServiceConfig | undefined;
  let llm: LlmClient | undefined = deps.llm;

  const corsFor = (origin: string): Record<string, string> => ({
    'access-control-allow-origin': origin,
    'access-control-allow-headers': 'content-type,x-api-key',
    'access-control-allow-methods': 'POST,OPTIONS',
    'access-control-max-age': '600',
    ...(origin === '*' ? {} : { vary: 'origin' }),
  });

  const respond = (status: number, body: unknown, origin: string): HttpResult => ({
    statusCode: status,
    headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...corsFor(origin) },
    body: JSON.stringify(body),
  });

  const fail = (code: ErrorCode, message: string, origin: string, extra: Record<string, unknown> = {}): HttpResult =>
    respond(STATUS[code], { error: { code, message }, ...extra }, origin);

  return async function handler(event: HttpEvent): Promise<HttpResult> {
    const started = now();
    const fallbackOrigin = env.ALLOWED_ORIGIN?.trim() || '*';

    try {
      const method = (event.requestContext?.http?.method ?? event.httpMethod ?? '').toUpperCase();

      if (method === 'OPTIONS') {
        return { statusCode: 204, headers: corsFor(fallbackOrigin), body: '' };
      }

      config ??= readConfig(env);
      const origin = config.allowedOrigin;

      const path = (event.rawPath ?? event.requestContext?.http?.path ?? event.path ?? '').replace(/\/+$/, '');
      if (!path.endsWith('/generate')) return fail('NOT_FOUND', 'Not found.', origin);
      if (method !== 'POST') return fail('METHOD_NOT_ALLOWED', 'Use POST.', origin);

      if (!keysMatch(lowerKeys(event.headers)['x-api-key'], config.apiKey)) {
        return fail('UNAUTHORIZED', 'Missing or invalid API key.', origin);
      }

      const raw = event.body == null
        ? ''
        : event.isBase64Encoded ? Buffer.from(event.body, 'base64').toString('utf8') : event.body;
      if (Buffer.byteLength(raw, 'utf8') > MAX_BODY_BYTES) {
        return fail('PAYLOAD_TOO_LARGE', `Request body must be at most ${MAX_BODY_BYTES} bytes.`, origin);
      }

      let parsed: unknown;
      try {
        parsed = JSON.parse(raw);
      } catch {
        return fail('BAD_REQUEST', 'Body must be valid JSON.', origin);
      }
      const prompt =
        parsed !== null && typeof parsed === 'object' ? (parsed as { prompt?: unknown }).prompt : undefined;
      if (typeof prompt !== 'string' || prompt.trim() === '') {
        return fail('BAD_REQUEST', 'Body must be {"prompt": "<non-empty string>"}.', origin);
      }
      if ([...prompt.trim()].length > MAX_PROMPT_CHARS) {
        return fail('BAD_REQUEST', `Prompt must be at most ${MAX_PROMPT_CHARS} characters.`, origin);
      }

      llm ??= createBedrockClient(config);

      let result;
      try {
        result = await generateScene(prompt, llm, { maxAttempts: config.maxAttempts });
      } catch (e) {
        log({ event: 'generate', ok: false, error: e instanceof Error ? e.message : 'unknown', ms: now() - started });
        if (e instanceof LlmError) {
          return e.kind === 'throttled'
            ? fail('RATE_LIMITED', 'The model is busy. Try again in a moment.', origin)
            : fail('UPSTREAM_ERROR', 'The model service failed. Try again, or use an example.', origin);
        }
        throw e;
      }

      log({
        event: 'generate',
        ok: result.ok,
        promptChars: prompt.trim().length, // never the prompt itself
        attempts: result.attempts.length,
        usage: result.usage,
        ms: now() - started,
      });

      if (result.ok) {
        return respond(
          200,
          {
            sceneSpec: result.sceneSpec,
            hash: result.hash,
            manifest: result.manifest,
            attempts: result.attempts,
            usage: result.usage,
            model: config.modelId,
          },
          origin,
        );
      }
      return fail(result.code, result.message, origin, {
        attempts: result.attempts,
        lastSceneSpec: result.lastSceneSpec,
      });
    } catch (e) {
      // Operator or programming errors: log the detail, tell the client nothing.
      log({
        event: 'error',
        kind: e instanceof ConfigError ? 'config' : 'unexpected',
        error: e instanceof Error ? `${e.name}: ${e.message}` : 'unknown',
        ms: now() - started,
      });
      return fail('INTERNAL', 'Internal error.', fallbackOrigin);
    }
  };
}

/** Lambda entry point. */
export const handler = createHandler();
