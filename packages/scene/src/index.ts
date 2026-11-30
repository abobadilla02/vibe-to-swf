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
import type { SceneSpec, TrackParams } from './schema/types.js';
import { TRACK_PARENTS_COMPILE } from './schema/vocabulary.js';

export type { SceneSpec } from './schema/types.js';
export type {
  GridParams,
  ParticleStreamParams,
  WaveParams,
  ScatterParams,
  TrackParams,
  TrackElement,
  Track,
  Keyframe,
  LineShape,
  ParentRef,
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

/** JSON Pointer to the first `parent` on a track element, or null. */
function findParent(spec: SceneSpec): string | null {
  for (let i = 0; i < spec.layers.length; i++) {
    const layer = spec.layers[i]!;
    if (layer.generator !== 'track') continue;
    const elements = (layer.params as TrackParams).elements;
    for (let e = 0; e < elements.length; e++) {
      if (elements[e]!.parent !== undefined) return `/layers/${i}/params/elements/${e}/parent`;
    }
  }
  return null;
}

/** MATRIX fields hold 31 signed bits: translate in twips, and scale in 16.16 fixed point. */
const MAX_TRANSLATE_TWIPS = 2 ** 30 - 1;
const MAX_SCALE = 16383;

function transformOutOfRange(layers: ReturnType<typeof buildIR>): Diagnostic | null {
  for (let i = 0; i < layers.length; i++) {
    const frames = layers[i]!.frames;
    for (let f = 0; f < frames.length; f++) {
      for (const inst of frames[f]!) {
        const position = Math.abs(inst.x) > MAX_TRANSLATE_TWIPS || Math.abs(inst.y) > MAX_TRANSLATE_TWIPS;
        const scale = Math.abs(inst.scaleX) > MAX_SCALE || Math.abs(inst.scaleY) > MAX_SCALE;
        const finite = [inst.x, inst.y, inst.scaleX, inst.scaleY, inst.rotation].every(Number.isFinite);
        if (position || scale || !finite) {
          return {
            severity: 'error',
            code: 'TRANSFORM_OUT_OF_RANGE',
            message: `At frame ${f} an element of this layer is ${scale ? `scaled by ${Math.max(Math.abs(inst.scaleX), Math.abs(inst.scaleY))}` : 'placed'} beyond what a SWF file can store (positions within about 53 million points, scale below ${MAX_SCALE + 1}). Use smaller values.`,
            path: `/layers/${i}`,
          };
        }
      }
    }
  }
  return null;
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

  // scene-keyframes task 4 adds parent attachment. Until it lands, a spec that validates but
  // uses it is refused here with a message saying what to do instead (REQ-KEY-043).
  const withParent = findParent(spec);
  if (withParent !== null && !TRACK_PARENTS_COMPILE) {
    return {
      swfBytes: null,
      diagnostics: [
        ...allDiags,
        {
          severity: 'error',
          code: 'FEATURE_NOT_READY',
          message: '"parent" is not available yet. Remove "parent" and "attach", and give the element its own "x" and "y" tracks instead.',
          path: withParent,
        },
      ],
      manifest: emptyManifest,
      hash: null,
    };
  }

  // Pass 2: Expand generators
  const layerFrames = expandLayers(spec);

  // Pass 3: Build shape library
  const shapeLib = buildShapeLibrary(spec.layers);

  // Pass 4: Build IR
  const irLayers = buildIR(spec.layers, layerFrames, shapeLib);

  // Pass 5: Quantize (float points → integer twips)
  quantize(irLayers);

  // A position or scale beyond what a SWF MATRIX can hold is reported, not written (the encoder
  // would refuse it). Opacity needs no check: it is clamped to 0..1 when it is written.
  const outOfRange = transformOutOfRange(irLayers);
  if (outOfRange !== null) {
    return { swfBytes: null, diagnostics: [...allDiags, outOfRange], manifest: emptyManifest, hash: null };
  }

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
export { COMPILABLE_GENERATORS, SCENE_LIMITS, SCENE_VOCABULARY, TRACK_PARENTS_COMPILE } from './schema/vocabulary.js';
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
export { evalTrack } from './generators/track.js';
