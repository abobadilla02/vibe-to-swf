import { useEffect, useRef, useState } from 'react';
import { createPlayer, loadRuffle, type RufflePlayerElement } from '../lib/ruffle';
import type { Build } from '../state';

interface Props {
  build: Build | null;
  fileName: string;
  /** Spoken description of the animation (REQ-STU-012). */
  description: string;
  paused: boolean;
}

/**
 * Plays the exact bytes the Export button downloads (REQ-STU-005).
 * The player element is created once; new bytes are loaded into it.
 */
export function RufflePreview({ build, fileName, description, paused }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const player = useRef<RufflePlayerElement | null>(null);
  const pausedRef = useRef(paused);
  pausedRef.current = paused;

  const [ready, setReady] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  // Create the player once.
  useEffect(() => {
    let cancelled = false;
    loadRuffle()
      .then(() => {
        if (cancelled || host.current === null) return;
        const element = createPlayer();
        element.className = 'ruffle-player';
        host.current.appendChild(element);
        player.current = element;
        setReady(true);
      })
      .catch((e: unknown) => setProblem(e instanceof Error ? e.message : 'The SWF player failed to start.'));
    return () => {
      cancelled = true;
      player.current?.remove();
      player.current = null;
      setReady(false);
    };
  }, []);

  // Load new bytes whenever the build changes.
  useEffect(() => {
    const element = player.current;
    if (!ready || element === null || build === null) return;
    let stale = false;
    setProblem(null);
    element
      .ruffle()
      // A copy: the player may take ownership of the buffer, and Export must stay intact.
      .load({ data: build.bytes.slice(), swfFileName: fileName })
      .then(() => {
        if (!stale && pausedRef.current) element.pause?.();
      })
      .catch((e: unknown) => {
        if (!stale) setProblem(e instanceof Error ? e.message : 'The SWF could not be played.');
      });
    return () => {
      stale = true;
    };
  }, [ready, build, fileName]);

  // Pause and play.
  useEffect(() => {
    const element = player.current;
    if (!ready || element === null) return;
    if (paused) element.pause?.();
    else element.play?.();
  }, [paused, ready]);

  const aspect = build ? `${build.manifest.canvasWidthPt} / ${build.manifest.canvasHeightPt}` : '550 / 400';

  return (
    <div>
      <div
        className="preview-frame"
        style={{ aspectRatio: aspect }}
        role="img"
        aria-label={build === null ? 'Animation preview. Nothing loaded yet.' : description}
        data-testid="preview"
      >
        <div ref={host} className="preview-host" />
        {build === null && <p className="preview-empty">Your animation appears here.</p>}
      </div>
      {problem !== null && (
        <p className="error-text" role="alert">
          {problem}
        </p>
      )}
    </div>
  );
}
