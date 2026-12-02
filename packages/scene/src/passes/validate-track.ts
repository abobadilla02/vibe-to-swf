/**
 * Semantic checks for the `track` generator and the `line` shape that JSON Schema
 * cannot express: keyframe order and range, scale mixing, and parent attachment.
 * Every diagnostic carries a JSON Pointer to the field to repair.
 */
import type { Diagnostic } from '@vts/swf-core';
import type { LayerSpec, SceneSpec, Track, TrackElement, TrackParams } from '../schema/types.js';
import { SCENE_LIMITS } from '../schema/vocabulary.js';

const error = (code: string, message: string, path: string): Diagnostic => ({ severity: 'error', code, message, path });

const TRACK_KEYS = ['x', 'y', 'rotate', 'scale', 'scaleX', 'scaleY', 'opacity'] as const;

const isTrackLayer = (layer: LayerSpec | undefined): layer is LayerSpec & { params: TrackParams } =>
  layer !== undefined && layer.generator === 'track';

/** Allowed value range per track property: wide for real scenes, far from SWF field limits. */
function valueRange(property: (typeof TRACK_KEYS)[number]): [number, number, string] {
  const L = SCENE_LIMITS;
  switch (property) {
    case 'x':
    case 'y':
      return [-L.maxTrackPositionPt, L.maxTrackPositionPt, 'points'];
    case 'rotate':
      return [-L.maxTrackRotateDeg, L.maxTrackRotateDeg, 'degrees'];
    case 'scale':
    case 'scaleX':
    case 'scaleY':
      return [-L.maxTrackScale, L.maxTrackScale, 'times'];
    case 'opacity':
      return [0, 1, '(0 is transparent, 1 opaque)'];
  }
}

function keyframeDiagnostics(track: Track, frameCount: number, base: string, property: (typeof TRACK_KEYS)[number]): Diagnostic[] {
  const out: Diagnostic[] = [];
  const [min, max, unit] = valueRange(property);
  let previous = -1;
  track.forEach((key, k) => {
    if (key.value < min || key.value > max) {
      out.push(error('KEYFRAME_VALUE_RANGE', `A "${property}" keyframe value must be from ${min} to ${max} ${unit}; got ${key.value}.`, `${base}/${k}/value`));
    }
    const at = `${base}/${k}/frame`;
    if (key.frame >= frameCount) {
      out.push(error('KEYFRAME_OUT_OF_RANGE', `Keyframe frame ${key.frame} is outside 0..${frameCount - 1} (frameCount is ${frameCount}).`, at));
    }
    if (key.frame <= previous) {
      out.push(error('KEYFRAME_ORDER', `Keyframe frames must be strictly increasing; ${key.frame} does not come after ${previous}.`, at));
    }
    previous = Math.max(previous, key.frame);
  });
  return out;
}

/** Diagnostics for one `track` layer. `index` is its position in `layers`. */
function trackLayerDiagnostics(spec: SceneSpec, index: number, firstIndexOf: Map<string, number>): Diagnostic[] {
  const out: Diagnostic[] = [];
  const layer = spec.layers[index];
  if (!isTrackLayer(layer)) return out;
  const elementsPath = `/layers/${index}/params/elements`;

  layer.params.elements.forEach((element, e) => {
    const at = `${elementsPath}/${e}`;

    for (const key of TRACK_KEYS) {
      const track = element[key];
      if (track !== undefined) out.push(...keyframeDiagnostics(track, spec.frameCount, `${at}/${key}`, key));
    }

    if (element.scale !== undefined) {
      for (const axis of ['scaleX', 'scaleY'] as const) {
        if (element[axis] !== undefined) {
          out.push(error('SCALE_MIXED', `Use either "scale" or "${axis}" on one element, not both.`, `${at}/${axis}`));
        }
      }
    }

    if (element.parent === undefined) {
      if (element.attach !== undefined) {
        out.push(error('ATTACH_WITHOUT_PARENT', 'attach only means something with a parent. Add a "parent" or remove "attach".', `${at}/attach`));
      }
      return;
    }

    const parentAt = `${at}/parent`;
    const parentIndex = firstIndexOf.get(element.parent.layer);
    if (parentIndex === undefined) {
      out.push(error('PARENT_UNKNOWN', `No layer has the id "${element.parent.layer}".`, `${parentAt}/layer`));
      return;
    }
    if (parentIndex >= index) {
      out.push(error(
        'PARENT_NOT_EARLIER',
        `A parent layer must come before its children in "layers"; "${element.parent.layer}" is at ${parentIndex}, this layer is at ${index}.`,
        `${parentAt}/layer`,
      ));
      return;
    }
    const parentLayer = spec.layers[parentIndex];
    if (!isTrackLayer(parentLayer)) {
      out.push(error('PARENT_NOT_TRACK', `Layer "${element.parent.layer}" must use the "track" generator to be a parent.`, `${parentAt}/layer`));
      return;
    }
    const parentElementIndex = element.parent.element ?? 0;
    const parentElement = parentLayer.params.elements[parentElementIndex];
    if (parentElement === undefined) {
      out.push(error(
        'PARENT_ELEMENT_RANGE',
        `Layer "${element.parent.layer}" has ${parentLayer.params.elements.length} element(s); element ${parentElementIndex} does not exist.`,
        `${parentAt}/element`,
      ));
      return;
    }
    for (const axis of ['scaleX', 'scaleY'] as const) {
      if (parentElement[axis] !== undefined) {
        out.push(error(
          'PARENT_NONUNIFORM_SCALE',
          `An element with children must use "scale", not "${axis}": a rotated child of a stretched parent cannot be drawn.`,
          `/layers/${parentIndex}/params/elements/${parentElementIndex}/${axis}`,
        ));
      }
    }
  });
  return out;
}

/** How many ancestors does this element have? Parents are earlier layers, so this terminates. */
function chainDepth(spec: SceneSpec, firstIndexOf: Map<string, number>, layerIndex: number, elementIndex: number): number {
  let depth = 0;
  let li = layerIndex;
  let ei = elementIndex;
  // Bounded by the layer count; a malformed reference simply ends the walk.
  for (let guard = 0; guard <= spec.layers.length; guard++) {
    const layer = spec.layers[li];
    if (!isTrackLayer(layer)) break;
    const element: TrackElement | undefined = layer.params.elements[ei];
    const parent = element?.parent;
    if (parent === undefined) break;
    const parentIndex = firstIndexOf.get(parent.layer);
    if (parentIndex === undefined || parentIndex >= li) break;
    depth++;
    li = parentIndex;
    ei = parent.element ?? 0;
  }
  return depth;
}

export function trackDiagnostics(spec: SceneSpec, firstIndexOf: Map<string, number>): Diagnostic[] {
  const out: Diagnostic[] = [];
  spec.layers.forEach((layer, i) => {
    if (!isTrackLayer(layer)) return;
    out.push(...trackLayerDiagnostics(spec, i, firstIndexOf));
    layer.params.elements.forEach((element, e) => {
      if (element.parent === undefined) return;
      const depth = chainDepth(spec, firstIndexOf, i, e);
      if (depth > SCENE_LIMITS.maxParentDepth) {
        out.push(error(
          'PARENT_TOO_DEEP',
          `This element is ${depth} levels below its root; the maximum is ${SCENE_LIMITS.maxParentDepth}.`,
          `/layers/${i}/params/elements/${e}/parent`,
        ));
      }
    });
  });
  return out;
}

/** A line must have a length: (x2, y2) is not the origin, and it is within the shape size limit. */
export function lineDiagnostics(layer: LayerSpec, index: number): Diagnostic[] {
  if (layer.shape.type !== 'line') return [];
  const length = Math.hypot(layer.shape.x2, layer.shape.y2);
  // Coordinates are stored in twips (1/20 point). A line that rounds to nothing would be invisible.
  if (Math.round(layer.shape.x2 * 20) === 0 && Math.round(layer.shape.y2 * 20) === 0) {
    return [
      error(
        'LINE_NO_LENGTH',
        'A line needs a length of at least 0.05 points: x2 and y2 cannot both be 0 (or round to 0).',
        `/layers/${index}/shape/x2`,
      ),
    ];
  }
  if (length > SCENE_LIMITS.maxShapeDimensionPt) {
    return [
      error(
        'LINE_TOO_LONG',
        `Line length ${length.toFixed(1)} exceeds the maximum of ${SCENE_LIMITS.maxShapeDimensionPt} points.`,
        `/layers/${index}/shape/x2`,
      ),
    ];
  }
  return [];
}
