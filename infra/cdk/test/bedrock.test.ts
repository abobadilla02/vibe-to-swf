import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { bedrockResources, parseModelId } from '../lib/bedrock.js';

const scope = { region: 'us-east-1', account: '123456789012', partition: 'aws' };

describe('parseModelId', () => {
  it('splits an inference profile into base and profile', () => {
    expect(parseModelId('global.anthropic.claude-sonnet-5-5')).toEqual({
      base: 'anthropic.claude-sonnet-5-5',
      profile: 'global.anthropic.claude-sonnet-5-5',
    });
  });

  it('leaves a plain model id alone', () => {
    expect(parseModelId('amazon.nova-pro-v1:0')).toEqual({ base: 'amazon.nova-pro-v1:0' });
  });

  it.each(['', '*', 'anthropic.*', 'a/b', 'a b', 'global.', 'us.x', '../x', 'a\nb'])('rejects %j', (id) => {
    expect(() => parseModelId(id)).toThrow();
  });
});

describe('bedrockResources', () => {
  it('names the profile in this account and the foundation model in any region', () => {
    expect(bedrockResources('global.anthropic.claude-sonnet-5-5', scope)).toEqual([
      'arn:aws:bedrock:*::foundation-model/anthropic.claude-sonnet-5-5',
      'arn:aws:bedrock:us-east-1:123456789012:inference-profile/global.anthropic.claude-sonnet-5-5',
    ]);
  });

  it('names one foundation model in this region for a plain id', () => {
    expect(bedrockResources('amazon.nova-pro-v1:0', scope)).toEqual([
      'arn:aws:bedrock:us-east-1::foundation-model/amazon.nova-pro-v1:0',
    ]);
  });

  // PROP-INF-001: whatever the input, no ARN ends in a wildcard or carries one in the model part.
  it('PROP-INF-001: never widens the policy beyond the named model', () => {
    fc.assert(
      fc.property(fc.string({ maxLength: 60 }), (id) => {
        let arns: string[];
        try {
          arns = bedrockResources(id, scope);
        } catch {
          return true; // rejecting is always safe
        }
        return arns.every((a) => {
          const model = a.split(/foundation-model\/|inference-profile\//)[1] ?? '';
          return model.length > 0 && !/[*?\/\s]/.test(model);
        });
      }),
      { numRuns: 2000 },
    );
  });
});
