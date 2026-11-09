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
