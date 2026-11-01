# scene-pipeline — Requirements

**Version:** 0.1.0
**Status:** Not started — blocked on swf-core spec completion.

## Scope

`packages/scene` — Scene Spec JSON schema, generator functions (grid,
particle-stream, wave, scatter), and lowering passes (expand generators →
bake tweens → quantize to twips → call swf-core).

The pure function `compile(sceneSpec, options)` lives here.

## Prerequisite

`swf-core` tasks.md Task 8 (integration demo — hardcoded digital-rain SWF
passes all tests and plays in Ruffle) must be complete before this spec is
written in detail.

## Anticipated Scope

- JSON Schema for Scene Spec (objects, generators, easing names, seed field)
- TypeScript types derived from schema
- AJV-based validation with JSON Pointer diagnostics
- Generator implementations:
  - `grid` — evenly spaced elements
  - `particle-stream` — seeded random positions/velocities
  - `wave` — sine-wave oscillation
  - `scatter` — random scatter with configurable density
- Lowering passes:
  - Expand generators → flat list of per-frame objects
  - Bake tweens → explicit per-frame MATRIX values (no tween tags emitted)
  - Cubic-to-quadratic Bézier approximation (midpoint subdivision, error budget)
  - Quantize geometry to twips (once, at IR boundary)
  - Assign character IDs and display-list depths
- Output: calls `writeSWF()` from `@vts/swf-core`
- Seeded RNG: uses `mulberry32` from `@vts/swf-core`

---

_Detailed requirements, design, and tasks to be written in Phase 2._
