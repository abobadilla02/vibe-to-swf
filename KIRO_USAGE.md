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

---

## Phase 4: Circle/ring shapes and Demo B

### Spec first, then code

The scene-pipeline spec gained sections 7 to 10 (curved shapes, animation
extensions, validation, geometry properties) before the implementation. Demo B
("three concentric rings that rotate and pulse in different colors") needed
four things the rect-only pipeline lacked: circle/ring outlines, rotation,
several simultaneous animations, and a way to make rotation visible. Rings
carry an optional `sweep` so a gap shows the rotation.

### Review found three latent bugs before they shipped

1. **Open-path validator in swf-core was wrong** for exactly the shapes rings
   need. It treated `moveTo` as a delta and ignored the control point when
   advancing along a curve. Earlier tests passed only because every shape
   happened to cancel out. Fixed, with tests that fail under the old logic.
2. **Stale alpha.** A placed object keeps its previous color transform, so
   returning to alpha 1 without emitting a reset left it dimmed. Demo A's hash
   changed because of this fix. To prove that was the only cause, the gate was
   temporarily reverted and the old golden hash reproduced exactly.
3. **Unvalidated `params`.** A missing `count` or `cols` silently produced an
   empty layer. Validation is now per generator and per shape, and each
   diagnostic points at the exact field to repair, which is what an LLM needs
   to self-repair its spec (Demo C).

### Verified in a real player, not just by tests

Round-trip and oracle tests cannot show which side of a path is filled or which
way a matrix rotates. The compiled `demo-b.swf` was loaded into Ruffle in
headless Chrome from the exact exported bytes and screenshotted at two times:
rings are hollow (correct winding), colors are right, the opacity pulse is
visible, and the cyan and magenta gaps moved in opposite directions. A first
screenshot looked like a cropped ring; a taller viewport showed it was a
headless-window artifact, not a SWF defect.

### Numbers

91 swf-core, 17 oracle and 81 scene tests, with a clean `tsc -b`. Properties
added: curve error bound, minimal segment count, and closure of every random
circle/ring through the real encoder.

### Known limits

- Playback was checked from two screenshots only (no video); rotation direction
  is consistent with the design but not exhaustively sampled.
- Trigonometry uses `Math.sin`/`Math.cos`. V8 is consistent across platforms,
  but other engines could differ in the last bit; rounding to 16.16 fixed-point
  makes a visible difference very unlikely, not impossible. A determinism test
  across engines is still to do.

---

## Phase 5: studio-app spec (2026-11-01)

Wrote `requirements.md`, `design.md` and `tasks.md` for `studio-app` before any
code. Researching first showed that several `tech.md` assumptions had expired:
Claude 3.5 Sonnet v2 is retiring on Bedrock before the deadline, Sonnet 5.5 does
not allow forced tool choice, `nodejs26.x` is a Lambda preview, and API Gateway's
29s timeout is too tight for a repair loop. The spec records each change in a
decision table and designs around them (plain JSON plus our own validator and
repair loop, Lambda Function URL, configurable model id). Reading `scene` for the
spec also exposed that `compile()` imported `node:crypto`, which would have broken
the in-browser compile the architecture requires.

---

## Phase 5 (implementation): generate service, Bedrock prompt, browser-safe compile

### What was built

`services/generate` (`@vts/generate`): a prompt builder generated from the
validator's own vocabulary, a JSON extractor, a repair-loop orchestrator, a
Bedrock Converse client, and a Lambda handler for Function URL or API Gateway
events. The orchestrator takes the model as an injected interface, so its
behavior is tested with a scripted fake and no network. Totals: 299 tests
(91 swf-core, 17 oracle, 96 scene, 95 generate) plus a clean `tsc -b`.

### Spec decisions that paid off

- **Repair loop driven by our own diagnostics.** Because every error carries a
  JSON Pointer, the model is told `{"path":"/frameCount", ...}` and fixes its own
  object. Tests cover repair after bad JSON, a schema error, a semantic error, a
  truncated reply and a throwing compile.
- **Soundness as a property.** For random model replies (garbage, mutated specs,
  random JSON), any spec returned as success validates and compiles cleanly, the
  hash matches, and the number of model calls never exceeds the budget.
- **Append-only conversation as a property.** Each call sees the previous
  history unchanged plus one reply and one repair, with provider reasoning blocks
  replayed verbatim (Sonnet 5.5 rejects edited history).

### What review and tooling found that tests did not

1. **`compile()` imported `node:crypto`**, so the in-browser compile the
   architecture requires would have failed. Fixed with a pure SHA-256 that is
   checked against `node:crypto` (FIPS vectors, padding boundaries, 500 random
   inputs, a 3 MB buffer), plus a test that fails if any source file in
   `scene` or `swf-core` imports a Node built-in. All golden hashes were
   unchanged, which proves the swap.
2. **The schema ignored unknown keys.** A misspelled optional field (`offsetx`)
   was silently dropped and produced a wrong animation with no feedback. The
   scripted-model test for the "unsupported" escape hatch exposed it. The schema
   is now strict at every level, with shape fields checked per type.
3. **Types had drifted from the validator.** `GridParams.animate` was still a
   single object after arrays were supported, because a parallel edit was lost.
   Vitest strips types and `tsc -b` only covers `src`, so nothing noticed. A new
   `tsconfig.tests.json` and `npm run check` now type-check tests too, and it
   immediately found one more stale test arbitrary.
4. **A drift guard between prompt and schema.** The vocabulary and limits live
   in one file; a compile-time check fails the build if they diverge from the
   TypeScript unions, and a test fails if the prompt omits any item.

### Research that changed the design

Reading AWS docs before writing code showed that Claude 3.5 Sonnet v2 is retiring
on Bedrock before the deadline, that the replacement (Sonnet 5.5) must be called
through an inference profile and does not allow forced tool choice, and that
`nodejs26.x` on Lambda is still a preview. Each is recorded in the
studio-app spec's decision table and in `tech.md`.

### Not verified (be explicit in the write-up)

- **No live Bedrock call has been made.** The request shape (Converse, text
  blocks, `maxTokens`, optional `additionalModelRequestFields`) follows the AWS
  API, and the model ID comes from a secondary source, so it is configurable. The
  smoke script `npm run smoke -w services/generate -- "<prompt>"` is written for
  you to run with your own credentials; it costs a few cents.
- Adaptive-thinking latency and token use on Sonnet 5.5 are unmeasured. If it is
  slow, `BEDROCK_EXTRA_FIELDS` can carry an effort setting once confirmed live.
- The root `package.json` says Node >= 26 while this machine runs 24.15; tests
  pass on 24. Align `engines` with the Lambda runtime decision.

---

## Phase 5 (continued): first contact with a real AWS account (2026-11-01)

### What happened

Running the smoke script against the real account failed with
`AccessDeniedException: anthropic.claude-sonnet-5-5 is not available for this account`.
Instead of changing model IDs, the account was inspected with read-only AWS CLI
calls (nothing created, no prompts sent) and the cause turned out to be layered:

1. The Anthropic first-use form was never submitted.
2. The Marketplace agreement is `NOT_AVAILABLE` for every Anthropic model.
3. The account is on the AWS Free plan, and all 47 daily token quotas are 0 and
   not adjustable, so even Amazon Nova Pro (agreement available) is throttled.
4. The Free plan expires 2026-11-30, four days before the deadline, which would
   close the account and take the live demo down.

Evidence level: items 1 to 4 were read from the account's own APIs. That the Free
plan is the *cause* of items 2 and 3 is consistent with AWS community reports but
is not proven; the check to run after upgrading is `npm run doctor`.

### Tooling built from it

- `services/generate/scripts/bedrock-doctor.sh` (`npm run doctor`): one read-only
  command that checks credentials, plan, model availability, the first-use form
  and quotas, and exits non-zero on a blocker. Validated against reality: for
  Nova Pro it reported only the zero quotas, matching the live throttling error.
- `smoke.ts` now prints a readable failure and points at the doctor instead of a
  raw stack trace.

### Bugs in my own tooling, caught by running it

- The AWS CLI applies `--query` to each result page separately, so the quota check
  read only the first page and reported "could not read quotas". Fixed by counting
  raw values across pages.
- A patch using JavaScript `String.replace` mangled the script because `$'` in the
  replacement text means "insert the rest of the string". The script was rewritten
  whole; `bash -n` is now part of verifying it.
- The first version hid the real error behind `2>/dev/null`; diagnostics now show it.

### Open decisions (owner)

- Upgrade to a Paid plan (required before 2026-11-30 regardless; irreversible).
- Submit the Anthropic use-case form with real company/use-case details.

---

## Phase 6: the Studio app (2026-11-01)

### What was built

`apps/studio` (React 19 + Vite 8): prompt box, bundled examples, an editable Scene
Spec with click-to-jump diagnostics, a self-hosted Ruffle preview, pause/play (starts
paused under reduced motion), CWS/FWS export, a build manifest, and a panel showing
the model repairing its own output. `compile()` runs in a Web Worker with
latest-wins and a timeout. The preview plays the same `Uint8Array` the Export button
downloads.

### Verified in a real browser, not just by unit tests

`npm run e2e -w apps/studio` builds the Studio, runs the **real generate handler**
(auth, validation, repair loop, compile, hash) with only the model scripted, and
drives real Chrome through 44 checks: the worker's hash equals Node's; the downloaded
file equals the Node build byte for byte (CWS and FWS); pause freezes the preview and
play moves it; hand-editing a spec shows `/frameCount` and clicking it selects the
offending `0`; a syntax error reports line and column and selects the character; a
generation where the model is wrong once shows "rejected, then accepted" and the
"identical bytes in browser and server" badge; failures show readable messages; basic
accessibility checks pass. Unit tests added: 68 (locator, clients, state machine).

### What looking at the output found

1. **The hero demo was not rain.** The first screenshot showed all streaks on one
   horizontal line, because every particle started on the same row. Tests for
   "it moves" and "it is not blank" had passed. A pixel check was written first
   (bright green in 2 of 8 vertical bands, red), then `spreadY` was added to the
   generator (output unchanged when absent), then the check went green. Demo A's
   golden hash changed on purpose; Demo B's did not. The prompt and worked example
   now teach the model the same pattern.
2. **My own checks were wrong three times**: a file-size threshold as a proxy for
   "not blank", a Tab count off by one, and counting the two expected 422 responses
   as errors. Each was fixed by measuring the real thing.
3. **The locator's property test found two real edge cases**: the project's `"/"` means
   the whole document while RFC 6901 says it means the key `""` (documented and pinned
   by a test), and `-0` does not survive `JSON.stringify`. A 2000-run differential test
   against `JSON.parse` confirms the hand-written parser accepts exactly JSON.
4. Marking the libraries `sideEffects: false` cut the main bundle from 119 KB to 77 KB
   gzipped; the compiler worker was byte-identical.
5. A shell safety check blocked an edit because the README text contained a dev-server
   command; the docs were written with the file tools instead.

### Not verified (state this in the write-up)

- **No live Bedrock call has succeeded.** The AWS account is the blocker (Free plan,
  zero token quotas, first-use form not submitted); see the Phase 5 notes.
- **Cross-engine determinism is not tested.** The e2e compares Node with Chrome, which
  both run V8, so it proves bundling and worker parity, not that Safari or Firefox
  produce the same float rounding. The "identical bytes" badge will reveal it if it
  ever differs.
- **Accessibility**: automated basics only. No screen-reader or manual keyboard
  review has been done, so WCAG conformance is not claimed.
- **The exported SWF has no background colour**; the preview sets one through Ruffle's
  configuration, so another player will show white. Bytes are identical, rendering
  context is not.

---

## Phase 7: the file carries its own background (2026-11-01)

### The problem it closes

The Phase 6 notes listed a gap: the exported SWF had no background colour, and the
Studio hid that by forcing a dark stage through Ruffle's configuration. The bytes were
identical to the preview, but the file would have shown a white stage in any other
player. For a project whose claim is "preview = export", that was a real hole.

### What was done, spec first

Requirements went in before code: `REQ-BGC-001..005` and two properties in swf-core,
`REQ-BG-001..005` and two properties in scene-pipeline, `REQ-STU-014` in the Studio,
and steering rule 20. Then: SetBackgroundColor (tag 9) in swf-core with a writer that
rejects a duplicate, a late tag, or an out-of-range channel; an oracle that checks the
tag's length, count and position itself and reports the colour; an optional
`background` ("#RRGGBB") in the Scene Spec; the prompt now teaches `background` instead
of the old full-canvas-rectangle workaround; and the Studio stopped overriding the
stage in the player.

### What proved it works

- **Nothing else moved.** Removing `background` from Demo A and Demo B reproduces their
  previous golden hashes exactly (the old values are kept as constants), and the
  feature adds exactly 5 bytes to an FWS file. Only the two examples that opted in got
  new hashes.
- **Real pixels, in both directions.** In Chrome the example renders on `#101018`, and
  the same animation with the line removed renders on white, exactly what another
  player shows. The second check is what proves the first is not a coincidence of the
  page's own styling.
- **The downloaded file itself** contains `43 02 10 10 18` as its first tag.
- Totals: 413 unit tests, 50 browser checks, clean type-check.

### Mistakes caught on the way

My new browser check hard-coded "the first tag is at byte 13", true only for the empty
rectangle of a toy movie. A 550 by 400 pt canvas needs a 9-byte rectangle, so the tag is
at byte 21. The bytes at 21 were right; the offset was wrong. I confirmed that by
reading the real file before changing the check, then made it compute the offset from
the header. One test label also overclaimed ("the oracle-visible background") when it
only inspected editor text; it now says what it checks.

### Still not verified

Only Ruffle was used to render the file. Other players (and the legacy Flash Player) were
not available, so "looks the same everywhere" rests on the SWF format rule and the
oracle, not on a second renderer.

---

## Phase 8: infra spec (2026-11-01)

Wrote `design.md` and `tasks.md` for `infra` and rewrote its `requirements.md` before any CDK
code. Reading AWS documentation and the account first changed the design three ways: Lambda
Function URLs now need two permission statements (checked against the installed CDK's source),
the account's Lambda limit of 10 makes "reserved concurrency as a cost cap" impossible, and the
Function URL being unknown until deploy led to a runtime `config.json` for the Studio instead of a
two-step build. The spec also records an accepted, reasoned `npm audit` exception for CDK's bundled
`minimatch` in `tech.md`.

---
## Phase 9: infra implementation (2026-11-01)
Built the CDK stack from the spec, with 44 tests: the policy generator as a property test
(PROP-INF-001), template assertions per requirement, and a determinism check. The template tests
caught a spec claim that was false: a TLS 1.2 minimum is silently dropped by CloudFront on the
default `*.cloudfront.net` certificate, so the setting and `REQ-INF-020` were corrected rather
than left as a promise. A real esbuild synth produced a 657 KB bundle, and `verify-bundle.mjs`
loads it from an empty directory and gets 204 for OPTIONS and 401 for a missing or wrong key.
`preflight.sh` run against the real account reports the true blockers (not bootstrapped, no
Anthropic agreement or use-case form, all token quotas 0).
### Not verified
Never deployed. The `.wasm` content type is asserted in the template but unverified until a first
deploy. The Budget is account-wide, and its email subscription needs confirming. The stack's
tsconfig turns off `exactOptionalPropertyTypes` because CDK's own typings are not clean under it;
the other strict flags stay on. No live Bedrock call has succeeded.

---
## Phase 10: MCP server (2026-11-01)
Replaced the stub spec with requirements, design and tasks (19 ids) before writing code, then built
`packages/mcp-server`: `validate_scene`, `compile_scene`, `inspect_swf`, `diff_swf` over stdio, with
all logic in plain functions and the MCP layer only adapting input and output. 30 tests: three
properties (compile via the tool equals `compile()` for both formats; the inspect and diff tools
never throw on arbitrary bytes; validate never throws on arbitrary JSON), an in-process client
test, and a real stdio spawn that proves stdout carries only protocol frames.
A property test caught a spec ambiguity: a string input is JSON text, so a bare non-JSON string is an
input error rather than an invalid scene; the property and design now say so. The oracle became a
runtime dependency of this package, recorded as an exception in `tech.md`.
### Not verified
Kiro itself has not started this server: `.kiro/settings/mcp.json` is write-protected for the agent,
so the owner adds it, and whether the relative path resolves from the workspace root is untested.
Only the SDK's own client was used. `render_frame` is not built.

---
## Phase 11: submission drafts (2026-11-01)
Drafted `docs/SUBMISSION.md` and `docs/DEMO_SCRIPT.md` from this log and the repo rather than from
memory, and checked each claim against it; two were tightened (which check found the bit-width bug,
and the badge label). The README and `tech.md` still named Claude 3.5 Sonnet, API Gateway and
TypeScript 5, all out of date, so they were corrected. The script has a live branch and an offline
branch so the video never presents a hand-written spec as model output.
### Not verified
Nothing here has been recorded or submitted. Live generation has not succeeded, so the live branch
is untested, and every `TODO` in the write-up is for the owner.

---
## Phase 12: bring your own model (2026-11-01)
The owner's AWS account has no Bedrock quota and a rejected increase request, so a spec change
(requirements section 7, design 6, tasks 12-15) made the product work without any hosted model:
the Studio copies a prompt kit built from the same code the Lambda uses, accepts a pasted reply
with prose or a code fence around the JSON, and copies a fix request with the diagnostics. The
prompt builders moved into `@vts/scene`; a hash of every prompt and extractor output was the same
before and after the move.
Property tests found two real weaknesses in themselves: a mutation that broke request escaping was
caught, but a mutation that raised the diagnostic cap was not, because the generator never made more
than 20 items. The generator was fixed and the mutation then failed as it should. An e2e check also
failed first for a real reason: headless Chrome denies clipboard writes unless the right permission
is granted, and the app correctly fell back to showing the text.
### Not verified
No real assistant produced a reply for this feature: the e2e pastes replies shaped like chat output
(a sentence, a fence, a sentence). Real assistants may format differently, and only the first JSON
object in a reply is used. Clipboard permission prompts in non-Chromium browsers are untested.
An open question remains for infra (static-only deploy, Q1 in the studio requirements).

---
## Phase 10 follow-up: Kiro ran the MCP server (2026-11-01)
This corrects the "Not verified" note of Phase 10. After the owner created `.kiro/settings/mcp.json`
(the agent cannot write there), Kiro started `packages/mcp-server/dist/bin.js` with the relative
path from the workspace root, and the agent called the tools through it:
- `validate_scene` on a spec with `frameCount: 0` returned `valid: false` with the JSON Pointer
  `/frameCount` and the message `must be >= 1`.
- `compile_scene` on a small circle animation returned `ok: true`, 287 bytes and SHA-256
  `339646ab...d18b`; compiling the same spec directly in Node gave the identical hash.
- `inspect_swf` on those bytes returned `ok: true`, FWS version 6, header FrameCount 1,
  background `#101018`, and the tags SetBackgroundColor, DefineShape3, DefineSprite,
  PlaceObject2, ShowFrame, End.
Still untested through Kiro: `diff_swf` and CWS output (both covered by unit tests).

---
## Phase 13: first real-world failure, and a prompt fix (2026-11-01)
The owner tried the copy-and-paste flow with a request far outside the format: "a one-minute
Xiao Xiao-style fight". An outside assistant exceeded the `cycles` limit on two layers, and the
Studio's fix request listed both JSON Pointers (`/layers/3/params/animate/0/cycles` and
`/layers/7/...`), which is the repair path working as designed. The cause was in our prompt: it gave
the limit but no way to get faster motion within it, and it said nothing about scripted sequences, so
the assistant stretched `cycles` to fill the time. Added `REQ-PRM-011` and two prompt lines (stay
within `cycles`, and a Scene Spec is one short looping scene), with a test that pins the wording.
### Not verified
Whether the new lines change what a real assistant does is untested: no assistant was run against the
new prompt. A fight with characters, poses and a sequence of events remains outside what the format
can express; the prompt now asks for a short looping approximation instead.

---
## Phase 14: scene-keyframes spec, written with an abandon condition (2026-11-22)
A request for a stick-figure fight showed the Scene Spec cannot express sequences, lines or limbs
that follow a body. Wrote `scene-keyframes` (32 ids, design, tasks) before any code, after reading
the real pipeline: the SWF codec and oracle already handle line styles, and the flat instance model
can bake parent transforms, so the change is a `line` shape, a `track` generator with keyframes and
a parent-attachment pass, not a new architecture.
The spec carries a dated gate (REQ-KEY-060): the work happens on a branch, and if `DEMO_C` does not
render correctly in Ruffle by Nov 27 it is abandoned, which keeps the last week for the deploy and
the video. A rig with named poses and fight choreography are explicitly left out.
### Not verified
Nothing is built. Ruffle's stroke rendering (caps, thin lines, scaling) is assumed in the design and
is the first thing task 2 checks. Whether an outside assistant can write usable keyframe geometry
is unknown until task 6.

---
## Phase 15: scene-keyframes task 1, schema and validation (2026-11-22)
Added the `line` shape, the `track` generator with keyframes and parent attachment to the schema,
the vocabulary and the validator, with JSON Pointer diagnostics for each rule (frame range and
order, scale mixing, parent unknown or later or not a track, depth, non-uniform parent scale). The
old 1200-frame limit became 1800. All 125 earlier scene tests and the four legacy golden hashes passed
unchanged, and 50 new tests were added, including a mutation property (random edits to a valid spec
never throw, and every diagnostic path points into the document).
Because passing tests can be vacuous, four deliberate validator breakages (equal frames allowed, depth
off by one, a parent at the same index, scale mixing unchecked) were each caught by exactly one test.
The vocabulary-versus-prompt test forced the prompt text to be written in this task, not a later one.
Until tasks 2 and 3, `compile()` refuses lines and tracks with `FEATURE_NOT_READY`.
### Not verified
Nothing here draws anything: no line or track has been compiled to bytes or seen in Ruffle, which is
the gate. One full `npm run check` timed out after 15 minutes at the start of the scene tests and did
not recur in 50 repeated runs, a later full check (10 s) or the e2e (78/78); its cause is unknown.

---
## Phase 16: the prompt taught a feature the compiler refused (2026-11-22)
On the keyframes branch, the owner's assistant used the `track` generator exactly as the prompt kit
described it, and the compiler answered `FEATURE_NOT_READY`. The fix request then asked the assistant
to repair something it had done correctly. The cause was mine: task 1 added `track` to the vocabulary,
and the vocabulary test made the prompt describe every vocabulary word, including one that could not
compile yet. Added `REQ-KEY-043` and `COMPILABLE_GENERATORS`: the prompt now advertises only what
compiles, a test forbids `track`, `parent`, `attach` and keyframes in the kit while track is held back,
and the refusal message now names the generators to use instead.
### Not verified
No assistant has been run against the corrected kit.

---
## Phase 17: scene-keyframes tasks 2 and 3, strokes and keyframes (2026-11-22)
Lines now compile to stroke-only DefineShape3 shapes, and the oracle independently checks line
styles, style indices and shape bounds. The Studio e2e measures how Ruffle actually draws a stroke
rather than assuming: right thickness, 0.5 pt still visible, caps on the ends, rotation about the
start point, and thickness that scales with the shape. The `track` generator compiles, so keyframed
scenes work and the prompt kit teaches them; `parent` still waits for task 4 and is neither taught
nor compiled. A requested length is now honoured for track scenes (REQ-PRM-011 revised), which
answers the owner's one-minute request that came back as ten seconds.
Keyframes let a spec set any position, scale or opacity directly, so the range of every field was
tested. That found three bugs that predate this work: an opacity of 64 or more drew the element
invisible, MATRIX values past 31 bits were truncated, and the bit reader sign-extended 31-bit
negatives wrongly. The encoders now throw instead of truncating, `compile()` reports
`TRANSFORM_OUT_OF_RANGE` before they run, and opacity is clamped. Two steering rules (21, 22) record
the lessons. The demos' golden hashes are unchanged. Every new test was checked by deliberately
breaking the code it covers; a bounds check and a curve-end calculation in the oracle first survived
that, and got new tests.
### Not verified
No assistant has been run against the kit that teaches `track`. Rendering was checked in Ruffle only.
Byte output changed for specs whose opacity leaves 0..1 (REQ-KEY-052).

---
## Phase 18: merging past a missed gate, and an audit that changed under us (2026-12-01)
The keyframes spec said not to merge unless `DEMO_C` worked by Nov 27. It did not, because the stick
figure needs task 4 (parents). The owner decided to merge the tested tasks 1-3 (lines and tracks) and
leave task 4 out; the spec's status now says that, instead of the gate silently not applying. Before
merging, the branch commit was checked to contain all of task 3 and nothing of task 4, and no file had
changed on both sides.
The merged `main` passed every check, but `npm audit` no longer did: advisories published after the
last clean audit hit `cross-spawn` (critical, Windows-only, via the MCP SDK) and `ws` (high, via the
e2e browser driver), with an unchanged lockfile. The steering rule "any other advisory blocks a merge"
applied, so both were patched within their ranges, and the long-accepted `minimatch` exception was
retired by upgrading `aws-cdk-lib` to 2.278.0, which fixes it upstream. Verified from a clean install:
637 unit tests, a real CDK synth and bundle check, 88/88 e2e, and 0 vulnerabilities.
One self-inflicted error on the way: running dependent steps in parallel (`npm ci` alongside the
checks) produced false failures; the checks were rerun one at a time before any result was trusted.
### Not verified
The Vercel build of this commit has not been seen yet. Task 4 is untested.
