/**
 * The Scene Spec vocabulary and limits, in one place.
 *
 * The validator, the LLM system prompt and the tests all read these constants,
 * so a new generator, shape or limit cannot be added to one and forgotten in
 * another. The type checks at the bottom fail the build if this list and the
 * TypeScript unions in types.ts ever disagree.
 */

import type {
  AnimateProperty,
  EasingName,
  GeneratorType,
  ShapeSpec,
  TrackEasingName,
  TrackProperty,
} from './types.js';

export const SCENE_VOCABULARY = {
  generators: ['grid', 'particle-stream', 'wave', 'scatter', 'track'],
  shapes: ['rect', 'circle', 'ring', 'line'],
  animateProperties: ['opacity', 'scale', 'scaleX', 'scaleY', 'rotate', 'translateX', 'translateY'],
  easings: ['linear', 'easeIn', 'easeOut', 'easeInOut', 'pulse'],
  /** Properties a `track` element can have keyframes for. */
  trackProperties: ['x', 'y', 'rotate', 'scale', 'scaleX', 'scaleY', 'opacity'],
  /** Easings between keyframes (no `pulse`). */
  trackEasings: ['linear', 'easeIn', 'easeOut', 'easeInOut'],
} as const;

/**
 * Generators the compiler can actually turn into bytes. The prompt advertises only these, so a
 * model is never taught something compile() refuses. `track` validates, but it compiles only once
 * task 3 of the scene-keyframes spec lands; then it joins this list.
 */
export const COMPILABLE_GENERATORS: readonly GeneratorType[] = SCENE_VOCABULARY.generators;

/**
 * Whether `parent` / `attach` on a track element compile. They validate now; they compile once
 * task 4 of the scene-keyframes spec lands. Until then the prompt does not teach them (REQ-KEY-043).
 */
export const TRACK_PARENTS_COMPILE = false;

export const SCENE_LIMITS = {
  maxFrames: 1800,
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
  /** `track` generator: elements per layer, keyframes per track, depth of a parent chain. */
  maxTrackElements: 32,
  maxKeyframes: 64,
  maxParentDepth: 8,
  /** Stroke width of a `line`, in points. */
  minLineWidthPt: 0.5,
  maxLineWidthPt: 50,
  /** Keyframe value ranges. Wide enough for any scene, narrow enough to stay far from SWF's field limits. */
  maxTrackPositionPt: 100_000,
  maxTrackRotateDeg: 100_000,
  maxTrackScale: 1000,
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
  Same<(typeof SCENE_VOCABULARY.trackProperties)[number], TrackProperty>,
  Same<(typeof SCENE_VOCABULARY.trackEasings)[number], TrackEasingName>,
] = [true, true, true, true, true, true];
