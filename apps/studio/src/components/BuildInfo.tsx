import { formatBytes, type Build, type HashCheck } from '../state';

interface Props {
  build: Build;
  check: HashCheck;
  serverHash: string | null;
}

export function BuildInfo({ build, check, serverHash }: Props) {
  const m = build.manifest;
  return (
    <div className="build-info">
      <dl>
        <div>
          <dt>Format</dt>
          <dd>{build.format.toUpperCase()}</dd>
        </div>
        <div>
          <dt>Size</dt>
          <dd>{formatBytes(build.bytes.byteLength)}</dd>
        </div>
        <div>
          <dt>Animation</dt>
          <dd>
            {m.frameCount} frames at {m.frameRate} fps
          </dd>
        </div>
        <div>
          <dt>Canvas</dt>
          <dd>
            {m.canvasWidthPt} by {m.canvasHeightPt} pt
          </dd>
        </div>
        <div>
          <dt>Layers</dt>
          <dd>{m.layerCount}</dd>
        </div>
        <div>
          <dt>SHA-256</dt>
          <dd>
            <code title={build.hash}>{build.hash.slice(0, 12)}</code>
          </dd>
        </div>
      </dl>

      {check === 'match' && (
        <p className="check check-ok" data-testid="hash-check">
          <span aria-hidden="true">{'\u2713'} </span>Identical bytes in browser and server
        </p>
      )}
      {check === 'mismatch' && (
        <p className="check check-bad" data-testid="hash-check" role="alert">
          <span aria-hidden="true">{'\u26A0'} </span>Browser and server differ
          <span className="hash-pair">
            browser <code>{build.hash.slice(0, 12)}</code>, server <code>{(serverHash ?? '').slice(0, 12)}</code>
          </span>
        </p>
      )}
    </div>
  );
}
