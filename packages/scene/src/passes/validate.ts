import { Ajv, type ErrorObject } from 'ajv';
import type { Diagnostic } from '@vts/swf-core';
import type { SceneSpec } from '../schema/types.js';
import { SCENE_LIMITS, SCENE_VOCABULARY } from '../schema/vocabulary.js';
import { lineDiagnostics, trackDiagnostics } from './validate-track.js';

const ajv = new Ajv({ allErrors: true, strict: false });

// ─── Limits and vocabulary come from schema/vocabulary.ts ────────────────────

const MAX_FRAMES = SCENE_LIMITS.maxFrames;
const MAX_ELEMENTS_PER_LAYER = SCENE_LIMITS.maxElementsPerLayer;
const MAX_TOTAL_PLACEMENTS = SCENE_LIMITS.maxTotalPlacements;
const MAX_SHAPE_DIMENSION_PT = SCENE_LIMITS.maxShapeDimensionPt;

// ─── Schema ──────────────────────────────────────────────────────────────────

const number = { type: 'number' };
const shapeLength = { type: 'number', exclusiveMinimum: 0, maximum: MAX_SHAPE_DIMENSION_PT };
const elementCount = { type: 'integer', minimum: 1, maximum: MAX_ELEMENTS_PER_LAYER };

const EASINGS = [...SCENE_VOCABULARY.easings];
const ANIMATE_PROPERTIES = [...SCENE_VOCABULARY.animateProperties];

const animateItem = {
  type: 'object',
  required: ['property', 'from', 'to', 'easing'],
  properties: {
    property: { type: 'string', enum: ANIMATE_PROPERTIES },
    from: number,
    to: number,
    easing: { type: 'string', enum: EASINGS },
    cycle: { type: 'boolean' },
    cycles: { type: 'integer', minimum: 1, maximum: SCENE_LIMITS.maxCycles },
  },
  additionalProperties: false,
};

// One animation, or an array of up to 8 applied together.
const animate = {
  if: { type: 'array' },
  then: { type: 'array', minItems: 1, maxItems: SCENE_LIMITS.maxAnimationsPerParam, items: animateItem },
  else: animateItem,
};

const gridParams = {
  type: 'object',
  required: ['cols', 'rows', 'spacingX', 'spacingY'],
  properties: {
    cols: { type: 'integer', minimum: 1, maximum: SCENE_LIMITS.maxGridDimension },
    rows: { type: 'integer', minimum: 1, maximum: SCENE_LIMITS.maxGridDimension },
    spacingX: number,
    spacingY: number,
    offsetX: number,
    offsetY: number,
    animate,
  },
};

const particleStreamParams = {
  type: 'object',
  required: ['count', 'originX', 'originY', 'spread', 'speedY'],
  properties: {
    count: elementCount,
    originX: number,
    originY: number,
    spread: { type: 'number', minimum: 0 },
    spreadY: { type: 'number', minimum: 0 },
    speedY: number,
    speedX: number,
    stagger: { type: 'number', minimum: 0 },
  },
};

const waveParams = {
  type: 'object',
  required: ['count', 'axis', 'amplitude', 'frequency', 'speed', 'baseY', 'spacingX'],
  properties: {
    count: elementCount,
    axis: { type: 'string', enum: ['x', 'y'] },
    amplitude: number,
    frequency: number,
    speed: number,
    baseY: number,
    spacingX: number,
  },
};

const scatterParams = {
  type: 'object',
  required: ['count', 'minX', 'maxX', 'minY', 'maxY'],
  properties: {
    count: elementCount,
    minX: number,
    maxX: number,
    minY: number,
    maxY: number,
    animate,
  },
};

/**
 * Unknown keys are errors, not silently ignored. A misspelled optional field
 * (say `offsetx`) would otherwise be dropped and produce a wrong animation with
 * no feedback; as an error it comes back to the author (or the LLM) with the
 * exact JSON Pointer to repair.
 */
const strict = <T extends object>(schema: T) => ({ ...schema, additionalProperties: false });

const color = { type: 'string', pattern: '^#[0-9a-fA-F]{6}([0-9a-fA-F]{2})?$' };

/**
 * One shape type: its own property list, so e.g. a rect cannot carry a `radius`, and a
 * line cannot carry a `fill`. Filled shapes require `fill`; a line requires `stroke`.
 */
const shapeVariant = (type: string, props: Record<string, object>, required: string[]) => ({
  if: { properties: { type: { const: type } }, required: ['type'] },
  then: strict({
    required: ['type', ...required],
    properties: { type: { type: 'string' }, ...props },
  }),
});

const lineCoordinate = { type: 'number', minimum: -MAX_SHAPE_DIMENSION_PT, maximum: MAX_SHAPE_DIMENSION_PT };

const shapeSchema = {
  type: 'object',
  required: ['type'],
  properties: {
    type: { type: 'string', enum: [...SCENE_VOCABULARY.shapes] },
  },
  allOf: [
    shapeVariant('rect', { width: shapeLength, height: shapeLength, fill: color }, ['width', 'height', 'fill']),
    shapeVariant('circle', { radius: shapeLength, fill: color }, ['radius', 'fill']),
    shapeVariant(
      'ring',
      {
        outerRadius: shapeLength,
        innerRadius: shapeLength,
        startAngle: number,
        sweep: { type: 'number', exclusiveMinimum: 0, maximum: 360 },
        fill: color,
      },
      ['outerRadius', 'innerRadius', 'fill'],
    ),
    shapeVariant(
      'line',
      {
        x2: lineCoordinate,
        y2: lineCoordinate,
        width: { type: 'number', minimum: SCENE_LIMITS.minLineWidthPt, maximum: SCENE_LIMITS.maxLineWidthPt },
        stroke: color,
      },
      ['x2', 'y2', 'width', 'stroke'],
    ),
  ],
};

// ─── Keyframe tracks ─────────────────────────────────────────────────────────

const keyframe = strict({
  type: 'object',
  required: ['frame', 'value'],
  properties: {
    frame: { type: 'integer', minimum: 0 },
    value: number,
    easing: { type: 'string', enum: [...SCENE_VOCABULARY.trackEasings] },
  },
});

const track = { type: 'array', minItems: 1, maxItems: SCENE_LIMITS.maxKeyframes, items: keyframe };

const trackElement = strict({
  type: 'object',
  properties: {
    ...Object.fromEntries(SCENE_VOCABULARY.trackProperties.map((p) => [p, track])),
    parent: strict({
      type: 'object',
      required: ['layer'],
      properties: {
        layer: { type: 'string', minLength: 1 },
        element: { type: 'integer', minimum: 0 },
      },
    }),
    attach: strict({ type: 'object', properties: { x: number, y: number } }),
  },
});

const trackParams = {
  type: 'object',
  required: ['elements'],
  properties: {
    elements: { type: 'array', minItems: 1, maxItems: SCENE_LIMITS.maxTrackElements, items: trackElement },
  },
};

const forGenerator = (generator: string, params: object) => ({
  if: { properties: { generator: { const: generator } }, required: ['generator'] },
  then: { properties: { params: strict(params) } },
});

const SCENE_SPEC_SCHEMA = strict({
  type: 'object',
  required: ['version', 'seed', 'canvas', 'frameRate', 'frameCount', 'layers'],
  properties: {
    version: { type: 'string', const: '1.0' },
    seed: { type: 'integer' },
    canvas: strict({
      type: 'object',
      required: ['width', 'height'],
      properties: {
        width: { type: 'number', exclusiveMinimum: 0, maximum: SCENE_LIMITS.maxCanvasPt },
        height: { type: 'number', exclusiveMinimum: 0, maximum: SCENE_LIMITS.maxCanvasPt },
      },
    }),
    frameRate: { type: 'number', exclusiveMinimum: 0, maximum: SCENE_LIMITS.maxFrameRate },
    frameCount: { type: 'integer', minimum: 1, maximum: MAX_FRAMES },
    // Six hex digits only: the stage colour is opaque, so an alpha pair is an error, not ignored.
    background: { type: 'string', pattern: '^#[0-9a-fA-F]{6}$' },
    layers: {
      type: 'array',
      minItems: 1,
      maxItems: SCENE_LIMITS.maxLayers,
      items: strict({
        type: 'object',
        required: ['id', 'generator', 'params', 'shape'],
        properties: {
          id: { type: 'string', minLength: 1 },
          generator: {
            type: 'string',
            enum: [...SCENE_VOCABULARY.generators],
          },
          params: { type: 'object' },
          shape: shapeSchema,
        },
        allOf: [
          forGenerator('grid', gridParams),
          forGenerator('particle-stream', particleStreamParams),
          forGenerator('wave', waveParams),
          forGenerator('scatter', scatterParams),
          forGenerator('track', trackParams),
        ],
      }),
    },
  },
});

const validate = ajv.compile(SCENE_SPEC_SCHEMA);

// ─── Diagnostics ─────────────────────────────────────────────────────────────

/** JSON Pointer to the offending field; names the missing property for `required`. */
function pointerFor(err: ErrorObject): string {
  let path = err.instancePath;
  if (err.keyword === 'required') {
    path += `/${(err.params as { missingProperty: string }).missingProperty}`;
  } else if (err.keyword === 'additionalProperties') {
    path += `/${(err.params as { additionalProperty: string }).additionalProperty}`;
  }
  return path === '' ? '/' : path;
}

function schemaDiagnostics(errors: ErrorObject[]): Diagnostic[] {
  const seen = new Set<string>();
  const out: Diagnostic[] = [];
  for (const err of errors) {
    // `if`/`then` emits a redundant 'must match "then" schema' alongside the real error.
    if (err.keyword === 'if') continue;
    const path = pointerFor(err);
    const message = `${path}: ${err.message ?? 'validation error'}`;
    if (seen.has(message)) continue;
    seen.add(message);
    out.push({ severity: 'error', code: 'SCHEMA_VIOLATION', message, path });
  }
  return out;
}

function error(code: string, message: string, path: string): Diagnostic {
  return { severity: 'error', code, message, path };
}

/** Rules JSON Schema cannot express: cross-field and cross-layer checks. */
function semanticDiagnostics(spec: SceneSpec): Diagnostic[] {
  const diags: Diagnostic[] = [];
  const ids = new Map<string, number>();
  let placements = 0;

  spec.layers.forEach((layer, i) => {
    const first = ids.get(layer.id);
    if (first !== undefined) {
      diags.push(error('DUPLICATE_LAYER_ID', `Layer id "${layer.id}" is already used by /layers/${first}`, `/layers/${i}/id`));
    } else {
      ids.set(layer.id, i);
    }

    if (layer.shape.type === 'ring' && layer.shape.innerRadius >= layer.shape.outerRadius) {
      diags.push(error(
        'INNER_RADIUS_TOO_LARGE',
        `innerRadius (${layer.shape.innerRadius}) must be less than outerRadius (${layer.shape.outerRadius})`,
        `/layers/${i}/shape/innerRadius`,
      ));
    }

    diags.push(...lineDiagnostics(layer, i));

    const params = layer.params as unknown as { count?: number; cols?: number; rows?: number; elements?: unknown[] };
    const elements = layer.generator === 'grid'
      ? (params.cols ?? 0) * (params.rows ?? 0)
      : layer.generator === 'track'
        ? (params.elements?.length ?? 0)
        : (params.count ?? 0);
    if (elements > MAX_ELEMENTS_PER_LAYER) {
      diags.push(error(
        'TOO_MANY_ELEMENTS',
        `Layer produces ${elements} elements; the maximum is ${MAX_ELEMENTS_PER_LAYER}`,
        `/layers/${i}/params`,
      ));
    }
    placements += elements * spec.frameCount;
  });

  diags.push(...trackDiagnostics(spec, ids));

  if (placements > MAX_TOTAL_PLACEMENTS) {
    diags.push(error(
      'TOO_MANY_PLACEMENTS',
      `Scene needs ${placements} element placements (elements x frames); the maximum is ${MAX_TOTAL_PLACEMENTS}. Reduce frameCount or element counts.`,
      '/layers',
    ));
  }

  return diags;
}

/**
 * Validate a raw JSON object against the Scene Spec schema, then the
 * semantic rules. Returns diagnostics whose `path` is a JSON Pointer to the
 * field to repair.
 */
export function validateSceneSpec(json: unknown): {
  spec: SceneSpec | null;
  diagnostics: Diagnostic[];
} {
  if (!validate(json)) {
    return { spec: null, diagnostics: schemaDiagnostics(validate.errors ?? []) };
  }

  const spec = json as unknown as SceneSpec;
  const diagnostics = semanticDiagnostics(spec);
  return diagnostics.length > 0 ? { spec: null, diagnostics } : { spec, diagnostics: [] };
}
