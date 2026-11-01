# Technical Decisions — Vibe-to-SWF

## Language & Runtime

- **TypeScript 5.x** everywhere (strict mode, `"exactOptionalPropertyTypes": true`,
  `"noUncheckedIndexedAccess": true`).
- **Node.js 26 LTS** ("Lithium", v26.x) for all server-side packages and Lambda.
- **React 19** + **Vite 8** for the Studio web app (SPA, no SSR).
- Browser targets: latest Chrome, Firefox, Safari. No IE, no legacy polyfills.

## Monorepo

npm workspaces. Root `package.json` is private:
`"workspaces": ["packages/*", "apps/*", "services/*", "infra/*"]`.
TypeScript project references (`"composite": true`) for incremental builds.
All cross-package imports use the `@vts/` scope prefix.

## Determinism Rules (non-negotiable)

1. `compile(sceneSpec, options)` is a **pure function**. Given the same inputs
   it must produce byte-identical output on every platform and runtime
   (browser worker, Lambda, MCP server, test runner).
2. **No `Date.now()`, `Math.random()`, `crypto.getRandomValues()` inside the
   compile path.** All randomness flows through a seeded RNG (Mulberry32)
   whose seed comes from `sceneSpec.seed`.
3. **No floating-point accumulation across frames.** Recompute each frame's
   geometry from the seed and frame index. Never carry float state forward.
4. Twip quantization happens **once**, at the IR → SWF boundary, after all
   geometry is computed in float-space. Never mix twips and float coordinates
   in the same variable.
5. zlib compression uses `pako.deflate()` at **level 9**. The same library and
   level must be used everywhere (Node and browser) so CWS output is
   byte-identical. Do not use Node's built-in `zlib` module in paths that also
   run in the browser.
6. The `FileLength` field in the SWF header is always the **uncompressed**
   byte length of the entire file, even for CWS. Write a placeholder, assemble
   the full uncompressed buffer, patch the length at byte offset 4 (LE UI32),
   then compress bytes 8 onward.

## Dependency Policy

- **Pin exact versions** in all `package.json` files (e.g. `"pako": "3.0.3"`, not
  `"^3.0.3"`). Use `npm ci` in CI and Lambda builds.
- Prefer packages with > 1M weekly downloads.
- No packages with open security advisories in `npm audit`.
- `packages/swf-core` has **zero runtime dependencies** beyond the standard
  library. `pako` is the only allowed external runtime dependency in
  `packages/swf-core`.
- LLM SDK: `@aws-sdk/client-bedrock-runtime` (exact version pinned).
- Schema validation: `ajv` (exact version pinned).
- React ecosystem: `react` and `react-dom` at exact `19.x`, `vite` at exact `8.x`.

## SWF Target

- SWF version 6 as the default capability profile.
- No ActionScript tags (DoAction, DoInitAction, etc.).
- No filter tags (SWF8+). Glow is approximated by layered strokes.
- No `DefineBitsJPEG` or audio tags in v1.
- Character IDs and depths are UI16 (0–65535). Stay under 4096 characters
  per file in v1.

## LLM

- Primary model: `anthropic.claude-3-5-sonnet-20241022-v2:0` via AWS Bedrock.
- The LLM emits **only Scene Spec JSON**. It never emits coordinates, tag
  structures, or binary data.
- System prompt enforces strict JSON output with schema reference.
- All LLM responses are validated against the Scene Spec JSON Schema before
  entering the pipeline.

## Auth (Studio → Generate Lambda)

- Single shared API key in an `x-api-key` HTTP header.
- Key stored in AWS Secrets Manager; injected into Lambda env at deploy time.
- Studio reads the key from a Vite environment variable (`VITE_API_KEY`).
- No Cognito in v1.

## Oracle / Validation Strategy

`@open-flash/swf-parser` is unpublished from npm (404). The unscoped `swf-parser`
(same codebase, 2022) is unmaintained, has no clean TypeScript declarations, and
carries a deep ecosystem dependency tree — not acceptable.

**Decision: in-tree `packages/swf-oracle` — a minimal SWF structural validator.**

The oracle reads raw SWF bytes and verifies:
- Correct magic bytes and version field
- FileLength equals actual buffer length (FWS) or uncompressed length (CWS)
- Each tag header parses without buffer overrun
- Required tag types present in correct order
- Key field values (ShapeID, SpriteID, Depth, FrameCount) match expectations

`swf-oracle` is a devDependency only — never in a deployed runtime.

## Testing

- **Unit tests**: Vitest 5.x (latest), `environment: 'node'` for library packages.
- **Property-based tests**: `fast-check` 4.x for codec round-trips and IR invariants.
  Minimum 1000 runs per property.
- **Integration tests**: compile known prompts, hash output bytes, assert hash
  matches a golden fixture. Golden updates require human approval in CI.
- **Differential tests**: compile → parse with `swf-oracle` → assert structural properties.
- CI: GitHub Actions. Every PR runs full test suite.
