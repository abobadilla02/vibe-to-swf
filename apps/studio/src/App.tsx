import { buildFixRequest, buildPromptKit, extractJsonObject } from '@vts/scene';
import { useCallback, useEffect, useReducer, useRef, useState } from 'react';
import type { RuntimeConfig } from './config';
import { Attempts } from './components/Attempts';
import { BuildInfo } from './components/BuildInfo';
import { CopyFallback } from './components/CopyFallback';
import { DiagnosticsList } from './components/DiagnosticsList';
import { Examples } from './components/Examples';
import { ExportPanel } from './components/ExportPanel';
import { PromptInput } from './components/PromptInput';
import { RufflePreview } from './components/RufflePreview';
import { SpecEditor, type SpecEditorHandle } from './components/SpecEditor';
import { copyText } from './lib/clipboard';
import { CompileClient, type WorkerLike } from './lib/compile-client';
import { requestScene } from './lib/generate-client';
import { lineColumn, locate, parseJson } from './lib/locate';
import { exportFileName } from './lib/slug';
import { hashCheck, initialState, reducer, statusMessage, type UiDiagnostic } from './state';
import type { Format } from './worker/protocol';

const prefersReducedMotion = (): boolean =>
  typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

const pretty = (value: unknown): string => JSON.stringify(value, null, 2);

export function App({ config }: { config: RuntimeConfig }) {
  const [state, dispatch] = useReducer(reducer, initialState);
  const [paused, setPaused] = useState(prefersReducedMotion);
  const [notice, setNotice] = useState<string | null>(null);
  const [flash, setFlash] = useState<string | null>(null);
  const [fallback, setFallback] = useState<{ title: string; text: string } | null>(null);

  const editor = useRef<SpecEditorHandle>(null);
  const compiler = useRef<CompileClient | null>(null);
  const generation = useRef<AbortController | null>(null);

  // One worker, created on first use and replaced if it is ever abandoned.
  const getCompiler = useCallback((): CompileClient => {
    compiler.current ??= new CompileClient(
      () => new Worker(new URL('./worker/compile.worker.ts', import.meta.url), { type: 'module' }) as unknown as WorkerLike,
    );
    return compiler.current;
  }, []);

  useEffect(
    () => () => {
      generation.current?.abort();
      compiler.current?.dispose();
      compiler.current = null;
    },
    [],
  );

  const runCompile = useCallback(
    async (inputText: string, format: Format): Promise<void> => {
      let specText = inputText;
      dispatch({ type: 'compileStart' });

      // Syntax errors never reach the compiler (REQ-STU-003). A reply pasted from an assistant
      // often has prose or a code fence around the object: take the object out first (REQ-STU-018).
      let parsed = parseJson(specText);
      if (!parsed.ok) {
        const extracted = extractJsonObject(specText);
        if (extracted.ok) {
          const cleaned = pretty(extracted.value);
          dispatch({ type: 'editSpec', text: cleaned });
          setNotice('Extracted the JSON object from the pasted text.');
          specText = cleaned;
          parsed = parseJson(specText);
        }
      } else {
        setNotice(null);
      }
      if (!parsed.ok) {
        const { line, column } = lineColumn(specText, parsed.offset);
        dispatch({
          type: 'compileFail',
          diagnostics: [
            {
              severity: 'error',
              code: 'JSON_SYNTAX',
              message: `Line ${line}, column ${column}: ${parsed.message}`,
              path: '/',
              offset: parsed.offset,
            },
          ],
        });
        return;
      }

      const out = await getCompiler().compile(JSON.parse(specText), format);
      if (out.ok) {
        dispatch({
          type: 'compileOk',
          diagnostics: out.diagnostics,
          build: { bytes: out.bytes, hash: out.hash, manifest: out.manifest, format, specText },
        });
      } else if (!out.superseded) {
        dispatch({ type: 'compileFail', diagnostics: out.diagnostics });
      }
    },
    [getCompiler],
  );

  const onExample = (example: { title: string; spec: unknown }): void => {
    const specText = pretty(example.spec);
    dispatch({ type: 'loadExample', specText, name: example.title });
    void runCompile(specText, state.format);
  };

  const onGenerate = async (): Promise<void> => {
    const prompt = state.prompt.trim();
    if (prompt === '') return;

    generation.current?.abort();
    const controller = new AbortController();
    generation.current = controller;
    dispatch({ type: 'generateStart' });

    const out = await requestScene(prompt, { url: config.generateUrl, apiKey: config.apiKey }, fetch, controller.signal);
    if (generation.current !== controller) return; // replaced by a newer request

    if (out.ok) {
      const specText = pretty(out.sceneSpec);
      dispatch({ type: 'generateOk', specText, name: prompt, server: { hash: out.hash, specText }, attempts: out.attempts });
      await runCompile(specText, state.format);
    } else if (out.kind === 'cancelled') {
      dispatch({ type: 'generateCancelled' });
    } else {
      dispatch({
        type: 'generateFail',
        error: { kind: out.kind, message: out.message },
        attempts: out.attempts,
        lastSpecText: out.lastSceneSpec === null || out.lastSceneSpec === undefined ? null : pretty(out.lastSceneSpec),
      });
    }
  };

  const copyOrShow = async (title: string, text: string): Promise<void> => {
    if (await copyText(text)) {
      setFallback(null);
      setFlash(`${title}: copied to the clipboard.`);
    } else {
      setFlash(null);
      setFallback({ title, text });
    }
  };

  const onCopyKit = (): void => {
    void copyOrShow('Prompt kit', buildPromptKit(state.prompt));
  };

  const onCopyFix = (): void => {
    void copyOrShow('Fix request', buildFixRequest(state.diagnostics.filter((d) => d.severity === 'error')));
  };

  const onFormat = (format: Format): void => {
    dispatch({ type: 'setFormat', format });
    // Recompile what is previewed, so preview and export never differ (REQ-STU-007).
    const text = state.build?.specText ?? state.specText;
    if (text.trim() !== '') void runCompile(text, format);
  };

  const onSelectProblem = (d: UiDiagnostic): void => {
    if (d.offset !== undefined) {
      editor.current?.select(d.offset, d.offset + 1);
      return;
    }
    const found = locate(state.specText, d.path);
    if (found !== null) editor.current?.select(found.start, found.end);
  };

  const busy = state.status === 'generating' || state.status === 'compiling';
  const build = state.build;
  const fileName = build === null ? 'scene.swf' : exportFileName(state.name, build.hash);
  const description =
    build === null
      ? ''
      : `Animation preview of ${state.name || 'your scene'}: ${build.manifest.canvasWidthPt} by ${build.manifest.canvasHeightPt} points, ${build.manifest.frameCount} frames at ${build.manifest.frameRate} frames per second, looping.`;

  return (
    <>
      <a className="skip-link" href="#preview-heading">
        Skip to preview
      </a>
      <header className="site-header">
        <h1>Vibe-to-SWF</h1>
        <p>Flash authoring, resurrected. Describe an animation and get a real, Flash-compatible SWF file.</p>
      </header>

      <div className={state.status === 'error' ? 'status status-error' : 'status'} role="status" aria-live="polite" aria-atomic="true">
        {statusMessage(state)}
      </div>
      {/* Always in the DOM so screen readers hear the first message; only drawn when it has one. */}
      <div className={flash === null ? 'visually-hidden' : 'status'} role="status" aria-live="polite" aria-atomic="true">
        {flash}
      </div>
      {fallback !== null && <CopyFallback title={fallback.title} text={fallback.text} onClose={() => setFallback(null)} />}

      <main className="layout">
        <div className="column">
          <PromptInput
            value={state.prompt}
            onChange={(prompt) => dispatch({ type: 'setPrompt', prompt })}
            onGenerate={() => void onGenerate()}
            onCancel={() => generation.current?.abort()}
            onCopyKit={onCopyKit}
            generating={state.status === 'generating'}
            enabled={config.generateUrl !== ''}
          />
          <Examples onLoad={onExample} disabled={state.status === 'generating'} />
          <SpecEditor
            handle={editor}
            value={state.specText}
            onChange={(text) => {
              setNotice(null);
              dispatch({ type: 'editSpec', text });
            }}
            onCompile={() => void runCompile(state.specText, state.format)}
            busy={busy}
            notice={notice}
          />
        </div>

        <div className="column">
          <section aria-labelledby="preview-heading" className="card">
            <h2 id="preview-heading">Preview</h2>
            <RufflePreview build={build} fileName={fileName} description={description} paused={paused} />
            <div className="row wrap">
              <button
                type="button"
                className="secondary"
                aria-pressed={paused}
                disabled={build === null}
                onClick={() => setPaused((p) => !p)}
              >
                {paused ? 'Play' : 'Pause'}
              </button>
              {build !== null && state.status === 'error' && (
                <span className="hint">Showing the last successful build.</span>
              )}
            </div>
            <ExportPanel build={build} name={state.name} format={state.format} onFormat={onFormat} busy={busy} />
            {build !== null && <BuildInfo build={build} check={hashCheck(state)} serverHash={state.server?.hash ?? null} />}
          </section>

          <DiagnosticsList diagnostics={state.diagnostics} onSelect={onSelectProblem} onCopyFix={onCopyFix} />
          <Attempts attempts={state.attempts} />
        </div>
      </main>

      <footer className="site-footer">
        <p>
          The model only writes a short Scene Spec. Your browser validates and compiles it deterministically, so the same spec always
          produces the same bytes.
        </p>
      </footer>
    </>
  );
}
