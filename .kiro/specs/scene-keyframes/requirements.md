# scene-keyframes — Requirements

**Version:** 0.1.0
**Status:** Draft 2026-11-22. Experimental: built on a branch and merged only if the gate in section 7 passes.
**Scope:** `packages/scene` (schema, validator, generators, passes, prompt vocabulary), the
`packages/swf-core` shape assembly it needs, `packages/swf-oracle` checks, and the Studio e2e.

## 0. Why, and what is deliberately not here

A Scene Spec today can loop uniform motion (rain, rings, waves). It cannot say "raise the arm, then
swing it" or draw a line, so figure animation of the stick-figure kind is out of reach. This change
adds the three smallest capabilities that make it reachable, and nothing else:

1. a stroked `line` shape,
2. a `track` generator whose elements follow timed keyframes,
3. parent attachment, so a forearm follows an upper arm that is itself rotating.

Everything stays inside the existing rules: the model never writes per-frame coordinates, geometry
is recomputed from the frame index, quantization happens once at the end, and the same spec gives the
same bytes.

**Not in this spec** (recorded so they are not mistaken for omissions): a stick-figure rig with named
poses, a choreography vocabulary ("punch", "kick"), polygons, gradients, text, sound, camera moves,
and any violent or gory content. If this change works, those are the next spec, not part of it.

## 1. The line shape

- **REQ-KEY-001** The Scene Spec SHALL accept a shape `{ "type": "line", "x2": n, "y2": n,
  "width": n, "stroke": color }`. The line runs from the shape origin (0, 0) to (`x2`, `y2`) in
  points. The origin is the line's start, so rotation and scale pivot at the start point (a joint).
- **REQ-KEY-002** `width` SHALL be from 0.5 to 50 points. The length SHALL be greater than 0 and at
  most `maxShapeDimensionPt`. `stroke` SHALL be `#RRGGBB` or `#RRGGBBAA`. Any other field on a line
  shape SHALL be an error with a JSON Pointer path (`fill` is not allowed on a line).
- **REQ-KEY-003** The writer SHALL emit a line as a `DefineShape3` with one line style (width in
  twips, at least 1, RGBA colour), no fill style, and one straight edge, using the line-style bit of
  the style-change record. The shape bounds SHALL contain both endpoints expanded by half the stroke
  width.
- **REQ-KEY-004** Identical lines (same length vector, width and colour) SHALL share one character, as
  shapes do today.
- **REQ-KEY-005** The oracle SHALL, independently of the writer, walk a DefineShape3's line styles
  (width, 4 colour bytes) and style-change records and report a malformed or out-of-range line style
  index as an error.

## 2. The track generator

- **REQ-KEY-010** The Scene Spec SHALL accept a generator `track` with `params.elements`, an array of
  1 to 32 element descriptions. Each element MAY have any of the tracks `x`, `y`, `rotate`, `scale`,
  `scaleX`, `scaleY`, `opacity`.
- **REQ-KEY-011** A track SHALL be an array of 1 to 64 keyframes `{ "frame": integer, "value": n,
  "easing"?: name }`. Frames SHALL be strictly increasing and within `0..frameCount-1`. The easing
  SHALL be one of `linear`, `easeIn`, `easeOut`, `easeInOut` (not `pulse`); default `linear`.
- **REQ-KEY-012** Between two keyframes the value SHALL be the first keyframe's value moved toward
  the second by the first keyframe's easing of `(frame - f0) / (f1 - f0)`. Before the first keyframe
  the value SHALL be the first value, and after the last keyframe the last value (a hold).
- **REQ-KEY-013** An absent track SHALL use the default: `x` 0, `y` 0, `rotate` 0, `scale`, `scaleX`
  and `scaleY` 1, `opacity` 1. `scale` SHALL set both axes; `scale` together with `scaleX` or
  `scaleY` on one element SHALL be an error.
- **REQ-KEY-014** The value of every track at frame `f` SHALL be computed from `f` and the keyframes
  only, with no value carried over from the previous frame.
- **REQ-KEY-015** `x` and `y` SHALL be positions in points relative to the element's attachment
  point (REQ-KEY-020), or to the canvas origin when there is no parent. `rotate` SHALL be in degrees,
  clockwise on screen, about the shape origin.
- **REQ-KEY-016** A looping scene SHALL be written by making the last keyframe of a track equal its
  first. The validator SHALL NOT enforce this; the prompt SHALL say so (REQ-KEY-040).

## 3. Parent attachment

- **REQ-KEY-020** An element MAY have `parent: { "layer": "<layer id>", "element"?: integer }`
  and `attach: { "x": n, "y": n }` (default 0, 0). The child's origin SHALL be placed at the point
  `attach` in the parent element's local space, transformed by the parent's world transform at that
  frame. The child's own tracks then apply relative to that point, in the parent's rotated space.
- **REQ-KEY-021** The child's world rotation SHALL be the sum of the parent's and its own, its world
  scale the product, and its world opacity the product. Layer order and depth are unchanged.
- **REQ-KEY-022** A parent layer SHALL come earlier in `layers` than its children, so a cycle cannot
  be written. The chain SHALL be at most 8 deep. A parent that is not a `track` layer, an unknown
  layer id, or an element index out of range SHALL be an error naming the pointer to `parent`.
- **REQ-KEY-023** An element that is a parent SHALL NOT use `scaleX` or `scaleY` tracks (only
  `scale`), because a rotated child of a non-uniform scale would need a shear that the instance
  transform cannot represent. This SHALL be an error pointing at the offending track.
- **REQ-KEY-024** Composition SHALL be done in floating point and quantized once at the end, like
  every other transform.

## 4. Limits and diagnostics

- **REQ-KEY-030** `maxFrames` SHALL be raised from 1200 to 1800 (75 s at 24 fps). The existing
  `maxTotalPlacements` bound SHALL still apply. The prompt SHALL state the new numbers (it reads them
  from the same constants).
- **REQ-KEY-031** Every new field SHALL be validated strictly: unknown keys are errors, and each error
  carries a JSON Pointer path and a message that says how to repair it, as the existing ones do.
- **REQ-KEY-032** The validator SHALL NOT throw for any JSON input, including the new fields.

## 5. Prompt, examples and tools

- **REQ-KEY-040** The system prompt SHALL be generated from the vocabulary constants, SHALL describe
  `line`, `track`, keyframes, `parent` and `attach` with their limits, and SHALL say that looping
  needs the last keyframe to equal the first.
- **REQ-KEY-043** The prompt SHALL advertise only generators and fields that `compile()` turns into bytes
  (`COMPILABLE_GENERATORS`). Until the track generator compiles, the prompt SHALL NOT mention `track`,
  `parent`, `attach` or keyframes, and a spec that uses `track` SHALL get a diagnostic that names the
  generators to use instead. Found 2026-11-22: the owner's assistant followed a kit that taught `track`,
  and the compiler then refused it with a message the assistant could not act on.
- **REQ-KEY-041** The package SHALL export a worked example `DEMO_C`: a stick figure that walks in
  place, swings an arm and waves, built from lines and a circle with parent attachment. It SHALL have a
  golden hash and appear in the prompt kit.
- **REQ-KEY-042** No change SHALL be needed in the Lambda, the MCP server or the infra stack other than
  the rebuilt `@vts/scene`. The Studio SHALL list `DEMO_C` as a third example.

## 6. Compatibility

- **REQ-KEY-050** Every spec that is valid today SHALL compile to the same bytes as before. The four
  golden hashes (Demo A and B, with and without background) and the `rain-smoke` hash SHALL be
  unchanged.
- **REQ-KEY-052** Exception to REQ-KEY-050, found in task 3: opacity is clamped to 0..1 where it becomes
  the alpha multiplier, so a spec whose opacity leaves 0..1 may produce different bytes. Such specs
  rendered the same below 64 and drew nothing at 64 or more, because the colour-transform width
  overflowed. A position or scale beyond SWF's 31-bit MATRIX fields is a `TRANSFORM_OUT_OF_RANGE`
  diagnostic instead of a silently wrong file.
- **REQ-KEY-051** The prompt text and the vocabulary are expected to change; their tests are updated
  with them, and nothing else is.

## 7. Gate

- **REQ-KEY-060** The change SHALL be developed on its own branch. It SHALL be merged only if, by the
  end of 2026-11-27, `DEMO_C` renders in Ruffle (measured by the e2e, not by eye) with visible
  strokes in the figure's colour, with the forearm and hand following the arm, and every other check
  still passes. If not, the branch SHALL be abandoned and `main` left untouched.

## 8. Properties

- **PROP-KEY-001** For every valid track and every frame that is a keyframe, the value equals that
  keyframe's value exactly; for any other frame, with a `linear`, `easeIn`, `easeOut` or `easeInOut`
  easing, the value lies between the neighbouring keyframe values.
- **PROP-KEY-002** For every valid spec, two compiles give identical bytes, and the bytes' hash equals
  the hash the Studio worker computes (the existing portability test, extended with `DEMO_C`).
- **PROP-KEY-003** For a child with `attach` (ax, ay) and no tracks, under a parent at position p,
  rotation θ and scale s, the child's world position equals p + s·R(θ)·(ax, ay), checked against an
  independent formula for random parents.
- **PROP-KEY-004** For every valid line, the emitted DefineShape3 passes the oracle, decodes back to
  the same records, and its bounds contain both endpoints expanded by half the stroke width.
- **PROP-KEY-005** The golden hashes of REQ-KEY-050 are unchanged.
- **PROP-KEY-006** For any mutation of a valid spec (a field removed, retyped, or set out of range),
  validation returns without throwing, and every diagnostic path is a JSON Pointer that exists in the
  mutated document or whose nearest ancestor does.
