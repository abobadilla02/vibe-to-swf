/**
 * Self-hosted Ruffle, loaded on demand.
 *
 * Ruffle cannot be bundled: it fetches its .wasm and chunk files at runtime
 * relative to `publicPath`. The files are copied to /ruffle at build time
 * (scripts/copy-ruffle.mjs), so everything is same-origin and the version is
 * the one pinned in package.json.
 */

export interface RuffleInstance {
  load(options: { data: ArrayBuffer | Uint8Array; swfFileName?: string }): Promise<void>;
}

export interface RufflePlayerElement extends HTMLElement {
  ruffle(): RuffleInstance;
  pause?: () => void;
  play?: () => void;
}

interface RuffleGlobal {
  config?: Record<string, unknown>;
  newest(): { createPlayer(): RufflePlayerElement } | null;
}

declare global {
  interface Window {
    RufflePlayer?: RuffleGlobal | { config: Record<string, unknown> };
  }
}

let loading: Promise<void> | null = null;

export function ruffleBaseUrl(): string {
  return new URL(`${import.meta.env.BASE_URL}ruffle/`, document.baseURI).href;
}

export function loadRuffle(): Promise<void> {
  loading ??= new Promise<void>((resolve, reject) => {
    // The config object must exist before ruffle.js runs.
    window.RufflePlayer = {
      config: {
        publicPath: ruffleBaseUrl(),
        autoplay: 'on',
        unmuteOverlay: 'hidden',
        splashScreen: false,
        logLevel: 'warn',
        // No backgroundColor here on purpose (REQ-STU-014): the stage colour belongs to the
        // file. Overriding it in the player would make the preview differ from the export.
      },
    };
    const script = document.createElement('script');
    script.src = `${ruffleBaseUrl()}ruffle.js`;
    script.async = true;
    script.onload = () => resolve();
    script.onerror = () => {
      loading = null; // allow a retry
      reject(new Error('The SWF player could not be loaded.'));
    };
    document.head.appendChild(script);
  });
  return loading;
}

export function createPlayer(): RufflePlayerElement {
  const ruffle = window.RufflePlayer as RuffleGlobal | undefined;
  const player = ruffle?.newest?.()?.createPlayer();
  if (player === undefined) throw new Error('The SWF player is not available.');
  return player;
}
