/**
 * compile() — the pure entry point for the scene pipeline.
 *
 * Prompt → [LLM] → SceneSpec (this function's input)
 *        → [compile()] → SWF bytes
 */

import { writeSWF, type Diagnostic } from '@vts/swf-core';
import { buildIR } from './passes/build-ir.js';
import { buildShapeLibrary } from './passes/shape-library.js';
import { expandLayers } from './passes/expand.js';
import { quantize } from './passes/quantize.js';
import { parseHexColor } from './color.js';
import { assembleMovie } from './passes/assemble.js';
import { validateSceneSpec } from './passes/validate.js';
import { sha256Hex } from './sha256.js';
import type { SceneSpec } from './schema/types.js';

export type { SceneSpec } from './schema/types.js';
export type {
  GridParams,
  ParticleStreamParams,
  WaveParams,
  ScatterParams,
  LayerSpec,
  ShapeSpec,
  AnimateSpec,
} from './schema/types.js';

export interface CompileOptions {
  format: 'fws' | 'cws';
  swfVersion?: number;
}

export interface Manifest {
  frameCount: number;
  frameRate: number;
  canvasWidthPt: number;
  canvasHeightPt: number;
  characterCount: number;
  layerCount: number;
  byteSize: number;
}

export interface CompileResult {
  swfBytes: Uint8Array | null;
  diagnostics: Diagnostic[];
  manifest: Manifest;
  hash: string | null;
}

/** The opaque stage colour, or undefined when the spec has none (white stage). */
function backgroundOf(spec: SceneSpec): { r: number; g: number; b: number } | undefined {
  if (spec.background === undefined) return undefined;
  const { r, g, b } = parseHexColor(spec.background);
  return { r, g, b };
}

/**
 * Pure function: SceneSpec → SWF bytes.
 *
 * Given the same inputs, always produces byte-identical output.
 * No Date.now(), Math.random(), or clock reads inside this function.
 */
export function compile(
  sceneSpec: SceneSpec,
  options: CompileOptions,
): CompileResult {
  const emptyManifest: Manifest = {
    frameCount: 0,
    frameRate: 0,
    canvasWidthPt: 0,
    canvasHeightPt: 0,
    characterCount: 0,
    layerCount: 0,
    byteSize: 0,
  };

  // Pass 1: Validate
  const { spec, diagnostics: validationDiags } = validateSceneSpec(sceneSpec);
  if (spec === null) {
    return { swfBytes: null, diagnostics: validationDiags, manifest: emptyManifest, hash: null };
  }

  const allDiags: Diagnostic[] = [...validationDiags];

  // Pass 2: Expand generators
  const layerFrames = expandLayers(spec);

  // Pass 3: Build shape library
  const shapeLib = buildShapeLibrary(spec.layers);

  // Pass 4: Build IR
  const irLayers = buildIR(spec.layers, layerFrames, shapeLib);

  // Pass 5: Quantize (float points → integer twips)
  quantize(irLayers);

  // Pass 6: Assemble SwfMovie
  const movie = assembleMovie(
    irLayers,
    shapeLib,
    spec.canvas.width,
    spec.canvas.height,
    spec.frameRate,
    options.swfVersion ?? 6,
    backgroundOf(spec),
  );

  // Write SWF
  const writeResult = writeSWF(movie, { format: options.format });
  allDiags.push(...writeResult.diagnostics);

  if (writeResult.bytes === null) {
    return { swfBytes: null, diagnostics: allDiags, manifest: emptyManifest, hash: null };
  }

  const swfBytes = writeResult.bytes;
  const hash = sha256Hex(swfBytes);

  const manifest: Manifest = {
    frameCount: spec.frameCount,
    frameRate: spec.frameRate,
    canvasWidthPt: spec.canvas.width,
    canvasHeightPt: spec.canvas.height,
    characterCount: shapeLib.entries.size + spec.layers.length, // shapes + sprites
    layerCount: spec.layers.length,
    byteSize: swfBytes.byteLength,
  };

  return { swfBytes, diagnostics: allDiags, manifest, hash };
}

/** Validate a raw JSON object as a Scene Spec without compiling. */
export { validateSceneSpec } from './passes/validate.js';

export { sha256, sha256Hex } from './sha256.js';
export { SCENE_LIMITS, SCENE_VOCABULARY } from './schema/vocabulary.js';
export { EXAMPLES, DEMO_A, DEMO_B } from './examples.js';
export type { Diagnostic } from '@vts/swf-core';
export type { GeneratorType, EasingName, AnimateProperty, AnimateInput, GeneratorParams } from './schema/types.js';

export {
  MAX_REPAIR_DIAGNOSTICS,
  buildSystemPrompt,
  buildUserTurn,
  buildRepairTurn,
} from './prompting/prompt.js';
export { extractJsonObject, type Extracted } from './prompting/extract.js';
export { KIT_PLACEHOLDER, buildFixRequest, buildPromptKit } from './prompting/kit.js';
