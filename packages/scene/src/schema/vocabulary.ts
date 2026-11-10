/**
 * The Scene Spec vocabulary and limits, in one place.
 *
 * The validator, the LLM system prompt and the tests all read these constants,
 * so a new generator, shape or limit cannot be added to one and forgotten in
 * another. The type checks at the bottom fail the build if this list and the
 * TypeScript unions in types.ts ever disagree.
 */

import type { AnimateProperty, EasingName, GeneratorType, ShapeSpec } from './types.js';

export const SCENE_VOCABULARY = {
  generators: ['grid', 'particle-stream', 'wave', 'scatter'],
  shapes: ['rect', 'circle', 'ring'],
  animateProperties: ['opacity', 'scale', 'scaleX', 'scaleY', 'rotate', 'translateX', 'translateY'],
  easings: ['linear', 'easeIn', 'easeOut', 'easeInOut', 'pulse'],
} as const;

export const SCENE_LIMITS = {
  maxFrames: 1200,
  maxLayers: 32,
  maxElementsPerLayer: 5000,
  /** Sum over layers of elements x frames. Bounds compile time and output size. */
  maxTotalPlacements: 200_000,
  /** Keeps every edge delta within SWF's 17-bit limit. */
  maxShapeDimensionPt: 1000,
  maxCanvasPt: 4000,
  maxFrameRate: 120,
  maxGridDimension: 200,
  maxAnimationsPerParam: 8,
  maxCycles: 64,
} as const;

// ─── Compile-time drift guards ───────────────────────────────────────────────

/** `true` when A and B are mutually assignable, otherwise `never`. */
type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : never) : never;

/**
 * If a vocabulary list and its TypeScript union differ, one of these slots
 * becomes `never` and this declaration stops compiling.
 */
export const vocabularyMatchesTypes: [
  Same<(typeof SCENE_VOCABULARY.generators)[number], GeneratorType>,
  Same<(typeof SCENE_VOCABULARY.shapes)[number], ShapeSpec['type']>,
  Same<(typeof SCENE_VOCABULARY.animateProperties)[number], AnimateProperty>,
  Same<(typeof SCENE_VOCABULARY.easings)[number], EasingName>,
] = [true, true, true, true];
