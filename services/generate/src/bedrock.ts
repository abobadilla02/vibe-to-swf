import {
  BedrockRuntimeClient,
  ConverseCommand,
  type ContentBlock,
  type ConverseCommandInput,
  type ConverseCommandOutput,
  type Message,
} from '@aws-sdk/client-bedrock-runtime';
import type { LlmConfig } from './config.js';
import { LlmError, type LlmClient, type LlmReply, type Turn } from './llm.js';

/** The one method of the SDK client we use; lets tests pass a fake. */
export interface ConverseSender {
  send(command: ConverseCommand): Promise<ConverseCommandOutput>;
}

type ExtraFields = NonNullable<ConverseCommandInput['additionalModelRequestFields']>;

const THROTTLE_ERRORS = new Set([
  'ThrottlingException',
  'TooManyRequestsException',
  'ServiceQuotaExceededException',
]);

/** Map our provider-neutral turns to Converse messages. Assistant turns replay original blocks. */
export function toMessages(turns: readonly Turn[]): Message[] {
  return turns.map((turn): Message => {
    if (turn.role === 'user') return { role: 'user', content: [{ text: turn.text }] };
    if (Array.isArray(turn.provider) && turn.provider.length > 0) {
      return { role: 'assistant', content: turn.provider as ContentBlock[] };
    }
    // Converse rejects blank text blocks.
    return { role: 'assistant', content: [{ text: turn.text === '' ? '(empty reply)' : turn.text }] };
  });
}

/**
 * Bedrock Converse client.
 *
 * Deliberately avoids features that are not available on every model: no forced
 * tool choice, no provider structured-output mode. We ask for JSON as text and
 * validate it ourselves. Reply text is read from `text` blocks only, because a
 * reply may begin with reasoning blocks.
 */
export function createBedrockClient(
  config: Pick<LlmConfig, 'modelId' | 'region' | 'maxTokens' | 'extraFields'>,
  sender?: ConverseSender,
): LlmClient {
  let client = sender;
  const getClient = (): ConverseSender =>
    (client ??= new BedrockRuntimeClient(
      config.region === undefined ? {} : { region: config.region },
    ) as unknown as ConverseSender);

  return {
    async complete(system, turns): Promise<LlmReply> {
      const input: ConverseCommandInput = {
        modelId: config.modelId,
        system: [{ text: system }],
        messages: toMessages(turns),
        inferenceConfig: { maxTokens: config.maxTokens },
        ...(config.extraFields === undefined
          ? {}
          : { additionalModelRequestFields: config.extraFields as ExtraFields }),
      };

      let out: ConverseCommandOutput;
      try {
        out = await getClient().send(new ConverseCommand(input));
      } catch (e) {
        const name = e instanceof Error ? e.name : 'UnknownError';
        throw new LlmError(
          THROTTLE_ERRORS.has(name) ? 'throttled' : 'upstream',
          `Bedrock call failed: ${name}`,
          { cause: e },
        );
      }

      const blocks = out.output?.message?.content ?? [];
      const text = blocks
        .map((b) => {
          const t = (b as { text?: unknown }).text;
          return typeof t === 'string' ? t : '';
        })
        .join('');

      return {
        text,
        ...(blocks.length > 0 ? { provider: blocks } : {}),
        ...(out.stopReason === undefined ? {} : { stopReason: out.stopReason }),
        ...(out.usage === undefined
          ? {}
          : { usage: { inputTokens: out.usage.inputTokens ?? 0, outputTokens: out.usage.outputTokens ?? 0 } }),
      };
    },
  };
}
