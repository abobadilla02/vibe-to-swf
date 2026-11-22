# studio-app — Implementation Tasks

**Version:** 0.2.0
**Status:** Tasks 1 to 4 and 6 to 10 done and verified (378 unit tests, 44 real-browser checks).
Task 5 (live Bedrock smoke) is written but blocked on AWS account access. Task 11 (infra) not started.

Each task ends in something demoable and is verified by tests plus `tsc -b`.

## Task 1: Make `@vts/scene` browser-safe and prompt-ready  (REQ-WRK-004, REQ-PRM-001)  [DONE]

- Replace `node:crypto` in `compile()` with a pure TypeScript SHA-256. Test it
  against known vectors and against `node:crypto` for random inputs (PROP-WRK-001).
- Move Demo A and Demo B out of the test file into `src/examples.ts` and export them.
- Export `SCENE_VOCABULARY` and `SCENE_LIMITS` from the same constants the
  validator uses, so prompts cannot drift.
- Demo: existing golden hashes are unchanged.

## Task 2: Generate service scaffold, prompt and JSON extraction  (REQ-PRM-001..004)  [DONE]

- Create `services/generate` (`@vts/generate`) with pinned dependencies.
- `prompt.ts`, `extract.ts`; tests for PROP-GEN-001 and PROP-GEN-006, and that
  both worked examples validate.
- Demo: print the system prompt and read it.

## Task 3: Orchestrator with repair loop  (REQ-PRM-005..007, REQ-API-003..006)  [DONE]

- `generate.ts` against a scripted fake `LlmClient`.
- Tests: first-try success; repair after bad JSON; repair after schema errors;
  repair after a compile-time failure; budget exhaustion; unsupported request;
  append-only history (PROP-GEN-004); soundness (PROP-GEN-002); call bound
  (PROP-GEN-003).

## Task 4: Bedrock client and handler  (REQ-API-001..009, REQ-PRM-008..009, REQ-SEC-003)  [DONE]

- `bedrock.ts` over the Converse API, parsing by content-block type.
- `handler.ts` with auth, limits, event normalization, CORS and error mapping.
- Tests with a fake Bedrock client: auth failure, fail-closed, oversized body,
  v1 and v2 events, base64 body, throttling to 429, never throws (PROP-GEN-005).

## Task 5: Manual live smoke check  (needs AWS credentials; not run by the agent)  [WRITTEN, NOT RUN]

- `npm run smoke -w services/generate -- "a prompt"` runs the real pipeline
  against Bedrock using the caller's credentials and prints attempts and hash.

## Task 6: Studio scaffold and compile worker  (REQ-WRK-001..003)  [DONE]

- Vite 8 + React 19 + TypeScript project, exact versions.
- `compile.worker.ts`, `compile-client.ts` with latest-wins and timeout.
- Demo: Example A compiles in the worker and logs a hash equal to the golden hash.

## Task 7: Ruffle preview, export and manifest  (REQ-STU-005..007, REQ-STU-011)  [DONE]

- Copy Ruffle assets at build; `RufflePreview`, `ExportButton`, format selector.
- Demo: Example A and B play; the downloaded file's SHA-256 equals the shown hash.

## Task 8: Editor, diagnostics and `locate`  (REQ-STU-003, REQ-STU-004)  [DONE]

- `locate.ts` with PROP-STU-001; `SpecEditor`, `DiagnosticsList`.
- Demo C: break Example B in the editor and click a diagnostic to jump to it.

## Task 9: Generate client, attempts and hash check  (REQ-STU-001, 008..010)  [DONE]

- `generate-client.ts`, `Attempts`, error mapping, hash comparison.
- Demo: prompt in, preview out, attempts shown, "Identical bytes" badge.

## Task 10: Accessibility and visual check  (REQ-STU-012, 013)  [DONE: automated basics; manual screen-reader testing still needed]

- Keyboard and live-region pass; reduced motion; headless Chrome screenshots.

## Task 11: Handoff to infra

- Function URL, reserved concurrency, budget alarm, secret injection, `nodejs24.x`.

## Task 12: Move prompting into `@vts/scene`  (REQ-PRM-010)  [DONE: hash of all prompt outputs identical before and after]
- Snapshot hash of `buildSystemPrompt()`, `buildUserTurn`, `buildRepairTurn` before the move.
- Move `prompt.ts` and `extract.ts`; re-export from the old paths; generate tests pass unmodified;
  hash unchanged. Browser-safety: nothing imports `node:*`.
## Task 13: Kit, fix request and extraction  (REQ-STU-016..019, PROP-STU-002..005)  [DONE: both a wrong-escape and a wrong-cap mutation were caught]
- `buildPromptKit`, `buildFixRequest`; property tests for PROP-STU-002..005.
## Task 14: Studio UI  (REQ-STU-016..022)  [DONE: 22 new e2e checks, 78 total]
- Buttons, paste extraction with notice, clipboard fallback, disabled Generate with reason, copy text.
- e2e: no `generateUrl` configured; copy kit (clipboard permission granted, then denied); paste a fenced
  reply; paste a broken reply, copy the fix request; check the stage colour and download still work.
## Task 15: Docs  [DONE]
- README "Use without a model key", SUBMISSION and DEMO_SCRIPT branch O updated, KIRO_USAGE Phase 12.
