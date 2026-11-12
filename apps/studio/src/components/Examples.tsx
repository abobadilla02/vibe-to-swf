import { EXAMPLES } from '@vts/scene';

type Example = (typeof EXAMPLES)[number];

/** Bundled specs: they compile with no network, so the demo works even if the model is unavailable. */
export function Examples({ onLoad, disabled }: { onLoad(example: Example): void; disabled: boolean }) {
  return (
    <section aria-labelledby="examples-heading" className="card">
      <h2 id="examples-heading">Or start from an example</h2>
      <div className="row wrap">
        {EXAMPLES.map((example) => (
          <button key={example.id} type="button" className="secondary" disabled={disabled} onClick={() => onLoad(example)}>
            {example.title}
          </button>
        ))}
      </div>
      <p className="hint">Examples work offline: they compile in your browser.</p>
    </section>
  );
}
