import { applyEasing } from './easing.js';
import type { InstanceSpec } from './ir.js';
import type { AnimateInput } from './schema/types.js';

/**
 * Apply one or more animations to an instance at frame `f` of `frameCount`.
 *
 * Time is recomputed from the frame index every call (no accumulated state):
 *  - cycle:    t = ((f * cycles) / frameCount) % 1, so the last frame is one
 *              step short of the first and the loop is seamless
 *  - no cycle: t runs 0..1 inclusive across the scene
 */
export function applyAnimations(
  inst: InstanceSpec,
  animate: AnimateInput | undefined,
  f: number,
  frameCount: number,
): void {
  if (animate === undefined) return;
  const list = Array.isArray(animate) ? animate : [animate];

  for (const a of list) {
    const t = a.cycle
      ? ((f * (a.cycles ?? 1)) / frameCount) % 1
      : frameCount > 1
        ? f / (frameCount - 1)
        : 0;
    const v = applyEasing(a.from, a.to, t, a.easing);

    switch (a.property) {
      case 'translateX': inst.x += v; break;
      case 'translateY': inst.y += v; break;
      case 'scale':      inst.scaleX = v; inst.scaleY = v; break;
      case 'scaleX':     inst.scaleX = v; break;
      case 'scaleY':     inst.scaleY = v; break;
      case 'rotate':     inst.rotation = v; break;
      case 'opacity':    inst.alpha = v; break;
    }
  }
}
