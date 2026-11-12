# scene-pipeline — Requirements

**Version:** 0.1.0
**Status:** Draft
**Scope:** `packages/scene` — Scene Spec schema, generators, lowering passes,
and the `compile()` pure function.

---

## 1. Scene Spec Schema and Validation

- **REQ-SCN-001** The system SHALL define a Scene Spec as a validated JSON
  document with fields: `version` (string "1.0"), `seed` (integer), `canvas`
  (width/height in points), `frameRate` (number), `frameCount` (integer),
  and `layers` (array of Layer objects).
- **REQ-SCN-002** The system SHALL validate all incoming Scene Spec JSON
  against the schema using AJV, returning diagnostics with JSON Pointer paths
  on any schema violation.
- **REQ-SCN-003** Each Layer SHALL have: `id` (string), `generator` (one of
  "grid" | "particle-stream" | "wave" | "scatter"), `params` (object,
  generator-specific), `shape` (ShapeSpec), and optional `blendMode` (ignored
  in v1, reserved).
- **REQ-SCN-004** The `shape` field SHALL support type "rect" with `width`,
  `height` (in points), and `fill` (RGBA hex string or object).
- **REQ-SCN-005** The `seed` field SHALL be used as the initial seed for the
  Mulberry32 RNG. All generators MUST be deterministic given the same seed.

---

## 2. Generators

### 2.1 Grid Generator

- **REQ-GEN-001** The `grid` generator SHALL accept params: `cols` (integer),
  `rows` (integer), `spacingX` (points), `spacingY` (points),
  `offsetX` (points, default 0), `offsetY` (points, default 0).
- **REQ-GEN-002** The grid generator SHALL produce one element per cell
  `(col, row)` positioned at `(offsetX + col*spacingX, offsetY + row*spacingY)`.
- **REQ-GEN-003** The grid generator SHALL support an `animate` object with
  `property` ("opacity" | "scaleX" | "scaleY" | "translateY" | "translateX"),
  `from` (number), `to` (number), `easing` (string), and `cycle` (boolean).

### 2.2 Particle-Stream Generator

- **REQ-GEN-004** The `particle-stream` generator SHALL accept params: `count`
  (integer), `originX`, `originY` (points), `spread` (points),
  `speedY` (points/frame), `speedX` (points/frame, default 0),
  and `stagger` (frames, default 0).
- **REQ-GEN-005** Each particle SHALL have its initial X position drawn from
  `originX + rng() * spread - spread/2` and initial Y from `originY`.
- **REQ-GEN-006** Each particle SHALL advance by `(speedX, speedY)` per frame,
  wrapping when it exits the canvas bounds.

### 2.3 Wave Generator

- **REQ-GEN-007** The `wave` generator SHALL accept params: `count` (integer),
  `axis` ("x" | "y"), `amplitude` (points), `frequency` (cycles per canvas),
  `speed` (cycles/frame), `baseY` (points), `spacingX` (points).
- **REQ-GEN-008** Element `i` at frame `f` SHALL have position:
  `x = i * spacingX`,
  `y = baseY + amplitude * sin(2π * (i * frequency / count + f * speed))`.

### 2.4 Scatter Generator

- **REQ-GEN-009** The `scatter` generator SHALL accept params: `count`
  (integer), `minX`, `maxX`, `minY`, `maxY` (points, canvas sub-region).
- **REQ-GEN-010** Each element's position SHALL be drawn once (at frame 0)
  using the seeded RNG and remain static across all frames.
- **REQ-GEN-011** The scatter generator SHALL support an optional `animate`
  object (same schema as grid animate) applied uniformly to all elements.

---

## 3. Easing

- **REQ-EAS-001** The system SHALL support easing functions: "linear",
  "easeIn", "easeOut", "easeInOut", "pulse" (0→1→0 in one cycle).
- **REQ-EAS-002** Each easing function SHALL take a normalized time `t ∈ [0,1]`
  and return a value `∈ [0,1]`.
- **REQ-EAS-003** When `cycle: true`, the animation SHALL repeat across frames
  using `t = (f / frameCount) % 1`.

---

## 4. Lowering Passes

- **REQ-PASS-001** The system SHALL execute lowering passes in order:
  1. Validate Scene Spec
  2. Expand generators → flat list of `InstanceSpec[]` (one per element per frame)
  3. Build ShapeLibrary (deduplicate identical shapes → one DefineShape per unique shape)
  4. Bake per-frame transforms into PlaceObject2 / DefineSprite inner tags
  5. Quantize all coordinates to twips (multiply by 20, round to integer)
  6. Assemble SwfMovie and call `writeSWF()`
- **REQ-PASS-002** Quantization SHALL happen once, in pass 5, after all
  float-space geometry is finalized. No earlier pass SHALL produce twip values.
- **REQ-PASS-003** Each unique (shapeType, width, height, fill) combination
  SHALL produce exactly one DefineShape character. Identical shapes share a
  character ID.
- **REQ-PASS-004** Each layer SHALL become one DefineSprite, with inner tags
  for all element placements across all frames.
- **REQ-PASS-005** Depths SHALL be assigned per-layer: layer 0 at depth 1,
  layer 1 at depth 2, etc. Within a sprite, per-element depths start at 1.

---

## 5. compile() Pure Function

- **REQ-CMP-001** The system SHALL expose:
  `compile(sceneSpec: SceneSpec, options: CompileOptions): CompileResult`
  as a pure function with no side effects.
- **REQ-CMP-002** `CompileOptions` SHALL include `format: 'fws' | 'cws'`.
- **REQ-CMP-003** `CompileResult` SHALL include: `swfBytes: Uint8Array | null`,
  `diagnostics: Diagnostic[]`, `manifest: Manifest`, `hash: string | null`.
- **REQ-CMP-004** `manifest` SHALL include: `frameCount`, `frameRate`,
  `canvasWidthPt`, `canvasHeightPt`, `characterCount`, `layerCount`, `byteSize`.
- **REQ-CMP-005** `hash` SHALL be the hex-encoded SHA-256 of `swfBytes` when
  non-null, computed deterministically.
- **REQ-CMP-006** The function SHALL be callable from a browser Worker, a
  Node.js process, and an AWS Lambda without modification.

---

## 6. Correctness Properties

- **PROP-CMP-001** `∀ sceneSpec, options: compile(spec, opts)` called twice
  returns byte-identical `swfBytes`.
- **PROP-CMP-002** `∀ valid sceneSpec: parseSwfStructure(swfBytes).ok === true`
  (oracle structural check passes).
- **PROP-CMP-003** `∀ sceneSpec: manifest.byteSize === swfBytes.byteLength`.
- **PROP-CMP-004** Changing only `seed` produces different `swfBytes` for
  generators that use the RNG (particle-stream, scatter).

---

## 7. Curved Shapes (circle, ring) — added for Demo B

- **REQ-SHP2-001** The `shape` field SHALL support type "circle" (`radius`) and
  type "ring" (`outerRadius`, `innerRadius`, optional `startAngle` degrees and
  `sweep` degrees in (0, 360], default 360). All lengths are in points and at
  most 1000, so every edge delta fits SWF's 17-bit limit.
- **REQ-SHP2-002** The origin of a circle or ring SHALL be its center; the
  origin of a rect remains its top-left corner. Instance x/y positions the origin.
- **REQ-SHP2-003** Arcs SHALL be approximated by quadratic Béziers, each
  spanning at most 90 degrees, with the smallest segment count whose radial
  error is within the curve tolerance (default 0.5pt = 10 twips).
- **REQ-SHP2-004** Outer contours SHALL wind so material is on the right of
  travel (clockwise on screen) and holes SHALL wind the opposite way, all using
  fillStyle1. A ring with `sweep` < 360 SHALL be a single annular-sector contour.
- **REQ-SHP2-005** Quantization SHALL round every point to absolute twips first
  and derive edge deltas from the rounded values. The last edge of each contour
  SHALL end exactly on the rounded start point.
- **REQ-SHP2-006** `ShapeEntry` deduplication SHALL include shape type and all
  geometry fields, so identical circles/rings share one character.

## 8. Animation Extensions

- **REQ-ANM-001** `animate` SHALL accept a single animation or an array of up
  to 8, applied together; for the same property the later entry wins.
- **REQ-ANM-002** The animatable properties SHALL be: opacity, scale (uniform),
  scaleX, scaleY, rotate (degrees, clockwise on screen, about the shape
  origin), translateX, translateY.
- **REQ-ANM-003** With `cycle: true`, `cycles` (integer, default 1) SHALL set
  how many times the animation repeats per scene loop:
  `t = ((frame * cycles) / frameCount) % 1`, so the loop is seamless.
- **REQ-ANM-004** Rotation SHALL be encoded in the MATRIX as
  ScaleX = sx cosθ, RotateSkew0 = sx sinθ, RotateSkew1 = -sy sinθ, ScaleY = sy cosθ.
- **REQ-ANM-005** A color transform SHALL be emitted on any frame where alpha
  is below 1 or the previous frame's alpha was below 1, because a color
  transform persists on the display object until replaced.

## 9. Validation Strengthening

- **REQ-VAL-001** `params` SHALL be validated per generator, and shape fields
  per shape type. A missing field SHALL be reported at its own JSON Pointer
  (for example `/layers/0/params/cols`).
- **REQ-VAL-002** Semantic rules SHALL be reported with stable codes:
  `INNER_RADIUS_TOO_LARGE`, `DUPLICATE_LAYER_ID`, `TOO_MANY_ELEMENTS`,
  `TOO_MANY_PLACEMENTS`.
- **REQ-VAL-003** Output size SHALL be bounded: at most 1200 frames, 5000
  elements per layer, 32 layers, and 200000 total element placements.

## 10. Additional Properties

- **PROP-GEO-001** For every circle radius in [1, 1000], every sampled point of
  the approximation is within the curve tolerance of the true circle.
- **PROP-GEO-002** The segment count is minimal: one fewer segment exceeds the tolerance.
- **PROP-GEO-003** For every generated circle and ring (any radius, sweep and
  start angle), the emitted records form closed paths under swf-core's validator.

---

## 11. Strict Validation and Portability (added with studio-app)

- **REQ-VAL-004** Unknown keys SHALL be errors at every level (root, canvas,
  layer, params, shape, animation), reported at the JSON Pointer of the unknown
  key, so a misspelled optional field is repaired instead of silently ignored.
- **REQ-VAL-005** Shape fields SHALL be checked per shape type: a rect cannot
  carry `radius`, a circle cannot carry `width`, a ring cannot carry `radius`.
- **REQ-VAL-006** Generator params SHALL be checked per generator; parameters of
  another generator are unknown keys.
- **REQ-PORT-001** `compile()` and everything it imports SHALL NOT use Node
  built-ins. SHA-256 is implemented in TypeScript and equals `node:crypto`.
- **REQ-PORT-002** The vocabulary (generators, shapes, animation properties,
  easings) and numeric limits SHALL be defined once in `schema/vocabulary.ts`
  and consumed by the validator, the LLM prompt and the tests. A compile-time
  check SHALL fail the build if the vocabulary and the TypeScript unions diverge.
- **REQ-PORT-003** Demo A and Demo B SHALL be exported as `DEMO_A`, `DEMO_B` and
  `EXAMPLES`.
- **PROP-PORT-001** For all byte arrays, `sha256Hex` equals `node:crypto` SHA-256.

### Known limit

The `wave` generator requires `axis` but implements vertical displacement only;
`"x"` behaves like `"y"`. Prompts tell the model to use `"y"`. Either implement
horizontal waves or drop the parameter.

### Amendment: particle-stream spreadY (found by looking at a real screenshot)

- **REQ-GEN-012** The `particle-stream` generator SHALL accept an optional `spreadY`
  (points, >= 0). When greater than 0, each particle's starting y SHALL be
  `originY + rng() * spreadY`, drawn once per particle immediately after its x draw.
  When absent or 0, no extra random draw SHALL be made, so existing specs produce
  byte-identical output.
- **REQ-GEN-013** Without `spreadY` all particles share one row and move in lockstep,
  which renders as a single moving line. Specs meant to fill the canvas (rain, snow,
  sparks) SHALL set it; the LLM prompt and both worked examples do.
- **PROP-GEN-007** With `spreadY` equal to the canvas height, starting rows cover at
  least 6 of 8 horizontal bands, and after `frameCount` steps with
  `speedY * frameCount` equal to the canvas height every particle is back at its start.

---

## 12. Background (added 2026-11-01)

- **REQ-BG-001** A Scene Spec MAY have a top-level `background`, a `"#RRGGBB"` string
  (no alpha: SWF stage colours are opaque).
- **REQ-BG-002** WHEN `background` is present, `compile()` SHALL emit SetBackgroundColor
  as the first tag of the main timeline. WHEN absent it SHALL emit nothing, and the
  output SHALL be byte-identical to what it was before this field existed.
- **REQ-BG-003** An invalid `background` (wrong pattern, alpha digits, a colour name)
  SHALL be reported at the JSON Pointer `/background`.
- **REQ-BG-004** Demo A and Demo B SHALL set `background: "#101018"`, so the exported
  file looks the same in every player as it does in the Studio.
- **REQ-BG-005** The LLM prompt SHALL document `background` and SHALL NOT suggest the
  old workaround of a full-canvas rectangle as the first layer.
- **PROP-BG-001** For every spec without `background`, output bytes are unchanged from
  the previous release.
- **PROP-BG-002** For every spec with `background`, the oracle reads back exactly that
  colour, and it is the first tag after the header.
