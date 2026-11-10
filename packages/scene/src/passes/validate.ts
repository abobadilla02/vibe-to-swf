import { Ajv, type ErrorObject } from 'ajv';
import type { Diagnostic } from '@vts/swf-core';
import type { SceneSpec } from '../schema/types.js';

const ajv = new Ajv({ allErrors: true, strict: false });

// ─── Limits (keep output size and compile time bounded) ──────────────────────

const MAX_FRAMES = 1200;
const MAX_ELEMENTS_PER_LAYER = 5000;
const MAX_TOTAL_PLACEMENTS = 200_000; // sum over layers of elements * frames
const MAX_SHAPE_DIMENSION_PT = 1000; // keeps every edge delta within 17 bits

// ─── Schema ──────────────────────────────────────────────────────────────────

const number = { type: 'number' };
const positive = { type: 'number', exclusiveMinimum: 0 };
const shapeLength = { type: 'number', exclusiveMinimum: 0, maximum: MAX_SHAPE_DIMENSION_PT };
const elementCount = { type: 'integer', minimum: 1, maximum: MAX_ELEMENTS_PER_LAYER };

const EASINGS = ['linear', 'easeIn', 'easeOut', 'easeInOut', 'pulse'];
const ANIMATE_PROPERTIES = [
  'opacity', 'scale', 'scaleX', 'scaleY', 'rotate', 'translateX', 'translateY',
];

const animateItem = {
  type: 'object',
  required: ['property', 'from', 'to', 'easing'],
  properties: {
    property: { type: 'string', enum: ANIMATE_PROPERTIES },
    from: number,
    to: number,
    easing: { type: 'string', enum: EASINGS },
    cycle: { type: 'boolean' },
    cycles: { type: 'integer', minimum: 1, maximum: 64 },
  },
  additionalProperties: false,
};

// One animation, or an array of up to 8 applied together.
const animate = {
  if: { type: 'array' },
  then: { type: 'array', minItems: 1, maxItems: 8, items: animateItem },
  else: animateItem,
};

const gridParams = {
  type: 'object',
  required: ['cols', 'rows', 'spacingX', 'spacingY'],
  properties: {
    cols: { type: 'integer', minimum: 1, maximum: 200 },
    rows: { type: 'integer', minimum: 1, maximum: 200 },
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

const shapeSchema = {
  type: 'object',
  required: ['type', 'fill'],
  properties: {
    type: { type: 'string', enum: ['rect', 'circle', 'ring'] },
    fill: { type: 'string', pattern: '^#[0-9a-fA-F]{6}([0-9a-fA-F]{2})?$' },
    width: shapeLength,
    height: shapeLength,
    radius: shapeLength,
    outerRadius: shapeLength,
    innerRadius: shapeLength,
    startAngle: number,
    sweep: { type: 'number', exclusiveMinimum: 0, maximum: 360 },
  },
  allOf: [
    { if: { properties: { type: { const: 'rect' } }, required: ['type'] }, then: { required: ['width', 'height'] } },
    { if: { properties: { type: { const: 'circle' } }, required: ['type'] }, then: { required: ['radius'] } },
    { if: { properties: { type: { const: 'ring' } }, required: ['type'] }, then: { required: ['outerRadius', 'innerRadius'] } },
  ],
};

const forGenerator = (generator: string, params: object) => ({
  if: { properties: { generator: { const: generator } }, required: ['generator'] },
  then: { properties: { params } },
});

const SCENE_SPEC_SCHEMA = {
  type: 'object',
  required: ['version', 'seed', 'canvas', 'frameRate', 'frameCount', 'layers'],
  properties: {
    version: { type: 'string', const: '1.0' },
    seed: { type: 'integer' },
    canvas: {
      type: 'object',
      required: ['width', 'height'],
      properties: {
        width: { type: 'number', exclusiveMinimum: 0, maximum: 4000 },
        height: { type: 'number', exclusiveMinimum: 0, maximum: 4000 },
      },
    },
    frameRate: { type: 'number', exclusiveMinimum: 0, maximum: 120 },
    frameCount: { type: 'integer', minimum: 1, maximum: MAX_FRAMES },
    layers: {
      type: 'array',
      minItems: 1,
      maxItems: 32,
      items: {
        type: 'object',
        required: ['id', 'generator', 'params', 'shape'],
        properties: {
          id: { type: 'string', minLength: 1 },
          generator: {
            type: 'string',
            enum: ['grid', 'particle-stream', 'wave', 'scatter'],
          },
          params: { type: 'object' },
          shape: shapeSchema,
        },
        allOf: [
          forGenerator('grid', gridParams),
          forGenerator('particle-stream', particleStreamParams),
          forGenerator('wave', waveParams),
          forGenerator('scatter', scatterParams),
        ],
      },
    },
  },
};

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

    const params = layer.params as unknown as { count?: number; cols?: number; rows?: number };
    const elements = layer.generator === 'grid'
      ? (params.cols ?? 0) * (params.rows ?? 0)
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
