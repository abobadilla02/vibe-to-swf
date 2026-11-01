/**
 * Mulberry32 seeded pseudo-random number generator.
 *
 * Properties:
 * - Period: 2^32
 * - Output: float in [0, 1)
 * - Deterministic: same seed → same sequence on every platform
 *
 * Used in the compile path and property tests.
 * NEVER use Math.random() or crypto in the compile path.
 */
export function mulberry32(seed: number): () => number {
  let s = seed >>> 0;
  return function (): number {
    s = (s + 0x6d2b79f5) >>> 0;
    let z = s;
    z = (Math.imul(z ^ (z >>> 15), z | 1)) >>> 0;
    z = (z ^ (Math.imul(z ^ (z >>> 7), z | 61))) >>> 0;
    z = (z ^ (z >>> 14)) >>> 0;
    return z / 0x100000000;
  };
}
