import type { ConverseCommand, ConverseCommandOutput } from '@aws-sdk/client-bedrock-runtime';
import { describe, expect, it } from 'vitest';
import { createBedrockClient, toMessages, type ConverseSender } from '../src/bedrock.js';
import { LlmError } from '../src/llm.js';

function fakeSender(result: Partial<ConverseCommandOutput> | Error) {
  const inputs: ConverseCommand['input'][] = [];
  const sender: ConverseSender = {
    async send(command) {
      inputs.push(command.input);
      if (result instanceof Error) throw result;
      return { $metadata: {}, ...result } as ConverseCommandOutput;
    },
  };
  return { sender, inputs };
}

const base = { modelId: 'global.anthropic.claude-sonnet-5-5', region: 'us-east-1', maxTokens: 12_000, extraFields: undefined };

describe('createBedrockClient — request', () => {
  it('sends model, system prompt, messages and maxTokens, and nothing model-specific by default', async () => {
    const { sender, inputs } = fakeSender({ output: { message: { role: 'assistant', content: [{ text: '{}' }] } } });
    await createBedrockClient(base, sender).complete('SYSTEM', [{ role: 'user', text: 'hello' }]);

    expect(inputs[0]).toEqual({
      modelId: 'global.anthropic.claude-sonnet-5-5',
      system: [{ text: 'SYSTEM' }],
      messages: [{ role: 'user', content: [{ text: 'hello' }] }],
      inferenceConfig: { maxTokens: 12_000 },
    });
    // No toolConfig (forced tool choice is unavailable), no temperature, no extra fields.
    expect(inputs[0]).not.toHaveProperty('toolConfig');
    expect(inputs[0]).not.toHaveProperty('additionalModelRequestFields');
  });

  it('passes BEDROCK_EXTRA_FIELDS through as additionalModelRequestFields', async () => {
    const { sender, inputs } = fakeSender({ output: { message: { role: 'assistant', content: [{ text: 'x' }] } } });
    await createBedrockClient({ ...base, extraFields: { some_option: { level: 'low' } } }, sender).complete('s', [
      { role: 'user', text: 'u' },
    ]);
    expect(inputs[0]!.additionalModelRequestFields).toEqual({ some_option: { level: 'low' } });
  });
});

describe('toMessages', () => {
  it('replays the original provider blocks for assistant turns', () => {
    const blocks = [{ reasoningContent: { reasoningText: { text: 'thinking', signature: 's' } } }, { text: 'answer' }];
    expect(
      toMessages([
        { role: 'user', text: 'q' },
        { role: 'assistant', text: 'answer', provider: blocks },
        { role: 'user', text: 'fix it' },
      ]),
    ).toEqual([
      { role: 'user', content: [{ text: 'q' }] },
      { role: 'assistant', content: blocks },
      { role: 'user', content: [{ text: 'fix it' }] },
    ]);
  });

  it('falls back to text, and never sends a blank text block', () => {
    expect(toMessages([{ role: 'assistant', text: 'hi' }])[0]!.content).toEqual([{ text: 'hi' }]);
    expect(toMessages([{ role: 'assistant', text: '' }])[0]!.content).toEqual([{ text: '(empty reply)' }]);
  });
});

describe('createBedrockClient — response', () => {
  it('reads only text blocks (a reply may begin with reasoning) and keeps the originals', async () => {
    const content = [
      { reasoningContent: { reasoningText: { text: 'let me think', signature: 'sig' } } },
      { text: '{"a":' },
      { text: '1}' },
    ];
    const { sender } = fakeSender({
      output: { message: { role: 'assistant', content } },
      stopReason: 'end_turn',
      usage: { inputTokens: 1200, outputTokens: 340, totalTokens: 1540 },
    });
    const reply = await createBedrockClient(base, sender).complete('s', [{ role: 'user', text: 'u' }]);

    expect(reply.text).toBe('{"a":1}');
    expect(reply.provider).toEqual(content);
    expect(reply.stopReason).toBe('end_turn');
    expect(reply.usage).toEqual({ inputTokens: 1200, outputTokens: 340 });
  });

  it('returns empty text for a reply with no content', async () => {
    const { sender } = fakeSender({ stopReason: 'max_tokens' });
    const reply = await createBedrockClient(base, sender).complete('s', [{ role: 'user', text: 'u' }]);
    expect(reply.text).toBe('');
    expect(reply.stopReason).toBe('max_tokens');
    expect(reply.provider).toBeUndefined();
  });
});

describe('createBedrockClient — errors', () => {
  const named = (name: string, message = 'raw upstream message with an ARN') =>
    Object.assign(new Error(message), { name });

  it.each(['ThrottlingException', 'TooManyRequestsException', 'ServiceQuotaExceededException'])(
    'maps %s to a throttled LlmError',
    async (name) => {
      const { sender } = fakeSender(named(name));
      await expect(createBedrockClient(base, sender).complete('s', [{ role: 'user', text: 'u' }])).rejects.toMatchObject({
        kind: 'throttled',
      });
    },
  );

  it('maps anything else to upstream and keeps the raw text out of the message', async () => {
    const { sender } = fakeSender(named('AccessDeniedException', 'User arn:aws:iam::1:user/x is not authorized'));
    const err = await createBedrockClient(base, sender)
      .complete('s', [{ role: 'user', text: 'u' }])
      .catch((e: unknown) => e);

    expect(err).toBeInstanceOf(LlmError);
    expect((err as LlmError).kind).toBe('upstream');
    expect((err as LlmError).message).toBe('Bedrock call failed: AccessDeniedException');
    expect((err as LlmError).cause).toBeInstanceOf(Error); // kept for logs
  });
});
