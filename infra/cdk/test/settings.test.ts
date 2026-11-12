import { describe, expect, it } from 'vitest';
import { DEFAULTS, readSettings, SettingsError } from '../lib/settings.js';

const from = (o: Record<string, unknown>) => (k: string) => o[k];

describe('readSettings', () => {
  it('uses defaults and leaves optional values unset', () => {
    const s = readSettings(from({}));
    expect(s).toMatchObject({ ...DEFAULTS, alertEmail: undefined, reservedConcurrency: undefined, studioDist: undefined });
  });

  it('reads and trims values, accepting numbers passed as text', () => {
    const s = readSettings(from({ alertEmail: ' a@b.co ', maxAttempts: '2', monthlyBudgetUsd: '12.5', reservedConcurrency: '0' }));
    expect(s.alertEmail).toBe('a@b.co');
    expect(s.maxAttempts).toBe(2);
    expect(s.monthlyBudgetUsd).toBe(12.5);
    expect(s.reservedConcurrency).toBe(0);
  });

  it('treats empty text as unset', () => {
    expect(readSettings(from({ alertEmail: '  ' })).alertEmail).toBeUndefined();
  });

  it.each([
    ['alertEmail', 'not-an-email'],
    ['lambdaRuntime', 'python3.12'],
    ['maxAttempts', '0'],
    ['maxAttempts', '5'],
    ['maxAttempts', '1.5'],
    ['maxTokens', '10'],
    ['monthlyBudgetUsd', '-3'],
    ['monthlyBudgetUsd', 'abc'],
    ['reservedConcurrency', '-1'],
    ['alertEmail', { a: 1 }],
  ])('rejects %s = %j naming the key', (key, value) => {
    expect(() => readSettings(from({ [key]: value }))).toThrow(SettingsError);
    expect(() => readSettings(from({ [key]: value }))).toThrow(key);
  });
});
