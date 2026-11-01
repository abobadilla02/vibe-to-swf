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
