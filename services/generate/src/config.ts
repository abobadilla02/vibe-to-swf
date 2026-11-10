export type Env = Record<string, string | undefined>;

/**
 * Inference profile ID. The bare model ID `anthropic.claude-sonnet-5-5` is
 * refused by the Bedrock runtime endpoint; it needs a geo or global profile.
 */
export const DEFAULT_MODEL_ID = 'global.anthropic.claude-sonnet-5-5';
export const DEFAULT_MAX_TOKENS = 16_000;

/** Raised for operator mistakes (missing key, bad JSON in a variable). Never shown to clients. */
export class ConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ConfigError';
  }
}

export interface LlmConfig {
  modelId: string;
  region: string | undefined;
  maxAttempts: number;
  maxTokens: number;
  /** Passed through as `additionalModelRequestFields` (effort / thinking tuning). */
  extraFields: Record<string, unknown> | undefined;
}

export interface ServiceConfig extends LlmConfig {
  apiKey: string;
  allowedOrigin: string;
}

function intInRange(raw: string | undefined, fallback: number, min: number, max: number): number {
  const n = Number.parseInt(raw ?? '', 10);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
}

/** Everything needed to talk to the model; no API key (used by the smoke script too). */
export function readLlmConfig(env: Env): LlmConfig {
  let extraFields: Record<string, unknown> | undefined;
  const rawExtra = env.BEDROCK_EXTRA_FIELDS?.trim();
  if (rawExtra) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(rawExtra);
    } catch {
      throw new ConfigError('BEDROCK_EXTRA_FIELDS is not valid JSON');
    }
    if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new ConfigError('BEDROCK_EXTRA_FIELDS must be a JSON object');
    }
    extraFields = parsed as Record<string, unknown>;
  }

  return {
    modelId: env.BEDROCK_MODEL_ID?.trim() || DEFAULT_MODEL_ID,
    region: env.BEDROCK_REGION?.trim() || env.AWS_REGION?.trim() || undefined,
    maxAttempts: intInRange(env.MAX_ATTEMPTS, 3, 1, 4),
    maxTokens: intInRange(env.MAX_TOKENS, DEFAULT_MAX_TOKENS, 1024, 64_000),
    extraFields,
  };
}

export function readConfig(env: Env): ServiceConfig {
  const apiKey = env.API_KEY ?? '';
  if (apiKey === '') throw new ConfigError('API_KEY is not set');
  return {
    ...readLlmConfig(env),
    apiKey,
    allowedOrigin: env.ALLOWED_ORIGIN?.trim() || '*',
  };
}
