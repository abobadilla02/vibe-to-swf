/**
 * Runtime configuration (REQ-STU-015).
 *
 * One build serves any deployment: the deployed site has a `config.json` next to
 * `index.html`, written by the infrastructure stack with the real Function URL.
 * Locally there is no such file, so the build-time `VITE_*` values are used.
 *
 * Both values are public: anyone who opens the site can read them.
 */

export interface RuntimeConfig {
  /** Lambda Function URL including `/generate`; empty disables prompt generation. */
  generateUrl: string;
  apiKey: string;
}

export const CONFIG_TIMEOUT_MS = 3000;

/** Values compiled into the bundle from `.env` (local development). */
export function buildTimeConfig(): RuntimeConfig {
  return {
    generateUrl: String(import.meta.env.VITE_GENERATE_URL ?? '').trim(),
    apiKey: String(import.meta.env.VITE_API_KEY ?? '').trim(),
  };
}

const isHttpUrl = (value: string): boolean => {
  try {
    const { protocol } = new URL(value);
    return protocol === 'https:' || protocol === 'http:';
  } catch {
    return false;
  }
};

/**
 * Read `config.json`. Its values override `fallback`, field by field. Anything wrong
 * with it (missing, slow, not JSON, wrong shape, a non-http URL) means "use the fallback".
 * Never throws and never waits longer than `timeoutMs`.
 */
export async function loadConfig(
  fallback: RuntimeConfig = buildTimeConfig(),
  fetchImpl: typeof fetch = fetch,
  url = './config.json',
  timeoutMs = CONFIG_TIMEOUT_MS,
): Promise<RuntimeConfig> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetchImpl(url, { cache: 'no-store', signal: controller.signal });
    if (!response.ok) return fallback;

    // A static host may answer a missing file with index.html; that is not JSON.
    const body: unknown = await response.json();
    if (body === null || typeof body !== 'object' || Array.isArray(body)) return fallback;

    const file = body as Record<string, unknown>;
    const generateUrl =
      typeof file.generateUrl === 'string' && isHttpUrl(file.generateUrl.trim())
        ? file.generateUrl.trim()
        : fallback.generateUrl;
    const apiKey = typeof file.apiKey === 'string' ? file.apiKey.trim() : fallback.apiKey;
    return { generateUrl, apiKey };
  } catch {
    return fallback;
  } finally {
    clearTimeout(timer);
  }
}
