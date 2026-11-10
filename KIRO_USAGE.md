# Kiro Usage — Vibe-to-SWF

This document tracks how Kiro features were used throughout the project,
per Kiroween 2026 hackathon requirements.

---

## Phase 1: Project Bootstrap & swf-core Spec

### Steering Documents

Created five steering files under `.kiro/steering/`:

- **`product.md`** — Vision, resurrection angle, MVP acceptance targets (A/B/C),
  branding rules (no Adobe/Macromedia trademarks, always say "SWF").
- **`tech.md`** — Stack decisions (Node 26, React 19, Vite 8, TypeScript 5 strict),
  determinism rules (seeded RNG only, no float accumulation across frames, pako
  at level 9 for byte-identical CWS), dependency policy (exact version pins,
  zero runtime deps in swf-core except pako), oracle strategy.
- **`structure.md`** — Monorepo layout, `@vts/` package naming, dependency graph
  (must remain acyclic), key files.
- **`swf-format-notes.md`** — 15 binding SWF format rules derived from known
  implementation traps: FileLength is always uncompressed, compression scope,
  MSB-first bit packing, signed bit width must include sign bit, quadratic-only
  beziers, per-edge fill rules, DefineSprite inner-tag restrictions, etc.
- **`hackathon-rules.md`** — Contest constraints, KIRO_USAGE.md update policy,
  what judges are looking for.

**Why steering helps here:** The SWF format has many non-obvious traps
(FileLength semantics, pako.deflate vs pako.deflateRaw, the sign bit in bit
width calculations). Encoding these as steering rules means every implementation
agent task gets the rules injected into context automatically — no need to
rediscover them each time.

### Specs

Created the `swf-core` spec at `.kiro/specs/swf-core/`:

- **`requirements.md`** — EARS-format requirements for the binary codec layer.
  14 sections covering: file header (FWS/CWS/FileLength), bit-stream reader/writer,
  RECT, MATRIX, fixed-point values, tag headers, DefineShape + SHAPERECORDs,
  DefineSprite, PlaceObject2, ShowFrame/End, SWF file assembly, diagnostics,
  swf-oracle, and 12 named correctness properties (PROP-RT-001 through PROP-OR-001)
  for property-based testing.
- **`design.md`** — Component architecture, TypeScript type signatures for all
  SWF structures, BitWriter/BitReader design, `writeSWF()` assembly sequence
  (14 steps), Mulberry32 RNG implementation, swf-oracle interface.
- **`tasks.md`** — 8 test-driven tasks from scaffold → BitWriter → records →
  tag headers → PlaceObject2 → DefineShape → DefineSprite → writeSWF → integration.
  Each task has a clear demo target (e.g., Task 8 produces a playable 60-frame SWF).

**Why spec-driven helps here:** The SWF binary format is unforgiving — a single
wrong byte causes silent failure or Ruffle rejection. Writing requirements in EARS
format forces precise, testable statements. The property list (PROP-*) gives the
implementation agent a clear testing target without being told how to test.

### Oracle Decision

Initial plan used `@open-flash/swf-parser` (Rust crate) as the validation oracle.
Kiro research revealed:
1. The scoped npm package `@open-flash/swf-parser` is unpublished (404).
2. The unscoped `swf-parser@0.14.1` is the same code, last published 2022,
   ~184 weekly downloads, no TypeScript declaration path.
3. The Rust crate is AGPL-licensed — AGPL obligations if distributed.

**Kiro's recommendation:** Write an in-tree `packages/swf-oracle` — a minimal
structural validator we own. Bounded scope (check magic, FileLength, tag headers),
no license risk, fully testable, no external dep tree. This decision was surfaced
by Kiro's context-gatherer agent in a single research pass.

### Agent Hooks Proposed

Six hooks documented in `.kiro/hooks/`:
- `test-on-save-swf-core` — run tests on every swf-core source save
- `test-on-save-scene` — run tests on every scene source save
- `golden-update-guard` — warn on golden fixture modification
- `kiro-usage-sync` — append stub entry to KIRO_USAGE.md on spec/steering save
- `spec-lint` — verify REQ-/PROP- ID uniqueness
- `oracle-on-tag-change` — run oracle tests on every tag encoder save

### MCP Tools Proposed

Five MCP tools for `packages/mcp-server`:
- `validate_scene` — validate Scene Spec, return JSON Pointer diagnostics
- `compile_scene` — full pipeline, return base64 SWF + diagnostics + hash
- `inspect_swf` — parse SWF bytes, return tag tree JSON
- `diff_swf` — structural diff of two SWF inputs
- `render_frame` (stretch) — headless frame render to PNG for vision-model loop

---

_Updated after each phase. See git history for incremental additions._

---

## Phase 2: swf-core Implementation (Tasks 1–8)

### What was built

Implemented the full `packages/swf-core` and `packages/swf-oracle` libraries
from scratch, following the spec tasks.md exactly.

**86 tests in swf-core, 13 tests in swf-oracle — 99 total, all passing.**

### Spec-driven implementation

The tasks.md spec gave each task a precise demo target with exact expected byte
values (e.g. ShowFrame = `[0x40, 0x00]`, identity MATRIX = `[0x00]`). This made
implementation failures immediately obvious and prevented silent regressions.

### Bug caught by spec process

The `minSignedBits` formula in the initial spec (`ceil(log2(maxAbs+1))+1`) was
subtly wrong: it overcounted for values that are exactly negative powers of 2.
For example, `minSignedBits([-1])` returned 2 instead of 1, and
`minSignedBits([-128, 127])` returned 9 instead of 8. The failing tests caught
this immediately. The fix was an iterative search for the smallest `n` such that
all values fit in `[-(2^(n-1)), 2^(n-1)-1]`. The spec was updated to match.

### Integration demo (Task 8)

`writeSWF` produced a 745-byte FWS file (`test/fixtures/rain-smoke.swf`) with:
- A green rectangle `DefineShape` (character ID 1)
- A 60-frame `DefineSprite` (character ID 2) animating it
- Golden SHA-256 committed: `eb87b222981d3961570e089263e23527ac1841d15e045fc9d0bbff3c6955b98a`

The file is ready for drag-and-drop into https://ruffle.rs/demo to verify playback.

### Property-based testing with fast-check

Properties PROP-BW-001/002, PROP-RT-001/002/005, PROP-FL-001/002, PROP-DT-001,
and PROP-OR-001 all pass at 500–1000 runs each. The FileLength property
(PROP-FL-001/002) was particularly valuable — it verifies the CWS encoding
doesn't corrupt the uncompressed-length header field even after compression.

### Oracle architecture

`packages/swf-oracle` is fully independent — it imports nothing from
`packages/swf-core`. Its `parseSwfStructure()` function parses the raw bytes
independently, providing genuine differential coverage. Any change to the
encoder that produces structurally invalid output is caught by PROP-OR-001.

---

## Phase 3: scene-pipeline (packages/scene)

### Spec to code

Wrote `requirements.md`, `design.md` and `tasks.md` for `scene-pipeline`, then
implemented the six passes: validate (AJV) -> expand generators -> shape library
-> IR -> quantize (once, to twips) -> assemble -> `writeSWF`. `compile()` returns
`{ swfBytes, diagnostics, manifest, hash }` and is covered by determinism,
oracle and manifest-size properties.

**Totals: 86 swf-core + 17 oracle + 44 scene tests, TypeScript build clean.**

### Two format bugs found by review, not by tests

1. **Wrong shape tag.** swf-core wrote RGBA fills into `DefineShape` (tag 2),
   which stores RGB. Because the codec is symmetric, every round-trip test passed
   while a real parser would have misread each shape. Fix: emit `DefineShape3`
   (tag 32). This is now steering rule 16.
2. **Wrong header FrameCount.** The scene assembler wrote 60 while the main
   timeline had one `ShowFrame` (the 60 frames live in the sprite). This is now
   steering rule 17.

### What this changed in the workflow

Both bugs showed that symmetric property tests cannot prove format correctness.
The oracle was extended to be independent where it matters: it now walks every
`DefineShape3` record stream and requires it to end exactly on the tag boundary,
and it cross-checks header FrameCount against `ShowFrame` count. Negative tests
confirm it rejects a shape missing its end record and a bad FrameCount.

### Type checking caught what vitest did not

Vitest strips types, so `tsc -b` found real errors (`exactOptionalPropertyTypes`,
missing Node types, readonly tuple passed to `writeBytes`). Build is now part of
the verification loop.

### Not yet verified

Playback in Ruffle has not been checked. The fixtures are generated at
`packages/swf-core/test/fixtures/rain-smoke.swf` and
`packages/scene/test/fixtures/demo-a.swf` (gitignored, regenerated by tests).
