import { describe, expect, it } from 'vitest';
import { exportFileName, slugify } from '../src/lib/slug';
import { formatBytes, hashCheck, initialState, reducer, statusMessage, type Action, type Build, type State } from '../src/state';

const manifest = {
  frameCount: 60, frameRate: 24, canvasWidthPt: 550, canvasHeightPt: 400,
  characterCount: 3, layerCount: 2, byteSize: 2048,
};
const build = (over: Partial<Build> = {}): Build => ({
  bytes: new Uint8Array(2048), hash: 'a'.repeat(64), manifest, format: 'cws', specText: '{"x":1}', ...over,
});
const run = (actions: Action[], from: State = initialState) => actions.reduce(reducer, from);

describe('reducer — flows', () => {
  it('example: loadExample -> compileOk is ready with a build and no server info', () => {
    const s = run([
      { type: 'loadExample', specText: '{"x":1}', name: 'Neon rain' },
      { type: 'compileOk', build: build(), diagnostics: [] },
    ]);
    expect(s).toMatchObject({ status: 'ready', source: 'example', name: 'Neon rain', server: null, error: null });
    expect(s.build?.hash).toBe('a'.repeat(64));
  });

  it('generate: start -> ok keeps the previous build visible, then compiles', () => {
    const before = run([{ type: 'loadExample', specText: '{}', name: 'a' }, { type: 'compileOk', build: build(), diagnostics: [] }]);
    const generating = run([{ type: 'generateStart' }], before);
    expect(generating.status).toBe('generating');
    expect(generating.build).toBe(before.build);

    const attempts = [{ attempt: 1, ok: true, diagnostics: [] }];
    const s = run([{ type: 'generateOk', specText: '{"x":1}', name: 'snow', server: { hash: 'h', specText: '{"x":1}' }, attempts }], generating);
    expect(s).toMatchObject({ status: 'compiling', source: 'generated', name: 'snow', attempts });
  });

  it('generate failure hands the model\u2019s last attempt to the editor with its problems', () => {
    const diagnostics = [{ severity: 'error' as const, code: 'SCHEMA_VIOLATION', message: 'm', path: '/frameCount' }];
    const attempts = [{ attempt: 1, ok: false, diagnostics }];
    const s = run([
      { type: 'generateStart' },
      { type: 'generateFail', error: { kind: 'invalid', message: 'no' }, attempts, lastSpecText: '{"frameCount":0}' },
    ]);
    expect(s).toMatchObject({ status: 'error', specText: '{"frameCount":0}', source: 'edited', diagnostics, server: null });
  });

  it('generate failure without a spec leaves the editor alone', () => {
    const s = run([
      { type: 'editSpec', text: 'mine' },
      { type: 'generateFail', error: { kind: 'unsupported', message: 'x' }, attempts: [], lastSpecText: null },
    ]);
    expect(s.specText).toBe('mine');
    expect(s.status).toBe('error');
  });

  it('cancelling returns to idle without a build and to ready with one', () => {
    expect(run([{ type: 'generateStart' }, { type: 'generateCancelled' }]).status).toBe('idle');
    const withBuild = run([{ type: 'loadExample', specText: '{}', name: 'a' }, { type: 'compileOk', build: build(), diagnostics: [] }, { type: 'generateStart' }, { type: 'generateCancelled' }]);
    expect(withBuild.status).toBe('ready');
  });

  it('compile failure keeps the last good build and reports the first error', () => {
    const good = run([{ type: 'loadExample', specText: '{}', name: 'a' }, { type: 'compileOk', build: build(), diagnostics: [] }]);
    const s = run([{ type: 'compileFail', diagnostics: [{ severity: 'warning', code: 'W', message: 'warn', path: '/' }, { severity: 'error', code: 'E', message: 'bad frame count', path: '/frameCount' }] }], good);
    expect(s.status).toBe('error');
    expect(s.error?.message).toBe('bad frame count');
    expect(s.build).toBe(good.build);
  });

  it('editing marks the source edited and leaves the build and status alone', () => {
    const ready = run([{ type: 'loadExample', specText: '{}', name: 'a' }, { type: 'compileOk', build: build(), diagnostics: [] }]);
    const s = run([{ type: 'editSpec', text: '{"y":2}' }], ready);
    expect(s).toMatchObject({ source: 'edited', specText: '{"y":2}', status: 'ready', build: ready.build });
  });

  it('a successful compile clears a previous error', () => {
    const s = run([
      { type: 'compileFail', diagnostics: [{ severity: 'error', code: 'E', message: 'm', path: '/' }] },
      { type: 'compileStart' },
      { type: 'compileOk', build: build(), diagnostics: [] },
    ]);
    expect(s).toMatchObject({ status: 'ready', error: null, diagnostics: [] });
  });
});

describe('hashCheck (REQ-STU-009)', () => {
  const generated = (b: Partial<Build>, serverHash = 'a'.repeat(64)): State =>
    run([
      { type: 'generateOk', specText: '{"x":1}', name: 'n', server: { hash: serverHash, specText: '{"x":1}' }, attempts: [] },
      { type: 'compileOk', build: build(b), diagnostics: [] },
    ]);

  it('matches when browser and server hashes are equal for the same text and CWS', () => {
    expect(hashCheck(generated({}))).toBe('match');
  });
  it('reports a mismatch when they differ', () => {
    expect(hashCheck(generated({ hash: 'b'.repeat(64) }))).toBe('mismatch');
  });
  it('is not applicable for FWS, because the server hashes CWS', () => {
    expect(hashCheck(generated({ format: 'fws' }))).toBe('na');
  });
  it('is not applicable once the user has compiled different text', () => {
    expect(hashCheck(generated({ specText: '{"x":2}' }))).toBe('na');
  });
  it('is not applicable for examples or before any build', () => {
    expect(hashCheck(run([{ type: 'loadExample', specText: '{}', name: 'a' }, { type: 'compileOk', build: build(), diagnostics: [] }]))).toBe('na');
    expect(hashCheck(initialState)).toBe('na');
  });
});

describe('statusMessage and formatting', () => {
  it('has a message for every status', () => {
    for (const status of ['idle', 'generating', 'compiling', 'ready', 'error'] as const) {
      expect(statusMessage({ ...initialState, status, error: { kind: 'x', message: 'boom' } }).length).toBeGreaterThan(3);
    }
    expect(statusMessage({ ...initialState, status: 'error', error: { kind: 'x', message: 'boom' } })).toBe('boom');
  });

  it('ready message names the scene, size and format', () => {
    const s = run([{ type: 'loadExample', specText: '{}', name: 'Neon rain' }, { type: 'compileOk', build: build(), diagnostics: [] }]);
    expect(statusMessage(s)).toBe('Ready: Neon rain, 2.0 KB CWS.');
  });

  it('formats byte sizes', () => {
    expect(formatBytes(12)).toBe('12 bytes');
    expect(formatBytes(2048)).toBe('2.0 KB');
    expect(formatBytes(5 * 1024 * 1024)).toBe('5.00 MB');
  });
});

describe('slug and export file name (REQ-STU-007)', () => {
  it('makes file-safe slugs', () => {
    expect(slugify('A pulsing NEON green rain!')).toBe('a-pulsing-neon-green-rain');
    expect(slugify('  Café ñandú / ../etc  ')).toBe('cafe-nandu-etc');
    expect(slugify('日本語')).toBe('scene');
    expect(slugify('')).toBe('scene');
    expect(slugify('x'.repeat(100))).toHaveLength(40);
  });

  it('never ends or starts with a dash, even after truncation', () => {
    const s = slugify('abcdefghij-'.repeat(10));
    expect(s).not.toMatch(/^-|-$/);
  });

  it('names the file <slug>-<hash12>.swf', () => {
    expect(exportFileName('Neon rain', 'abcdef0123456789ffff')).toBe('neon-rain-abcdef012345.swf');
  });
});
