import type { Diagnostic, Manifest, SceneSpec } from '@vts/scene';

export interface Attempt {
  attempt: number;
  ok: boolean;
  diagnostics: Diagnostic[];
}

export type FailureKind =
  | 'unauthorized' // 401: wrong or missing key
  | 'invalid' // 422 SPEC_INVALID: the model never produced a valid spec
  | 'unsupported' // 422 UNSUPPORTED_REQUEST: cannot be drawn with the vocabulary
  | 'rate_limited' // 429
  | 'bad_request' // 400 / 413
  | 'unavailable' // 5xx or an unreadable reply
  | 'offline' // the request never reached a server
  | 'cancelled' // the user cancelled
  | 'misconfigured'; // no URL configured

export type GenerateOutcome =
  | { ok: true; sceneSpec: SceneSpec; hash: string; manifest: Manifest; attempts: Attempt[]; model: string }
  | {
      ok: false;
      kind: FailureKind;
      /** Plain-language message for the user (REQ-STU-010). */
      message: string;
      attempts: Attempt[];
      /** The last parseable object from the model, for hand repair. */
      lastSceneSpec: unknown;
    };

export interface GenerateConfig {
  url: string;
  apiKey: string;
}

const fail = (
  kind: FailureKind,
  message: string,
  extra: { attempts?: Attempt[]; lastSceneSpec?: unknown } = {},
): GenerateOutcome => ({
  ok: false,
  kind,
  message,
  attempts: extra.attempts ?? [],
  lastSceneSpec: extra.lastSceneSpec ?? null,
});

const isObject = (v: unknown): v is Record<string, unknown> =>
  v !== null && typeof v === 'object' && !Array.isArray(v);

export async function requestScene(
  prompt: string,
  config: GenerateConfig,
  fetchImpl: typeof fetch = fetch,
  signal?: AbortSignal,
): Promise<GenerateOutcome> {
  if (config.url === '') {
    return fail('misconfigured', 'Generating from a prompt is not set up in this build. Use an example, or paste a Scene Spec.');
  }

  let response: Response;
  try {
    response = await fetchImpl(config.url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-api-key': config.apiKey },
      body: JSON.stringify({ prompt }),
      ...(signal === undefined ? {} : { signal }),
    });
  } catch (e) {
    if (e instanceof DOMException && e.name === 'AbortError') return fail('cancelled', 'Generation cancelled.');
    return fail('offline', 'Could not reach the generator. Check your connection. Examples still work offline.');
  }

  let body: unknown;
  try {
    body = await response.json();
  } catch {
    body = null;
  }
  const data = isObject(body) ? body : {};
  const error = isObject(data.error) ? data.error : {};
  const code = typeof error.code === 'string' ? error.code : '';
  const message = typeof error.message === 'string' ? error.message : '';
  const attempts = Array.isArray(data.attempts) ? (data.attempts as Attempt[]) : [];

  if (response.ok) {
    if (!isObject(data.sceneSpec) || typeof data.hash !== 'string' || !isObject(data.manifest)) {
      return fail('unavailable', 'The generator sent a reply this page could not read. Try again.');
    }
    return {
      ok: true,
      sceneSpec: data.sceneSpec as unknown as SceneSpec,
      hash: data.hash,
      manifest: data.manifest as unknown as Manifest,
      attempts,
      model: typeof data.model === 'string' ? data.model : '',
    };
  }

  switch (response.status) {
    case 401:
      return fail('unauthorized', 'The generator rejected this page\u2019s API key. The site may be misconfigured.');
    case 400:
    case 413:
      return fail('bad_request', message || 'The request was not accepted. Check the prompt length (500 characters at most).');
    case 422:
      if (code === 'UNSUPPORTED_REQUEST') {
        return fail('unsupported', message ? `That can\u2019t be drawn here: ${message}` : 'That can\u2019t be drawn with the available shapes.', { attempts });
      }
      return fail(
        'invalid',
        'The model could not produce a valid Scene Spec. Its last attempt is in the editor with the problems listed, so you can fix it by hand.',
        { attempts, lastSceneSpec: data.lastSceneSpec },
      );
    case 429:
      return fail('rate_limited', 'The generator is busy. Try again in a moment, or use an example.');
    default:
      return fail('unavailable', 'The generator is having trouble. Try again later. Examples still work.');
  }
}
