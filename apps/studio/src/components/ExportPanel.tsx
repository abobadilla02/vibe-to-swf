import { exportFileName } from '../lib/slug';
import type { Build } from '../state';
import type { Format } from '../worker/protocol';

interface Props {
  build: Build | null;
  name: string;
  format: Format;
  onFormat(format: Format): void;
  busy: boolean;
}

/** Download exactly the bytes being previewed. */
function download(build: Build, name: string): void {
  const blob = new Blob([build.bytes.slice()], { type: 'application/x-shockwave-flash' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = exportFileName(name, build.hash);
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function ExportPanel({ build, name, format, onFormat, busy }: Props) {
  return (
    <div className="export">
      <fieldset className="format" disabled={busy}>
        <legend>File format</legend>
        <label>
          <input type="radio" name="format" value="cws" checked={format === 'cws'} onChange={() => onFormat('cws')} />
          CWS <span className="hint">compressed, smaller (recommended)</span>
        </label>
        <label>
          <input type="radio" name="format" value="fws" checked={format === 'fws'} onChange={() => onFormat('fws')} />
          FWS <span className="hint">uncompressed, easier to inspect</span>
        </label>
      </fieldset>
      <button
        type="button"
        className="primary"
        disabled={build === null || busy}
        onClick={() => build !== null && download(build, name)}
      >
        Export SWF
      </button>
    </div>
  );
}
