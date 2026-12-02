import { applyEasing } from '../easing.js';
import type { InstanceSpec, LayerFrames } from '../ir.js';
import type { Track, TrackElement, TrackParams } from '../schema/types.js';

/**
 * The value of a track at frame `f` (REQ-KEY-012, 014).
 *
 * Before the first keyframe it holds the first value, after the last it holds the last, and
 * between two keyframes it moves from one to the next with the FIRST keyframe's easing. It is
 * computed from `f` and the keyframes only: nothing is carried over from the previous frame.
 * Keyframes are validated as strictly increasing, so the scan finds exactly one segment.
 */
export function evalTrack(track: Track | undefined, f: number, fallback: number): number {
  if (track === undefined || track.length === 0) return fallback;
  const first = track[0]!;
  if (f <= first.frame) return first.value;
  const last = track[track.length - 1]!;
  if (f >= last.frame) return last.value;
  for (let k = 0; k < track.length - 1; k++) {
    const a = track[k]!;
    const b = track[k + 1]!;
    if (f >= a.frame && f < b.frame) {
      // A keyframe frame returns its value exactly, with no rounding through the easing.
      if (f === a.frame) return a.value;
      return applyEasing(a.value, b.value, (f - a.frame) / (b.frame - a.frame), a.easing ?? 'linear');
    }
  }
  return last.value; // unreachable for validated input
}

/** One element at one frame, from its tracks and the defaults (REQ-KEY-013, 015). */
export function trackInstance(element: TrackElement, f: number): InstanceSpec {
  const uniform = element.scale === undefined ? undefined : evalTrack(element.scale, f, 1);
  return {
    x: evalTrack(element.x, f, 0),
    y: evalTrack(element.y, f, 0),
    scaleX: uniform ?? evalTrack(element.scaleX, f, 1),
    scaleY: uniform ?? evalTrack(element.scaleY, f, 1),
    rotation: evalTrack(element.rotate, f, 0),
    alpha: evalTrack(element.opacity, f, 1),
  };
}

export function generateTrack(params: TrackParams, frameCount: number): LayerFrames {
  const frames: LayerFrames = [];
  for (let f = 0; f < frameCount; f++) {
    frames.push(params.elements.map((element) => trackInstance(element, f)));
  }
  return frames;
}
