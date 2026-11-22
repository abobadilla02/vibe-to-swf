import { useImperativeHandle, useRef, type Ref } from 'react';
import { lineColumn } from '../lib/locate';

export interface SpecEditorHandle {
  /** Select a text range, focus the editor and scroll the range into view. */
  select(start: number, end: number): void;
}

interface Props {
  value: string;
  onChange(value: string): void;
  onCompile(): void;
  busy: boolean;
  /** Said once after the Studio extracted the JSON object from pasted text (REQ-STU-018). */
  notice: string | null;
  handle: Ref<SpecEditorHandle>;
}

export function SpecEditor({ value, onChange, onCompile, busy, notice, handle }: Props) {
  const ref = useRef<HTMLTextAreaElement>(null);

  useImperativeHandle(
    handle,
    () => ({
      select(start, end) {
        const ta = ref.current;
        if (ta === null) return;
        ta.focus();
        ta.setSelectionRange(start, Math.max(start, end));
        const lineHeight = Number.parseFloat(getComputedStyle(ta).lineHeight) || 20;
        const { line } = lineColumn(ta.value, start);
        ta.scrollTop = Math.max(0, (line - 3) * lineHeight);
      },
    }),
    [],
  );

  return (
    <section aria-labelledby="spec-heading" className="card">
      <h2 id="spec-heading">Scene Spec</h2>
      <p id="spec-help" className="hint">
        The animation as JSON. Edit it, then compile. Problems are listed with the exact place to fix.
      </p>
      <textarea
        ref={ref}
        className="editor"
        aria-labelledby="spec-heading"
        aria-describedby="spec-help"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && !busy && value.trim() !== '') {
            e.preventDefault();
            onCompile();
          }
        }}
        spellCheck={false}
        autoCapitalize="off"
        autoCorrect="off"
        wrap="off"
        rows={18}
      />
      <div className="row">
        <button type="button" onClick={onCompile} disabled={busy || value.trim() === ''}>
          Compile spec
        </button>
        <span className="hint">Cmd or Ctrl + Enter</span>
      </div>
      <p className="hint" role="status" aria-live="polite">
        {notice}
      </p>
    </section>
  );
}
