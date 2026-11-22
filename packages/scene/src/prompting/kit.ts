/**
 * The "prompt kit" a user pastes into any AI assistant (REQ-STU-016, 017) and the
 * "fix request" they paste back when the reply has problems (REQ-STU-019).
 *
 * Both reuse the builders the generate service uses, so the text a person pastes by
 * hand is the text the server would have sent.
 */
import type { Diagnostic } from '@vts/swf-core';
import { buildRepairTurn, buildSystemPrompt, buildUserTurn } from './prompt.js';

/** Shown when the user has not written a request yet. Visible on purpose. */
export const KIT_PLACEHOLDER = 'Describe your animation here';

const KIT_CLOSING = 'Reply with the JSON object only.';

export function buildPromptKit(request: string): string {
  const text = request.trim() === '' ? KIT_PLACEHOLDER : request;
  return `${buildSystemPrompt()}\n\n${buildUserTurn(text)}\n\n${KIT_CLOSING}`;
}

export function buildFixRequest(diagnostics: readonly Diagnostic[]): string {
  return buildRepairTurn(diagnostics);
}
