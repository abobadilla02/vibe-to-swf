import type { EasingName } from './schema/types.js';

/** Each easing function maps t ∈ [0,1] → [0,1]. */
export const EASINGS: Record<EasingName, (t: number) => number> = {
  linear:    (t) => t,
  easeIn:    (t) => t * t,
  easeOut:   (t) => t * (2 - t),
  easeInOut: (t) => t < 0.5 ? 2 * t * t : -1 + (4 - 2 * t) * t,
  pulse:     (t) => Math.sin(Math.PI * t),
};

/**
 * Apply an easing to interpolate between `from` and `to` at normalised time `t`.
 * t is clamped to [0,1].
 */
export function applyEasing(
  from: number,
  to: number,
  t: number,
  easing: EasingName,
): number {
  const tc = Math.max(0, Math.min(1, t));
  const fn = EASINGS[easing];
  return from + (to - from) * fn(tc);
}
