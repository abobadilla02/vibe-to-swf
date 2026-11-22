export const MAX_PROMPT_CHARS = 500;

interface Props {
  value: string;
  onChange(value: string): void;
  onGenerate(): void;
  onCancel(): void;
  onCopyKit(): void;
  generating: boolean;
  /** False when the build has no generate URL: the examples and editor still work. */
  enabled: boolean;
}

export function PromptInput({ value, onChange, onGenerate, onCancel, onCopyKit, generating, enabled }: Props) {
  const empty = value.trim() === '';
  const canSubmit = enabled && !generating && !empty;

  return (
    <section aria-labelledby="prompt-heading" className="card">
      <h2 id="prompt-heading">Describe an animation</h2>
      <label htmlFor="prompt" className="visually-hidden">
        Animation description
      </label>
      <textarea
        id="prompt"
        className="prompt"
        value={value}
        maxLength={MAX_PROMPT_CHARS}
        rows={3}
        placeholder="A pulsing neon green digital rain over 60 frames"
        aria-describedby="prompt-help prompt-count"
        disabled={generating}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && canSubmit) {
            e.preventDefault();
            onGenerate();
          }
        }}
      />
      <div className="row">
        {generating ? (
          <button type="button" className="secondary" onClick={onCancel}>
            Cancel
          </button>
        ) : (
          <button type="button" className={enabled ? 'primary' : 'secondary'} onClick={onGenerate} disabled={!canSubmit} aria-describedby="prompt-help">
            Generate
          </button>
        )}
        <button type="button" className={enabled ? 'secondary' : 'primary'} onClick={onCopyKit}>
          Copy prompt kit
        </button>
        <span id="prompt-count" className="hint">
          {value.length} / {MAX_PROMPT_CHARS}
        </span>
      </div>
      <p id="prompt-help" className="hint">
        {enabled
          ? 'The model writes a Scene Spec, and your browser compiles it to a real SWF file. Cmd or Ctrl + Enter to generate.'
          : 'Generating from a prompt is not available on this site.'}{' '}
        To use any AI assistant instead: copy the prompt kit, paste it into the assistant, then paste its reply into the Scene
        Spec box below and compile. Nothing is sent from this page.
      </p>
    </section>
  );
}
