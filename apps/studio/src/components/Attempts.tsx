import type { Attempt } from '../lib/generate-client';

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** Shows the model repairing its own output: each rejected try, then the accepted one (REQ-STU-008). */
export function Attempts({ attempts }: { attempts: Attempt[] }) {
  if (attempts.length === 0) return null;

  return (
    <section aria-labelledby="attempts-heading" className="card">
      <h2 id="attempts-heading">How the model got there</h2>
      <p className="hint">
        Every reply is checked by the compiler. Problems are sent back to the model by their exact location so it can repair its own answer.
      </p>
      <ol className="attempts">
        {attempts.map((a) => (
          <li key={a.attempt}>
            <p>
              <strong>Attempt {a.attempt}:</strong>{' '}
              {a.ok ? (
                <span className="ok">accepted</span>
              ) : (
                <span className="bad">rejected, {plural(a.diagnostics.length, 'problem')}</span>
              )}
            </p>
            {!a.ok && (
              <ul className="attempt-problems">
                {a.diagnostics.slice(0, 5).map((d, i) => (
                  <li key={i}>
                    <code>{d.path}</code> {d.message}
                  </li>
                ))}
                {a.diagnostics.length > 5 && <li>and {a.diagnostics.length - 5} more</li>}
              </ul>
            )}
          </li>
        ))}
      </ol>
    </section>
  );
}
