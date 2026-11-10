import { Ajv } from 'ajv';
import type { Diagnostic } from '@vts/swf-core';
import type { SceneSpec } from '../schema/types.js';

const ajv = new Ajv({ allErrors: true, strict: false });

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
        width: { type: 'number', exclusiveMinimum: 0 },
        height: { type: 'number', exclusiveMinimum: 0 },
      },
    },
    frameRate: { type: 'number', exclusiveMinimum: 0 },
    frameCount: { type: 'integer', minimum: 1 },
    layers: {
      type: 'array',
      minItems: 1,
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
          shape: {
            type: 'object',
            required: ['type', 'width', 'height', 'fill'],
            properties: {
              type: { type: 'string', const: 'rect' },
              width: { type: 'number', exclusiveMinimum: 0 },
              height: { type: 'number', exclusiveMinimum: 0 },
              fill: { type: 'string', pattern: '^#[0-9a-fA-F]{6}([0-9a-fA-F]{2})?$' },
            },
          },
        },
      },
    },
  },
};

const validate = ajv.compile(SCENE_SPEC_SCHEMA);

/**
 * Validate a raw JSON object against the Scene Spec schema.
 * Returns diagnostics with JSON Pointer paths on any violation.
 */
export function validateSceneSpec(json: unknown): {
  spec: SceneSpec | null;
  diagnostics: Diagnostic[];
} {
  const valid = validate(json);
  if (valid) {
    return { spec: json as unknown as SceneSpec, diagnostics: [] };
  }

  const diagnostics: Diagnostic[] = (validate.errors ?? []).map((err) => ({
    severity: 'error' as const,
    code: 'SCHEMA_VIOLATION',
    message: `${err.instancePath || '/'}: ${err.message ?? 'validation error'}`,
    path: err.instancePath || '/',
  }));

  return { spec: null, diagnostics };
}
