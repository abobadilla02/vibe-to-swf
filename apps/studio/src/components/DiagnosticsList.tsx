import type { UiDiagnostic } from '../state';

interface Props {
  diagnostics: UiDiagnostic[];
  onSelect(diagnostic: UiDiagnostic): void;
  onCopyFix(): void;
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

export function DiagnosticsList({ diagnostics, onSelect, onCopyFix }: Props) {
  if (diagnostics.length === 0) return null;

  const errors = diagnostics.filter((d) => d.severity === 'error').length;
  const warnings = diagnostics.length - errors;

  return (
    <section aria-labelledby="problems-heading" className="card">
      <h2 id="problems-heading">
        Problems{' '}
        <span className="count">
          ({[errors > 0 && plural(errors, 'error'), warnings > 0 && plural(warnings, 'warning')].filter(Boolean).join(', ')})
        </span>
      </h2>
      <p className="hint">Select a problem to jump to it in the Scene Spec.</p>
      {errors > 0 && (
        <div className="row">
          <button type="button" className="secondary" onClick={onCopyFix}>
            Copy fix request
          </button>
          <span className="hint">Paste it back to the assistant that wrote the spec.</span>
        </div>
      )}
      <ul className="problems">
        {diagnostics.map((d, i) => (
          <li key={`${d.code}:${d.path}:${i}`}>
            <button type="button" className="problem" onClick={() => onSelect(d)}>
              <span className={d.severity === 'error' ? 'badge badge-error' : 'badge badge-warning'}>
                {d.severity === 'error' ? 'Error' : 'Warning'}
              </span>
              <span className="problem-message">{d.message}</span>
              <span className="problem-meta">
                <code>{d.code}</code> at <code>{d.path}</code>
              </span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
