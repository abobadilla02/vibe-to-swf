# scene-pipeline — Implementation Tasks

**Version:** 0.1.0
**Status:** Draft

---

## Task 1: Package scaffold + types + easing + color

- Stand up `packages/scene` with package.json, tsconfig.json, vitest.config.ts.
- Implement `src/schema/types.ts` (all TypeScript types from design.md).
- Implement `src/easing.ts` (five easing functions).
- Implement `src/color.ts` (parse hex fill "#RRGGBB" / "#RRGGBBAA" to Rgba).
- Tests: easing functions at t=0,0.5,1; color parsing; round-trips.

## Task 2: AJV validation pass

- Add `ajv` dependency, implement `src/schema/scene-spec.schema.json`.
- Implement `src/passes/validate.ts`: `validateSceneSpec(json) → Diagnostic[]`.
- Tests: valid spec → no errors; missing required field → error with JSON Pointer;
  invalid generator type → error; seed must be integer.

## Task 3: Generator implementations

- Implement all four generators in `src/generators/`.
- Each generator signature: `generate(params, shape, frameCount, rng) → LayerFrames`.
- Tests: grid produces cols*rows elements per frame; wave positions match formula;
  particle-stream wraps on canvas exit; scatter positions are stable across frames.

## Task 4: Shape library + IR builder + quantize

- Implement `src/passes/shape-library.ts`: deduplicate shapes → ShapeLibrary.
- Implement `src/passes/build-ir.ts`: LayerIR[] assembly.
- Implement `src/passes/quantize.ts`: multiply all point coords by 20, round.
- Tests: two layers with same shape → one DefineShape character; quantize(0.5pt) = 10 twips.

## Task 5: SWF assembler pass + compile()

- Implement `src/passes/assemble.ts`: IR → SwfMovie (DefineShape tags, DefineSprite
  tags with per-frame PlaceObject2+ShowFrame, main timeline placement).
- Implement `src/index.ts`: `compile()` orchestrating all passes.
- Tests: compile(digitalRainSpec) → oracle ok=true; manifest.byteSize matches;
  PROP-CMP-001 (determinism); PROP-CMP-002 (oracle); PROP-CMP-003 (manifest size).

## Task 6: Integration — MVP Demo A

- Build the Scene Spec for "pulsing neon green digital rain over 60 frames"
  as a hardcoded spec in `test/compile.test.ts`.
- Compile it, write `test/fixtures/demo-a.swf`, commit golden hash.
- Verify with swf-oracle: ok=true.
- Manual step: drag-drop demo-a.swf into https://ruffle.rs/demo.

---

## Task 7: Circle/ring shapes and Demo B (done)

- Added `circle` and `ring` shapes, `src/geometry/outline.ts` (arc approximation
  and contours) and `src/passes/shape-records.ts` (absolute-first quantization).
- Added `rotate`, `scale`, `cycles`, and array `animate` via `src/animate.ts`.
- Strengthened validation with per-generator and per-shape schemas plus
  semantic checks.
- Fixed swf-core's open-path validator (absolute moveTo, curve control+anchor
  chain) and added an edge-width guard.
- Fixed a latent bug: alpha returning to 1 now resets the color transform.
- Demo B spec in `test/compile.test.ts` compiles, passes the oracle, is
  deterministic, and renders in Ruffle (verified in headless Chrome).
