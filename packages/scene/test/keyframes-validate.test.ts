/**
 * scene-keyframes task 1: schema and validation for the `line` shape, the `track`
 * generator and parent attachment (REQ-KEY-001, 002, 010, 011, 013, 020..023, 030..032, PROP-KEY-006).
 */
import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { compile, DEMO_A, SCENE_LIMITS, validateSceneSpec } from '../src/index.js';

type Json = Record<string, any>;

const black = '#000000';

/** A small valid figure: a torso, an arm that hangs from it, a forearm that hangs from the arm. */
function figure(): Json {
  return {
    version: '1.0',
    seed: 1,
    canvas: { width: 200, height: 200 },
    frameRate: 24,
    frameCount: 24,
    layers: [
      {
        id: 'torso',
        generator: 'track',
        params: { elements: [{ x: [{ frame: 0, value: 100 }], y: [{ frame: 0, value: 60 }] }] },
        shape: { type: 'line', x2: 0, y2: 40, width: 3, stroke: black },
      },
      {
        id: 'arm',
        generator: 'track',
        params: {
          elements: [
            {
              parent: { layer: 'torso' },
              attach: { x: 0, y: 6 },
              rotate: [
                { frame: 0, value: -20 },
                { frame: 12, value: 20, easing: 'easeInOut' },
                { frame: 23, value: -20 },
              ],
            },
          ],
        },
        shape: { type: 'line', x2: 0, y2: 24, width: 3, stroke: black },
      },
      {
        id: 'forearm',
        generator: 'track',
        params: {
          elements: [{ parent: { layer: 'arm' }, attach: { x: 0, y: 24 }, rotate: [{ frame: 0, value: 10 }] }],
        },
        shape: { type: 'line', x2: 0, y2: 22, width: 3, stroke: black },
      },
    ],
  };
}

const diagnose = (spec: unknown) => validateSceneSpec(spec).diagnostics;
const codes = (spec: unknown) => diagnose(spec).map((d) => d.code);
const clone = <T>(v: T): T => structuredClone(v);

/** Apply `edit` to a copy of the figure and return the diagnostics. */
const edited = (edit: (s: Json) => void) => {
  const s = figure();
  edit(s);
  return diagnose(s);
};
const only = (ds: ReturnType<typeof diagnose>, path: string) => ds.filter((d) => d.path === path);

describe('valid specs', () => {
  it('accepts the figure', () => {
    expect(validateSceneSpec(figure())).toMatchObject({ diagnostics: [] });
    expect(validateSceneSpec(figure()).spec).not.toBeNull();
  });

  it('accepts a line, a rect and a ring in the same scene as a track layer', () => {
    const s = figure();
    s.layers.push({
      id: 'box',
      generator: 'grid',
      params: { cols: 1, rows: 1, spacingX: 1, spacingY: 1 },
      shape: { type: 'rect', width: 10, height: 10, fill: '#ff0000' },
    });
    expect(diagnose(s)).toEqual([]);
  });

  it('accepts the existing demos unchanged', () => {
    expect(diagnose(DEMO_A)).toEqual([]);
  });

  it('REQ-KEY-030: the frame limit is 1800, and 1801 is refused', () => {
    expect(SCENE_LIMITS.maxFrames).toBe(1800);
    const ok = figure();
    ok.frameCount = 1800;
    expect(diagnose(ok)).toEqual([]);
    const tooMany = figure();
    tooMany.frameCount = 1801;
    expect(only(diagnose(tooMany), '/frameCount')).toHaveLength(1);
  });
});

describe('the line shape (REQ-KEY-001, 002)', () => {
  const line = (s: Json) => s.layers[0].shape;

  it('rejects a fill on a line, naming the field', () => {
    const d = edited((s) => (line(s).fill = '#ff0000'));
    expect(only(d, '/layers/0/shape/fill')).toHaveLength(1);
  });

  it('requires x2, y2, width and stroke', () => {
    for (const field of ['x2', 'y2', 'width', 'stroke']) {
      const d = edited((s) => delete line(s)[field]);
      expect(only(d, `/layers/0/shape/${field}`), field).not.toHaveLength(0);
    }
  });

  it('rejects a stroke on a rect, which is not a line', () => {
    const d = edited((s) => (s.layers[0].shape = { type: 'rect', width: 5, height: 5, fill: black, stroke: black }));
    expect(only(d, '/layers/0/shape/stroke')).toHaveLength(1);
  });

  it('requires fill on filled shapes, as before', () => {
    const d = edited((s) => (s.layers[0].shape = { type: 'circle', radius: 5 }));
    expect(only(d, '/layers/0/shape/fill')).toHaveLength(1);
  });

  it.each([0.49, 50.01, -1, 0])('rejects stroke width %s', (width) => {
    const d = edited((s) => (line(s).width = width));
    expect(only(d, '/layers/0/shape/width')).not.toHaveLength(0);
  });

  it.each([0.5, 1, 50])('accepts stroke width %s', (width) => {
    expect(edited((s) => (line(s).width = width))).toEqual([]);
  });

  it('rejects a bad stroke colour', () => {
    expect(only(edited((s) => (line(s).stroke = 'red')), '/layers/0/shape/stroke')).not.toHaveLength(0);
  });

  it('accepts an alpha stroke', () => {
    expect(edited((s) => (line(s).stroke = '#00ff8880'))).toEqual([]);
  });

  it('rejects a line with no length', () => {
    const d = edited((s) => {
      line(s).x2 = 0;
      line(s).y2 = 0;
    });
    expect(d.map((x) => x.code)).toEqual(['LINE_NO_LENGTH']);
    expect(d[0]?.path).toBe('/layers/0/shape/x2');
  });

  it('rejects a line longer than the shape limit, even when each coordinate is within it', () => {
    const max = SCENE_LIMITS.maxShapeDimensionPt;
    const d = edited((s) => {
      line(s).x2 = max * 0.8;
      line(s).y2 = max * 0.8;
    });
    expect(d.map((x) => x.code)).toEqual(['LINE_TOO_LONG']);
  });

  it('rejects a coordinate outside the limit', () => {
    expect(only(edited((s) => (line(s).x2 = SCENE_LIMITS.maxShapeDimensionPt + 1)), '/layers/0/shape/x2')).not.toHaveLength(0);
  });

  it('accepts a line that points up and left (negative coordinates)', () => {
    expect(
      edited((s) => {
        line(s).x2 = -30;
        line(s).y2 = -40;
      }),
    ).toEqual([]);
  });

  it('rejects an unknown key on a line', () => {
    expect(only(edited((s) => (line(s).cap = 'round')), '/layers/0/shape/cap')).toHaveLength(1);
  });
});

describe('keyframes (REQ-KEY-011)', () => {
  const rotate = (s: Json) => s.layers[1].params.elements[0].rotate as Json[];

  it('rejects a frame past the end of the scene', () => {
    const d = edited((s) => (rotate(s)[2]!.frame = 24));
    expect(d.map((x) => x.code)).toEqual(['KEYFRAME_OUT_OF_RANGE']);
    expect(d[0]?.path).toBe('/layers/1/params/elements/0/rotate/2/frame');
  });

  it('rejects frames that do not strictly increase, including equal ones', () => {
    const equal = edited((s) => (rotate(s)[1]!.frame = 0));
    expect(equal.map((x) => x.code)).toEqual(['KEYFRAME_ORDER']);
    const back = edited((s) => (rotate(s)[2]!.frame = 5));
    expect(back.map((x) => x.code)).toEqual(['KEYFRAME_ORDER']);
  });

  it('rejects a negative or fractional frame', () => {
    expect(only(edited((s) => (rotate(s)[0]!.frame = -1)), '/layers/1/params/elements/0/rotate/0/frame')).not.toHaveLength(0);
    expect(only(edited((s) => (rotate(s)[0]!.frame = 1.5)), '/layers/1/params/elements/0/rotate/0/frame')).not.toHaveLength(0);
  });

  it('rejects the pulse easing between keyframes', () => {
    expect(only(edited((s) => (rotate(s)[1]!.easing = 'pulse')), '/layers/1/params/elements/0/rotate/1/easing')).not.toHaveLength(0);
  });

  it('rejects an empty track and a track with too many keyframes', () => {
    expect(only(edited((s) => (s.layers[1].params.elements[0].rotate = [])), '/layers/1/params/elements/0/rotate')).not.toHaveLength(0);
    const tooMany = Array.from({ length: SCENE_LIMITS.maxKeyframes + 1 }, (_, i) => ({ frame: i % 24, value: i }));
    expect(only(edited((s) => (s.layers[1].params.elements[0].rotate = tooMany)), '/layers/1/params/elements/0/rotate')).not.toHaveLength(0);
  });

  it('rejects a non-number value and a missing value', () => {
    expect(only(edited((s) => (rotate(s)[0]!.value = '10')), '/layers/1/params/elements/0/rotate/0/value')).not.toHaveLength(0);
    expect(only(edited((s) => delete rotate(s)[0]!.value), '/layers/1/params/elements/0/rotate/0/value')).not.toHaveLength(0);
  });

  it('rejects an unknown track name and an unknown key inside a keyframe', () => {
    expect(only(edited((s) => (s.layers[1].params.elements[0].spin = [{ frame: 0, value: 1 }])), '/layers/1/params/elements/0/spin')).toHaveLength(1);
    expect(only(edited((s) => (rotate(s)[0]!.time = 3)), '/layers/1/params/elements/0/rotate/0/time')).toHaveLength(1);
  });

  it('accepts a single keyframe (a constant)', () => {
    expect(edited((s) => (s.layers[1].params.elements[0].rotate = [{ frame: 0, value: 45 }]))).toEqual([]);
  });

  it('reports every bad keyframe, not just the first', () => {
    const d = edited((s) => {
      rotate(s)[1]!.frame = 30;
      rotate(s)[2]!.frame = 31;
    });
    expect(d.filter((x) => x.code === 'KEYFRAME_OUT_OF_RANGE')).toHaveLength(2);
  });
});

describe('elements and scale (REQ-KEY-010, 013)', () => {
  it('rejects scale together with scaleX or scaleY', () => {
    const d = edited((s) => {
      const el = s.layers[0].params.elements[0];
      el.scale = [{ frame: 0, value: 1 }];
      el.scaleX = [{ frame: 0, value: 1 }];
    });
    expect(d.map((x) => x.code)).toContain('SCALE_MIXED');
    expect(only(d, '/layers/0/params/elements/0/scaleX')).not.toHaveLength(0);
  });

  it('rejects zero elements and more than the limit', () => {
    expect(only(edited((s) => (s.layers[0].params.elements = [])), '/layers/0/params/elements')).not.toHaveLength(0);
    const many = Array.from({ length: SCENE_LIMITS.maxTrackElements + 1 }, () => ({}));
    expect(only(edited((s) => (s.layers[0].params.elements = many)), '/layers/0/params/elements')).not.toHaveLength(0);
  });

  it('accepts the maximum number of elements, and an element with no tracks at all', () => {
    const max = Array.from({ length: SCENE_LIMITS.maxTrackElements }, () => ({}));
    expect(edited((s) => (s.layers[0].params.elements = max))).toEqual([]);
  });

  it('counts track elements in the placement budget', () => {
    const big = Array.from({ length: 32 }, () => ({}));
    const d = edited((s) => {
      s.frameCount = 1800;
      for (const l of s.layers) {
        l.params.elements = clone(big);
        for (const el of l.params.elements) delete el.parent;
      }
      // 3 layers x 32 elements x 1800 frames = 172,800: inside the budget. Add layers to pass it.
      for (let i = 0; i < 2; i++) {
        s.layers.push({ id: `extra${i}`, generator: 'track', params: { elements: clone(big) }, shape: { type: 'circle', radius: 2, fill: black } });
      }
    });
    expect(d.map((x) => x.code)).toContain('TOO_MANY_PLACEMENTS');
  });

  it('rejects an unknown key on params', () => {
    expect(only(edited((s) => (s.layers[0].params.loop = true)), '/layers/0/params/loop')).toHaveLength(1);
  });
});

describe('parent attachment (REQ-KEY-020..023)', () => {
  it('rejects an unknown parent layer', () => {
    const d = edited((s) => (s.layers[1].params.elements[0].parent.layer = 'ghost'));
    expect(d.map((x) => x.code)).toEqual(['PARENT_UNKNOWN']);
    expect(d[0]?.path).toBe('/layers/1/params/elements/0/parent/layer');
  });

  it('rejects a parent that comes later, which is also how a cycle would be written', () => {
    const later = edited((s) => (s.layers[0].params.elements[0].parent = { layer: 'arm' }));
    expect(later.map((x) => x.code)).toEqual(['PARENT_NOT_EARLIER']);
    const self = edited((s) => (s.layers[1].params.elements[0].parent = { layer: 'arm' }));
    expect(self.map((x) => x.code)).toEqual(['PARENT_NOT_EARLIER']);
  });

  it('rejects a parent that is not a track layer', () => {
    const d = edited((s) => {
      s.layers[0] = {
        id: 'torso',
        generator: 'grid',
        params: { cols: 1, rows: 1, spacingX: 1, spacingY: 1 },
        shape: { type: 'circle', radius: 3, fill: black },
      };
    });
    expect(d.map((x) => x.code)).toEqual(['PARENT_NOT_TRACK']);
  });

  it('rejects an element index that does not exist', () => {
    const d = edited((s) => (s.layers[1].params.elements[0].parent.element = 3));
    expect(d.map((x) => x.code)).toEqual(['PARENT_ELEMENT_RANGE']);
    expect(d[0]?.path).toBe('/layers/1/params/elements/0/parent/element');
  });

  it('accepts a parent element index that exists', () => {
    const d = edited((s) => {
      s.layers[0].params.elements.push({ x: [{ frame: 0, value: 5 }] });
      s.layers[1].params.elements[0].parent.element = 1;
    });
    expect(d).toEqual([]);
  });

  it('rejects scaleX or scaleY on an element that has children, pointing at that track', () => {
    const d = edited((s) => (s.layers[0].params.elements[0].scaleX = [{ frame: 0, value: 2 }]));
    expect(d.map((x) => x.code)).toEqual(['PARENT_NONUNIFORM_SCALE']);
    expect(d[0]?.path).toBe('/layers/0/params/elements/0/scaleX');
  });

  it('allows scaleX on an element that has no children', () => {
    expect(edited((s) => (s.layers[2].params.elements[0].scaleX = [{ frame: 0, value: 2 }]))).toEqual([]);
  });

  it('allows uniform scale on a parent', () => {
    expect(edited((s) => (s.layers[0].params.elements[0].scale = [{ frame: 0, value: 2 }]))).toEqual([]);
  });

  it('rejects attach without a parent', () => {
    const d = edited((s) => (s.layers[0].params.elements[0].attach = { x: 1, y: 1 }));
    expect(d.map((x) => x.code)).toEqual(['ATTACH_WITHOUT_PARENT']);
  });

  it('accepts attach with only one of x or y', () => {
    expect(edited((s) => (s.layers[1].params.elements[0].attach = { y: 5 }))).toEqual([]);
  });

  it('allows a chain of exactly the maximum depth and rejects one more', () => {
    const chain = (links: number): Json => {
      const s = figure();
      s.layers = [s.layers[0]];
      for (let i = 1; i <= links; i++) {
        s.layers.push({
          id: `link${i}`,
          generator: 'track',
          params: { elements: [{ parent: { layer: i === 1 ? 'torso' : `link${i - 1}` }, attach: { x: 0, y: 10 } }] },
          shape: { type: 'line', x2: 0, y2: 10, width: 2, stroke: black },
        });
      }
      return s;
    };
    expect(diagnose(chain(SCENE_LIMITS.maxParentDepth))).toEqual([]);
    const tooDeep = diagnose(chain(SCENE_LIMITS.maxParentDepth + 1));
    expect(tooDeep.map((x) => x.code)).toEqual(['PARENT_TOO_DEEP']);
    expect(tooDeep[0]?.path).toBe(`/layers/${SCENE_LIMITS.maxParentDepth + 1}/params/elements/0/parent`);
  });
});

describe('until task 4 lands (temporary)', () => {
  it('a spec that uses parent is refused by compile with a message that says what to do instead', () => {
    const r = compile(figure() as never, { format: 'fws' });
    expect(r.swfBytes).toBeNull();
    expect(r.diagnostics.map((d) => d.code)).toEqual(['FEATURE_NOT_READY']);
    expect(r.diagnostics[0]!.path).toBe('/layers/1/params/elements/0/parent');
    expect(r.diagnostics[0]!.message).toContain('give the element its own "x" and "y" tracks');
  });
});

// ─── PROP-KEY-006 ────────────────────────────────────────────────────────────

/** Does the JSON Pointer's parent exist in `doc`? (The field itself may be the missing one.) */
function parentExists(doc: unknown, pointer: string): boolean {
  if (pointer === '/' || pointer === '') return true;
  const parts = pointer.split('/').slice(1).map((p) => p.replace(/~1/g, '/').replace(/~0/g, '~'));
  let cur: any = doc;
  for (const part of parts.slice(0, -1)) {
    if (cur === null || typeof cur !== 'object' || !(part in cur)) return false;
    cur = cur[part];
  }
  return cur !== null && typeof cur === 'object';
}

/** Every path to a value in the document, as arrays of keys. */
function paths(value: unknown, prefix: Array<string | number> = []): Array<Array<string | number>> {
  const here = [prefix];
  if (value === null || typeof value !== 'object') return here;
  const keys = Array.isArray(value) ? value.map((_, i) => i) : Object.keys(value);
  return here.concat(keys.flatMap((k) => paths((value as any)[k], [...prefix, k])));
}

describe('PROP-KEY-006: mutated specs never throw and every path points into the document', () => {
  const base = figure();
  const allPaths = paths(base).filter((p) => p.length > 0);
  const junk = fc.oneof(
    fc.constant(undefined), // delete the field
    fc.constant(null),
    fc.integer({ min: -5, max: 5000 }),
    fc.double({ noNaN: true, noDefaultInfinity: true }),
    fc.string({ maxLength: 8 }),
    fc.boolean(),
    fc.constant([]),
    fc.constant({}),
    fc.constantFrom('pulse', 'easeIn', 'torso', 'arm', 'ghost', '#fff', '#ffffff'),
  );

  it('holds for 1000 random single and double mutations', () => {
    fc.assert(
      fc.property(fc.array(fc.tuple(fc.nat(allPaths.length - 1), junk), { minLength: 1, maxLength: 2 }), (edits) => {
        const doc = clone(base);
        for (const [pathIndex, replacement] of edits) {
          const path = allPaths[pathIndex]!;
          let parent: any = doc;
          for (const key of path.slice(0, -1)) parent = parent?.[key];
          if (parent === null || typeof parent !== 'object') continue;
          const last = path[path.length - 1]!;
          if (replacement === undefined) {
            if (Array.isArray(parent)) parent.splice(Number(last), 1);
            else delete parent[last];
          } else parent[last] = replacement;
        }
        const result = validateSceneSpec(doc); // must not throw
        // A spec is returned only when there are no diagnostics, and vice versa.
        if ((result.spec === null) !== (result.diagnostics.length > 0)) return false;
        return result.diagnostics.every((d) => d.path.startsWith('/') && parentExists(doc, d.path));
      }),
      { numRuns: 1000 },
    );
  });

  it('holds for arbitrary JSON as well', () => {
    fc.assert(
      fc.property(fc.jsonValue(), (v) => {
        const r = validateSceneSpec(v);
        return r.diagnostics.every((d) => d.path.startsWith('/'));
      }),
      { numRuns: 1000 },
    );
  });
});
