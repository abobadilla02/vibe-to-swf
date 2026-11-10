/**
 * Internal IR (Intermediate Representation) types.
 * These are not exported — they exist only inside the pipeline passes.
 */

import type { Rgba } from '@vts/swf-core';
import type { LayerSpec, ShapeSpec } from './schema/types.js';

/** One element at one frame. All coordinates are in points (float). */
export interface InstanceSpec {
  x: number;      // top-left X in points
  y: number;      // top-left Y in points
  scaleX: number; // 1.0 = no scale
  scaleY: number;
  rotation: number; // degrees, clockwise on screen
  alpha: number;  // 0–1
}

/** All instances for one layer: frames[frameIndex][elementIndex] */
export type LayerFrames = InstanceSpec[][];

export interface ShapeEntry {
  characterId: number;
  shape: ShapeSpec;
  fillRgba: Rgba;
}

export interface ShapeLibrary {
  entries: Map<string, ShapeEntry>;
  nextId: number;
}

export interface LayerIR {
  layerSpec: LayerSpec;
  shapeEntry: ShapeEntry;
  spriteId: number;
  depthInMain: number;
  frames: LayerFrames; // float-space until quantize pass
}
