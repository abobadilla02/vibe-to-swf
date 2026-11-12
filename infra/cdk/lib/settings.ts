/**
 * Deployment settings, read from CDK context (`-c key=value` or cdk.json) and validated.
 * Pure: pass any `get` function, so it is tested without CDK.
 */

export interface Settings {
  alertEmail: string | undefined;
  monthlyBudgetUsd: number;
  invocationAlarmPerHour: number;
  bedrockModelId: string;
  /** Lambda runtime identifier, e.g. `nodejs24.x`. Switch to `nodejs26.x` once it is GA. */
  lambdaRuntime: string;
  maxAttempts: number;
  maxTokens: number;
  /** Unset by default: low-limit accounts cannot reserve any (REQ-INF-032). */
  reservedConcurrency: number | undefined;
  /** Absolute path of the built Studio, or undefined for the default location. */
  studioDist: string | undefined;
}

export const DEFAULTS = {
  monthlyBudgetUsd: 25,
  invocationAlarmPerHour: 120,
  bedrockModelId: 'global.anthropic.claude-sonnet-5-5',
  lambdaRuntime: 'nodejs24.x',
  maxAttempts: 3,
  maxTokens: 16_000,
} as const;

export class SettingsError extends Error {
  constructor(key: string, message: string) {
    super(`Invalid setting "${key}": ${message}`);
    this.name = 'SettingsError';
  }
}

type Get = (key: string) => unknown;

function text(get: Get, key: string): string | undefined {
  const v = get(key);
  if (v === undefined || v === null) return undefined;
  if (typeof v !== 'string' && typeof v !== 'number') throw new SettingsError(key, 'expected text');
  const s = String(v).trim();
  return s === '' ? undefined : s;
}

function number(get: Get, key: string, fallback: number, min: number, max: number, integer: boolean): number {
  const raw = text(get, key);
  if (raw === undefined) return fallback;
  const n = Number(raw);
  if (!Number.isFinite(n) || (integer && !Number.isInteger(n)) || n < min || n > max) {
    throw new SettingsError(key, `expected ${integer ? 'an integer' : 'a number'} from ${min} to ${max}, got ${JSON.stringify(raw)}`);
  }
  return n;
}

export function readSettings(get: Get): Settings {
  const alertEmail = text(get, 'alertEmail');
  if (alertEmail !== undefined && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(alertEmail)) {
    throw new SettingsError('alertEmail', `${JSON.stringify(alertEmail)} is not an email address`);
  }

  const lambdaRuntime = text(get, 'lambdaRuntime') ?? DEFAULTS.lambdaRuntime;
  if (!/^nodejs\d+\.x$/.test(lambdaRuntime)) {
    throw new SettingsError('lambdaRuntime', `expected something like "nodejs24.x", got ${JSON.stringify(lambdaRuntime)}`);
  }

  const reserved = text(get, 'reservedConcurrency');

  return {
    alertEmail,
    monthlyBudgetUsd: number(get, 'monthlyBudgetUsd', DEFAULTS.monthlyBudgetUsd, 1, 100_000, false),
    invocationAlarmPerHour: number(get, 'invocationAlarmPerHour', DEFAULTS.invocationAlarmPerHour, 1, 1_000_000, true),
    bedrockModelId: text(get, 'bedrockModelId') ?? DEFAULTS.bedrockModelId,
    lambdaRuntime,
    maxAttempts: number(get, 'maxAttempts', DEFAULTS.maxAttempts, 1, 4, true),
    maxTokens: number(get, 'maxTokens', DEFAULTS.maxTokens, 1024, 64_000, true),
    reservedConcurrency:
      reserved === undefined ? undefined : number(get, 'reservedConcurrency', 0, 0, 1000, true),
    studioDist: text(get, 'studioDist'),
  };
}
