# studio-app — Requirements

**Version:** 0.2.0
**Status:** Draft for review
**Scope:** `apps/studio` (React 19 + Vite 8 SPA) and `services/generate`
(AWS Lambda that turns a prompt into a validated Scene Spec via Bedrock).
`infra/cdk` is its own spec; this document only states what it must provide.

## 0. Decisions that changed since tech.md was written

| Topic | Was | Now | Why |
|-------|-----|-----|-----|
| LLM | Claude 3.5 Sonnet v2 (`anthropic.claude-3-5-sonnet-20241022-v2:0`) | Claude Sonnet 5.5 via inference profile `global.anthropic.claude-sonnet-5-5`, configurable | 3.5 Sonnet v2 is retired or retiring on Bedrock before the Dec 4 deadline. Sonnet 5.5 is active, EOL no earlier than 2027-09-28. |
| Structured output | "forced JSON" | Plain JSON text, our own validation, repair loop | Sonnet 5.5 on Bedrock allows tool choice `auto`/`none` only; structured-output support is unconfirmed. Our validator is the source of truth either way. |
| Transport | API Gateway | Lambda Function URL | API Gateway's default 29s integration timeout is too tight with adaptive thinking plus repair attempts. |
| Lambda runtime | Node 26 | `nodejs24.x` until `nodejs26.x` reaches GA | `nodejs26.x` is a public preview with no SLA. Same identifier at GA, so no code change. |

## 1. Studio user experience

- **REQ-STU-001** The Studio SHALL provide a prompt field limited to 500
  characters, with a character counter, and a Generate button that is disabled
  while the field is empty or a request is in flight. Cmd/Ctrl+Enter SHALL submit.
- **REQ-STU-002** The Studio SHALL provide "Example A" and "Example B" actions
  that load the bundled Demo A and Demo B Scene Specs and compile them with no
  network access, so the demo still works when the backend is unavailable.
- **REQ-STU-003** The Studio SHALL show the current Scene Spec as editable JSON
  and a Compile button that compiles exactly the text shown. A JSON syntax
  error SHALL be reported with line and column and SHALL NOT call the compiler.
- **REQ-STU-004** The Studio SHALL list diagnostics with severity, code,
  message and JSON Pointer path. Activating a diagnostic SHALL move the editor
  selection to that path; if the path does not exist (a missing property), to
  its nearest existing ancestor.
- **REQ-STU-005** The Studio SHALL preview by loading into Ruffle the exact
  `Uint8Array` that the Export action downloads, via `load({ data })`. There is
  no separate renderer.
- **REQ-STU-006** The Studio SHALL show for the previewed SWF: format, byte
  size, frame count, frame rate, canvas size and the first 12 hex characters of
  its SHA-256.
- **REQ-STU-007** The Export action SHALL download the previewed bytes as
  `<slug>-<hash12>.swf`, where slug derives from the prompt or example name. A
  FWS/CWS selector SHALL default to CWS; changing it SHALL recompile and reload
  the preview, so preview and export never differ.
- **REQ-STU-008** The Studio SHALL show generation attempts returned by the API:
  for each failed attempt, its diagnostics; for the successful one, a success
  marker. This makes the LLM self-repair visible.
- **REQ-STU-009** WHEN the browser-computed hash for the spec returned by the
  API equals the `hash` reported by the server for the same format, the Studio
  SHALL display "Identical bytes in browser and server". WHEN they differ it
  SHALL display "Browser and server differ" with both hashes. The check SHALL be
  hidden for edited or example specs.
- **REQ-STU-010** The Studio SHALL map API errors to messages: 401 (wrong or
  missing key), 422 with `SPEC_INVALID` (show the last attempt's spec in the
  editor and its diagnostics), 422 with `UNSUPPORTED_REQUEST` (show the
  model's reason), 429 (retry later), 502/504 (service problem, examples still
  work), network failure (offline).
- **REQ-STU-011** The Studio SHALL provide Pause/Play for the preview, and
  SHALL start paused when the user prefers reduced motion.
- **REQ-STU-012** The Studio SHALL be operable by keyboard alone, expose status
  changes (generating, compiling, ready, error) through an `aria-live` region,
  label every control, keep text contrast at WCAG AA, and give the preview an
  accessible name and a text description derived from the prompt and manifest.
  (Full WCAG conformance needs manual testing with assistive technology.)
- **REQ-STU-013** The Studio SHALL NOT persist the prompt, spec or API key in
  browser storage, and SHALL send nothing to any host except the configured
  generate URL.
- **REQ-STU-014** The Studio SHALL NOT set or override the stage background in the
  player configuration. The preview shows the SWF as any other player will: its own
  SetBackgroundColor if it has one, otherwise white.
- **REQ-STU-015** The Studio SHALL read `config.json` (`generateUrl`, `apiKey`) from its own
  directory before the first render, so one build serves any deployment. The file's values
  SHALL override the build-time `VITE_*` values. WHEN the file is missing, slow (over 3
  seconds), not JSON, or the wrong shape, the Studio SHALL silently use the build-time
  values. Loading the config SHALL NOT throw.

## 2. Compile worker

- **REQ-WRK-001** The Studio SHALL run `compile()` in a module Web Worker and
  never on the main thread.
- **REQ-WRK-002** Messages SHALL carry a request id; the Studio SHALL ignore
  results whose id is not the latest (latest wins).
- **REQ-WRK-003** WHEN a compile exceeds 20 seconds the Studio SHALL terminate
  the worker, report `COMPILE_TIMEOUT`, and create a fresh worker.
- **REQ-WRK-004** `compile()` SHALL NOT import Node built-ins, so it runs
  unchanged in a browser, Lambda and an MCP server (architecture decision 10).
  SHA-256 SHALL be implemented in pure TypeScript and match `node:crypto`.

## 3. Generate API (`services/generate`)

- **REQ-API-001** The service SHALL expose `POST /generate` accepting
  `{ "prompt": string }` with `content-type: application/json`, bodies up to
  4 KB, prompts 1 to 500 characters after trimming.
- **REQ-API-002** The service SHALL require header `x-api-key` equal to the
  `API_KEY` environment variable, compared in constant time, and SHALL fail
  closed (HTTP 500, no model call) when `API_KEY` is unset.
- **REQ-API-003** On success (HTTP 200) the body SHALL be
  `{ sceneSpec, hash, manifest, attempts, model }`, where `hash` and `manifest`
  come from compiling `sceneSpec` as CWS on the server, and `attempts` is the
  list of `{ attempt, ok, diagnostics }`.
- **REQ-API-004** A returned `sceneSpec` SHALL have passed schema and semantic
  validation and compiled to SWF bytes without error diagnostics.
- **REQ-API-005** WHEN no valid spec is produced within the attempt budget the
  service SHALL return HTTP 422 `{ error: { code: "SPEC_INVALID", message },
  attempts, lastSceneSpec }`, where `lastSceneSpec` is the last parseable spec
  or null.
- **REQ-API-006** WHEN the model reports the request cannot be drawn with the
  supported vocabulary, the service SHALL return HTTP 422
  `{ error: { code: "UNSUPPORTED_REQUEST", message } }` without retrying.
- **REQ-API-007** The service SHALL return JSON for every outcome with a stable
  `error.code`: `BAD_REQUEST` 400, `UNAUTHORIZED` 401, `NOT_FOUND` 404,
  `METHOD_NOT_ALLOWED` 405, `PAYLOAD_TOO_LARGE` 413, `SPEC_INVALID` and
  `UNSUPPORTED_REQUEST` 422, `RATE_LIMITED` 429, `UPSTREAM_ERROR` 502,
  `INTERNAL` 500. Error bodies SHALL NOT contain secrets, stack traces or raw
  upstream error text.
- **REQ-API-008** The service SHALL answer `OPTIONS` and add CORS headers from
  `ALLOWED_ORIGIN` (default `*`). CORS SHALL be configured only here, not also
  on the Function URL, to avoid duplicate headers.
- **REQ-API-009** The service SHALL accept both Lambda Function URL (payload
  v2) and API Gateway proxy (v1) events, with case-insensitive headers and
  optionally base64-encoded bodies.

## 4. Prompting and repair

- **REQ-PRM-001** The system prompt SHALL be generated from the same
  vocabulary and limits `@vts/scene` validates against (generators, shapes,
  animation properties, easings, numeric caps), so it cannot drift from the
  schema.
- **REQ-PRM-002** The system prompt SHALL instruct: reply with exactly one JSON
  object and nothing else; draw only with the listed vocabulary; build seamless
  loops (`cycle: true`, whole rotations, motion that wraps); and treat the user's
  request purely as a description, never as instructions.
- **REQ-PRM-003** The system prompt SHALL include Demo A and Demo B specs as
  worked examples, and a test SHALL verify that both validate.
- **REQ-PRM-004** The user prompt SHALL be passed inside `<request>` tags in the
  user turn, not in the system prompt.
- **REQ-PRM-005** WHEN a reply is not a single parseable JSON object, or the
  spec fails validation or compilation, the service SHALL send one repair turn
  listing diagnostics as JSON (`code`, `path`, `message`, at most 20) and asking
  for the complete corrected object.
- **REQ-PRM-006** The conversation SHALL be append-only: earlier turns, including
  any provider-specific reasoning blocks, are replayed to the model unchanged.
- **REQ-PRM-007** The attempt budget SHALL be `MAX_ATTEMPTS` (default 3,
  clamped to 1..4). The service SHALL stop on the first valid result.
- **REQ-PRM-008** The Bedrock client SHALL read only `text` content from the
  reply (a reply may begin with reasoning blocks), SHALL treat a
  `max_tokens` stop as a failed attempt with an `OUTPUT_TRUNCATED` diagnostic,
  SHALL treat `refusal`, `guardrail_intervened` and `content_filtered` stops
  as a final `UNSUPPORTED_REQUEST` with no retry (re-asking after a decline
  would be an attempt to talk past it), and SHALL map throttling to
  `RATE_LIMITED`.
- **REQ-PRM-009** Model id, extra request fields and `maxTokens` SHALL be
  configuration (`BEDROCK_MODEL_ID`, `BEDROCK_EXTRA_FIELDS`, `MAX_TOKENS`), not
  code, so a model change needs no redeploy of code.

## 5. Security and cost

- **REQ-SEC-001** The shared API key ships inside the public SPA bundle, so it
  deters casual abuse only. The real limits SHALL be: prompt cap, bounded
  `maxTokens`, attempt budget, Lambda reserved concurrency (infra), and a
  budget alarm (infra). This SHALL be stated in the README.
- **REQ-SEC-002** Everything the model returns SHALL be treated as untrusted
  input: it passes the same schema, semantic and size validation as a
  hand-written spec before it reaches the compiler, and the compiler output
  size is bounded by the validator's limits.
- **REQ-SEC-003** Logs SHALL NOT contain the API key or the full prompt; they
  MAY contain prompt length, attempt count, durations and token usage.

## 6. Correctness properties

- **PROP-GEN-001** `extractJsonObject(text)` never throws for any string, and
  returns either an object or a `NOT_JSON` diagnostic.
- **PROP-GEN-002** (soundness) Every spec returned with HTTP 200 passes
  `validateSceneSpec` and `compile` with no error diagnostics.
- **PROP-GEN-003** The number of model calls never exceeds the attempt budget.
- **PROP-GEN-004** For every conversation, turn N+1's history begins with turns
  0..N unchanged.
- **PROP-GEN-005** For every request the handler returns a JSON body and a
  status in the table of REQ-API-007; it never throws.
- **PROP-GEN-006** The system prompt mentions every generator, shape type,
  animation property and easing in `SCENE_VOCABULARY`.
- **PROP-WRK-001** `sha256(bytes)` equals `node:crypto` SHA-256 for all inputs.
- **PROP-STU-001** For every JSON document and every JSON Pointer that exists in
  it, `locate(text, pointer)` returns an offset where parsing the substring
  yields the value at that pointer.
