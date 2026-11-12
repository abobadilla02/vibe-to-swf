/**
 * The contract between this stack and the Studio (REQ-STU-015, REQ-INF-021).
 *
 * The stack writes this object to `config.json` next to `index.html` at deploy time; the
 * Studio's `loadConfig` reads it before the first render. Keep the field names in sync with
 * `RuntimeConfig` in apps/studio/src/config.ts (both sides are tested against this shape).
 *
 * Both values are public: anyone who opens the site can read them.
 */
export interface SiteConfig {
  /** Function URL including the `/generate` path. */
  generateUrl: string;
  /** The shared key sent as `x-api-key`. A speed bump, not a secret (REQ-INF-012). */
  apiKey: string;
}

export const SITE_CONFIG_KEYS = ['generateUrl', 'apiKey'] as const;

/** Files that must never be cached by browsers: they point at everything else. */
export const SHELL_FILES = ['index.html', 'config.json', 'ruffle/ruffle.js'] as const;
