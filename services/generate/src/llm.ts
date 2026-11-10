/**
 * Provider-neutral LLM types. The orchestrator depends only on these, never on
 * the AWS SDK, so it is tested with a scripted fake and no network.
 */

export type Turn =
  | { role: 'user'; text: string }
  | {
      role: 'assistant';
      text: string;
      /**
       * The provider's original content blocks for this reply. Replayed to the
       * model unchanged, because some models bind reasoning blocks to the
       * conversation prefix and reject edited history.
       */
      provider?: unknown;
    };

export interface LlmUsage {
  inputTokens: number;
  outputTokens: number;
}

export interface LlmReply {
  /** Concatenated text blocks only (reasoning blocks are excluded). */
  text: string;
  provider?: unknown;
  stopReason?: string;
  usage?: LlmUsage;
}

export interface LlmClient {
  complete(system: string, turns: readonly Turn[]): Promise<LlmReply>;
}

/** Failure talking to the model provider. `message` is safe to log; never sent to clients. */
export class LlmError extends Error {
  constructor(
    public readonly kind: 'throttled' | 'upstream',
    message: string,
    options?: { cause?: unknown },
  ) {
    super(message, options);
    this.name = 'LlmError';
  }
}
