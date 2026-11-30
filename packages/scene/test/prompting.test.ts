import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  DEMO_A,
  DEMO_B,
  KIT_PLACEHOLDER,
  SCENE_LIMITS,
  COMPILABLE_GENERATORS,
  TRACK_PARENTS_COMPILE,
  SCENE_VOCABULARY,
  buildFixRequest,
  buildPromptKit,
  buildSystemPrompt,
  compile,
  extractJsonObject,
  validateSceneSpec,
} from '../src/index.js';

const object = fc.dictionary(fc.string({ maxLength: 8 }), fc.jsonValue({ maxDepth: 3 }), { maxKeys: 6 });
// Prose that cannot contain an object start, so the first object is unambiguous.
const prose = fc.string({ maxLength: 40 }).map((s) => s.replace(/[{}]/g, ' '));
const fenceLang = fc.constantFrom('', 'json', 'JSON', 'js');

describe('PROP-STU-002: extraction recovers the spec from any wrapping', () => {
  it('bare, fenced, with prose before and after', () => {
    fc.assert(
      fc.property(object, prose, prose, fenceLang, fc.boolean(), (obj, before, after, lang, pretty) => {
        const text = pretty ? JSON.stringify(obj, null, 2) : JSON.stringify(obj);
        const wrapped = [
          text,
          `\`\`\`${lang}\n${text}\n\`\`\``,
          `${before}\n${text}`,
          `${before}\n\`\`\`${lang}\n${text}\n\`\`\`\n${after}`,
        ];
        return wrapped.every((w) => {
          const r = extractJsonObject(w);
          return r.ok && JSON.stringify(r.value) === JSON.stringify(JSON.parse(text));
        });
      }),
      { numRuns: 1000 },
    );
  });
});

describe('PROP-STU-003: the request cannot break out of its tags', () => {
  it('exactly one opening and one closing tag, request escaped between them', () => {
    fc.assert(
      fc.property(fc.string({ maxLength: 200 }), (request) => {
        const kit = buildPromptKit(request);
        const system = buildSystemPrompt();
        // Count tags in the part the user controls (after the fixed system prompt).
        const tail = kit.slice(system.length);
        const opens = tail.split('<request>').length - 1;
        const closes = tail.split('</request>').length - 1;
        return opens === 1 && closes === 1 && !/<(?!\/?request>)/.test(tail);
      }),
      { numRuns: 1000 },
    );
  });

  it('uses a visible placeholder for an empty request', () => {
    for (const empty of ['', '   ', '\n\t']) expect(buildPromptKit(empty)).toContain(KIT_PLACEHOLDER);
    expect(buildPromptKit('rain')).not.toContain(KIT_PLACEHOLDER);
  });

  it('ends with the one-line reply instruction', () => {
    expect(buildPromptKit('rain').endsWith('Reply with the JSON object only.')).toBe(true);
  });
});

describe('PROP-STU-004: the fix request is capped', () => {
  const diag = fc.record({
    severity: fc.constant('error' as const),
    code: fc.string({ minLength: 1, maxLength: 12 }),
    path: fc.stringMatching(/^\/[a-z0-9/]{0,20}$/),
    message: fc.string({ maxLength: 40 }),
  });

  it('contains each of the first 20 paths and never more than 20 entries', () => {
    fc.assert(
      fc.property(fc.array(diag, { maxLength: 60, size: 'max' }), (ds) => {
        const text = buildFixRequest(ds);
        // The embedded list is the one JSON array on its own line.
        const lines = text.split('\n').filter((l) => l.startsWith('[') && l.endsWith(']'));
        const list = JSON.parse(lines[0] ?? '[]') as Array<{ path: string }>;
        return list.length === Math.min(ds.length, 20) && ds.slice(0, 20).every((d, i) => list[i]?.path === d.path);
      }),
      { numRuns: 500 },
    );
  });

  it('says how many were left out', () => {
    const many = Array.from({ length: 25 }, (_, i) => ({ severity: 'error' as const, code: 'X', path: `/p${i}`, message: 'm' }));
    expect(buildFixRequest(many)).toContain('5 more not shown');
  });
});

describe('PROP-STU-005: the kit teaches the whole vocabulary', () => {
  const kit = buildPromptKit('rain');

  it('names every generator, shape, property and easing', () => {
    for (const g of COMPILABLE_GENERATORS) expect(kit).toContain(`"${g}"`);
    for (const s of SCENE_VOCABULARY.shapes) expect(kit).toContain(`"type": "${s}"`);
    for (const p of SCENE_VOCABULARY.animateProperties) expect(kit).toContain(`"${p}"`);
    for (const e of SCENE_VOCABULARY.easings) expect(kit).toContain(`"${e}"`);
  });

  it('embeds both examples, and both validate and compile', () => {
    for (const demo of [DEMO_A, DEMO_B]) {
      expect(kit).toContain(JSON.stringify(demo));
      expect(validateSceneSpec(demo).diagnostics).toEqual([]);
      expect(compile(demo, { format: 'fws' }).swfBytes).not.toBeNull();
    }
  });

  it('REQ-PRM-011: states the cycles limit and says it is one short looping scene', () => {
    expect(kit).toContain(`Never set "cycles" above ${SCENE_LIMITS.maxCycles}`);
    expect(kit).toContain('wider from/to range');
    expect(kit).toContain('ONE short looping scene');
    expect(kit).toContain('never stretch "frameCount" or "cycles" to fill a requested duration');
    // With track compiling, a requested length is honoured for track scenes (REQ-PRM-011 b).
    expect(kit).toContain('With "track", keyframes script different moves across the scene, so a requested length IS meaningful');
    expect(kit).toContain(`frameCount at most ${SCENE_LIMITS.maxFrames}`);
  });

  it('never teaches a generator that compile() refuses', () => {
    for (const g of SCENE_VOCABULARY.generators) {
      if (COMPILABLE_GENERATORS.includes(g)) continue;
      expect(kit, g).not.toContain(`"${g}"`);
    }
    // parent / attach are taught only once they compile (REQ-KEY-043).
    if (!TRACK_PARENTS_COMPILE) {
      for (const word of ['"parent"', '"attach"']) expect(kit, word).not.toContain(word);
    }
  });

  it('still teaches the line shape, which compiles', () => {
    expect(kit).toContain('"type": "line"');
  });

  it('is deterministic', () => {
    expect(buildPromptKit('rain')).toBe(kit);
  });
});
