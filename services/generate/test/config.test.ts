import { describe, expect, it } from 'vitest';
import { ConfigError, DEFAULT_MODEL_ID, readConfig, readLlmConfig } from '../src/config.js';

describe('readLlmConfig', () => {
  it('defaults to the Sonnet 5.5 global inference profile, not the bare model id', () => {
    const c = readLlmConfig({});
    expect(c).toEqual({
      modelId: 'global.anthropic.claude-sonnet-5-5',
      region: undefined,
      maxAttempts: 3,
      maxTokens: 16_000,
      extraFields: undefined,
    });
    expect(DEFAULT_MODEL_ID.startsWith('global.')).toBe(true);
  });

  it('reads overrides and prefers BEDROCK_REGION over AWS_REGION', () => {
    const c = readLlmConfig({
      BEDROCK_MODEL_ID: ' us.anthropic.claude-sonnet-5-5 ',
      BEDROCK_REGION: 'us-west-2',
      AWS_REGION: 'eu-west-1',
    });
    expect(c.modelId).toBe('us.anthropic.claude-sonnet-5-5');
    expect(c.region).toBe('us-west-2');
    expect(readLlmConfig({ AWS_REGION: 'eu-west-1' }).region).toBe('eu-west-1');
  });

  it.each([
    ['MAX_ATTEMPTS', '0', 'maxAttempts', 1],
    ['MAX_ATTEMPTS', '99', 'maxAttempts', 4],
    ['MAX_ATTEMPTS', 'abc', 'maxAttempts', 3],
    ['MAX_TOKENS', '10', 'maxTokens', 1024],
    ['MAX_TOKENS', '999999', 'maxTokens', 64_000],
    ['MAX_TOKENS', '', 'maxTokens', 16_000],
  ] as const)('clamps %s=%s', (name, value, field, expected) => {
    expect(readLlmConfig({ [name]: value })[field]).toBe(expected);
  });

  it('parses BEDROCK_EXTRA_FIELDS and rejects anything that is not a JSON object', () => {
    expect(readLlmConfig({ BEDROCK_EXTRA_FIELDS: '{"a":{"b":1}}' }).extraFields).toEqual({ a: { b: 1 } });
    expect(readLlmConfig({ BEDROCK_EXTRA_FIELDS: '  ' }).extraFields).toBeUndefined();
    for (const bad of ['{nope', '[1]', '"x"', 'null']) {
      expect(() => readLlmConfig({ BEDROCK_EXTRA_FIELDS: bad })).toThrow(ConfigError);
    }
  });
});

describe('readConfig', () => {
  it('requires API_KEY', () => {
    expect(() => readConfig({})).toThrow(ConfigError);
    expect(() => readConfig({ API_KEY: '' })).toThrow('API_KEY is not set');
  });

  it('defaults ALLOWED_ORIGIN to *', () => {
    expect(readConfig({ API_KEY: 'k' }).allowedOrigin).toBe('*');
    expect(readConfig({ API_KEY: 'k', ALLOWED_ORIGIN: 'https://x.example' }).allowedOrigin).toBe('https://x.example');
  });
});
