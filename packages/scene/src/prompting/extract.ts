import type { Diagnostic } from '@vts/swf-core';

export type Extracted =
  | { ok: true; value: Record<string, unknown> }
  | { ok: false; diagnostic: Diagnostic };

const notJson = (message: string): Extracted => ({
  ok: false,
  diagnostic: { severity: 'error', code: 'NOT_JSON', message, path: '/' },
});

/**
 * Pull the first top-level JSON object out of model text.
 *
 * Tolerates a leading sentence or a markdown code fence (models add them
 * despite instructions), but the result must be a plain object. Never throws.
 */
export function extractJsonObject(text: string): Extracted {
  try {
    const start = text.indexOf('{');
    if (start === -1) {
      return notJson('The reply contains no JSON object. Reply with exactly one JSON object.');
    }

    // String-aware brace matching so braces inside strings do not count.
    let depth = 0;
    let inString = false;
    let escaped = false;
    let end = -1;
    for (let i = start; i < text.length; i++) {
      const c = text[i]!;
      if (inString) {
        if (escaped) escaped = false;
        else if (c === '\\') escaped = true;
        else if (c === '"') inString = false;
      } else if (c === '"') {
        inString = true;
      } else if (c === '{') {
        depth++;
      } else if (c === '}') {
        depth--;
        if (depth === 0) {
          end = i;
          break;
        }
      }
    }
    if (end === -1) {
      return notJson(
        'The JSON object is incomplete (unbalanced braces or truncated). Reply with the complete object.',
      );
    }

    const value: unknown = JSON.parse(text.slice(start, end + 1));
    if (value === null || typeof value !== 'object' || Array.isArray(value)) {
      return notJson('The reply must be a JSON object, not an array or a primitive.');
    }
    return { ok: true, value: value as Record<string, unknown> };
  } catch (e) {
    const detail = e instanceof Error ? e.message.slice(0, 160) : 'parse error';
    return notJson(`The reply is not valid JSON (${detail}). Reply with exactly one valid JSON object.`);
  }
}
