import { useEffect, useRef } from 'react';

interface Props {
  title: string;
  text: string;
  onClose(): void;
}

/** Shown when the clipboard is unavailable: the text, selected, ready to copy by hand (REQ-STU-021). */
export function CopyFallback({ title, text, onClose }: Props) {
  const ref = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    ref.current?.focus();
    ref.current?.select();
  }, [text]);

  return (
    <section aria-labelledby="fallback-heading" className="card">
      <h2 id="fallback-heading">{title}</h2>
      <p className="hint">Copying automatically did not work here. Select all and copy this text yourself.</p>
      <textarea ref={ref} className="editor" readOnly value={text} rows={10} aria-labelledby="fallback-heading" />
      <div className="row">
        <button type="button" className="secondary" onClick={onClose}>
          Close
        </button>
      </div>
    </section>
  );
}
