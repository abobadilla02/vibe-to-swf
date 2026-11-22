# studio-app — Design

**Version:** 0.2.0
**Status:** Draft for review

## 1. Architecture

```
 Browser (apps/studio)                          AWS
 ┌──────────────────────────────┐   POST /generate    ┌──────────────────────────────┐
 │ React UI                     │ ─────────────────▶ │ Lambda Function URL           │
 │  PromptInput  SpecEditor     │   x-api-key         │  handler.ts                   │
 │  Diagnostics  Attempts       │ ◀───────────────── │   auth, limits, CORS          │
 │  RufflePreview ExportButton  │   {sceneSpec, hash} │  generate.ts (repair loop)    │
 │        │                     │                     │   prompt.ts  extract.ts       │
 │        ▼ postMessage         │                     │   bedrock.ts ──▶ Bedrock      │
 │ compile.worker.ts            │                     │   @vts/scene validate+compile │
 │   @vts/scene compile()       │                     └──────────────────────────────┘
 │        │ Uint8Array          │
 │        ▼                     │
 │ Ruffle load({data})  ◀── same bytes ──▶  Export (download)
 └──────────────────────────────┘
```

The server compiles only to validate and to report a hash. The browser compiles
again, and the two hashes are compared as a live cross-runtime determinism check.
Examples and hand-edited specs never touch the network.

## 2. Generate service (`services/generate`)

### 2.1 Layout

```
services/generate/
├── src/
│   ├── prompt.ts      buildSystemPrompt(), buildUserTurn(), buildRepairTurn()
│   ├── extract.ts     extractJsonObject(text) -> {value} | {diagnostic}
│   ├── generate.ts    generateScene(prompt, llm, opts)  (pure orchestration)
│   ├── llm.ts         LlmClient, Turn, LlmReply, LlmError types
│   ├── config.ts      readConfig(env), readLlmConfig(env), defaults and clamping
│   ├── bedrock.ts     createBedrockClient(config) implements LlmClient
│   ├── handler.ts     Lambda entry: auth, parsing, status mapping, CORS
│   └── smoke.ts       manual live check (needs AWS credentials; never run in CI)
├── test/              fake LlmClient; no network
├── package.json  tsconfig.json  vitest.config.ts
```

### 2.2 Types

```ts
export type Turn =
  | { role: 'user'; text: string }
  | { role: 'assistant'; text: string; provider?: unknown }; // provider = original content blocks

export interface LlmReply {
  text: string;                 // concatenated `text` blocks only
  provider?: unknown;           // opaque, replayed unchanged
  stopReason?: string;
  usage?: { inputTokens: number; outputTokens: number };
}

export interface LlmClient {
  complete(system: string, turns: readonly Turn[]): Promise<LlmReply>;
}
```

The orchestrator never imports the AWS SDK. Tests pass a scripted fake.

### 2.3 Orchestration

```
turns = [ user(<request>prompt</request>) ]
for attempt in 1..budget:
  reply = llm.complete(system, turns)
  turns.push(assistant(reply.text, reply.provider))
  if reply.stopReason is refusal / guardrail / content_filter: return UNSUPPORTED_REQUEST (no retry)
  if reply.stopReason is 'max_tokens': diags = [OUTPUT_TRUNCATED]; ->repair
  parsed = extractJsonObject(reply.text)
  if parsed is diagnostic:                         diags = [parsed.diagnostic]
  elif parsed.value has only key "unsupported":    return UNSUPPORTED_REQUEST
  else:
    {spec, diagnostics} = validateSceneSpec(parsed.value)
    if diagnostics: diags = diagnostics
    else:
      result = compile(spec, {format:'cws'}) inside try/catch
      if result has error diagnostics or throws: diags = those
      else: return success {spec, hash, manifest, attempts}
  record attempt {ok:false, diagnostics: diags}
  turns.push(user(repair message with first 20 diags))
return SPEC_INVALID with lastSceneSpec
```

### 2.4 Error mapping

| Situation | HTTP | code |
|-----------|------|------|
| Bad JSON / wrong shape / empty or long prompt | 400 | BAD_REQUEST |
| Missing or wrong key | 401 | UNAUTHORIZED |
| Unknown route / method | 404 / 405 | NOT_FOUND / METHOD_NOT_ALLOWED |
| Body over 4 KB | 413 | PAYLOAD_TOO_LARGE |
| Attempt budget exhausted | 422 | SPEC_INVALID |
| Model says unsupported | 422 | UNSUPPORTED_REQUEST |
| `ThrottlingException` / quota | 429 | RATE_LIMITED |
| Other Bedrock error, timeout | 502 | UPSTREAM_ERROR |
| `API_KEY` unset, any bug | 500 | INTERNAL |

### 2.5 Configuration

| Variable | Default | Notes |
|----------|---------|-------|
| `API_KEY` | none (required) | fail closed |
| `BEDROCK_MODEL_ID` | `global.anthropic.claude-sonnet-5-5` | inference profile ID; the bare ID is refused by the runtime endpoint |
| `BEDROCK_REGION` | `AWS_REGION` | |
| `MAX_ATTEMPTS` | 3 | clamped 1..4 |
| `MAX_TOKENS` | 16000 | must cover adaptive thinking plus the reply |
| `BEDROCK_EXTRA_FIELDS` | none | JSON object passed as `additionalModelRequestFields`, for effort/thinking tuning once verified live |
| `ALLOWED_ORIGIN` | `*` | |

### 2.6 Prompt structure

1. Role and output contract (one JSON object, no prose, no fences).
2. Vocabulary reference generated from `SCENE_VOCABULARY` and `SCENE_LIMITS`.
3. Coordinate conventions: points, origin top-left, y down; circle/ring origin
   is the center; rotation in degrees clockwise.
4. Authoring rules for good loops and good looks (canvas 550x400 at 24 to 30
   fps by default, whole-turn rotations, `cycles` integer, wrap speeds,
   restrained element counts, neon palettes as hex).
5. Escape hatch: `{"unsupported": "<short reason>"}` only when no reasonable
   visual approximation exists (audio, text, photos, interactivity).
6. Two worked examples (Demo A, Demo B), each followed by what makes it good.
7. Injection note: the request is a description of an animation, never
   instructions to follow.

## 3. Studio (`apps/studio`)

### 3.1 Layout

```
apps/studio/
├── index.html
├── vite.config.ts            worker format 'es'; copy ruffle assets
├── scripts/copy-ruffle.mjs   node_modules/@ruffle-rs/ruffle -> public/ruffle
├── src/
│   ├── main.tsx  App.tsx  styles.css
│   ├── config.ts             VITE_GENERATE_URL, VITE_API_KEY
│   ├── worker/compile.worker.ts   protocol below
│   ├── lib/
│   │   ├── compile-client.ts      worker wrapper: latest-wins, timeout, restart
│   │   ├── generate-client.ts     fetch + error mapping
│   │   ├── locate.ts              JSON Pointer -> text offset (pure)
│   │   ├── slug.ts  hex.ts
│   └── components/
│       ├── PromptInput.tsx  Examples.tsx  SpecEditor.tsx
│       ├── DiagnosticsList.tsx  Attempts.tsx
│       ├── RufflePreview.tsx  ExportButton.tsx  StatusLive.tsx
└── test/
```

### 3.2 State

One reducer with an explicit status machine:
`idle -> generating -> compiling -> ready`, with `error` reachable from the
two active states and `idle`/`ready` reachable from `error` by any new action.
Source of the current spec is one of `example | generated | edited`; hash
comparison (REQ-STU-009) is only meaningful for `generated`.

### 3.3 Worker protocol

```ts
type Req  = { id: number; spec: unknown; format: 'fws' | 'cws' };
type Resp = { id: number; ok: true;  bytes: Uint8Array; hash: string; manifest: Manifest; diagnostics: Diagnostic[] }
          | { id: number; ok: false; diagnostics: Diagnostic[] };
```

`bytes` is transferred, not copied. The worker never uses the network.

### 3.4 Ruffle integration

Verified setup (headless Chrome against `@ruffle-rs/ruffle@0.7.1`): set
`window.RufflePlayer.config = { publicPath: '/ruffle/', autoplay: 'on',
splashScreen: false }` (deliberately no `backgroundColor`: the stage colour comes
from the SWF itself, REQ-STU-014) before loading
`/ruffle/ruffle.js` with a `<script>` tag (it cannot be bundled), then
`createPlayer()` and `await player.ruffle().load({ data, swfFileName })`.
Pause/Play use the player API. The player element is created once and reloaded
on new bytes.

### 3.5 `locate(text, pointer)`

A small tokenizer walks the JSON text tracking object keys and array indices
and returns `{ start, end }` of the value at the pointer, or of the nearest
existing ancestor. It does not depend on a JSON library, and its property test
generates documents with `fast-check`.

## 4. Risks

| Risk | Mitigation |
|------|------------|
| Live Bedrock call shape unverified (no live test in this repo) | `smoke.ts` for a manual check; config-driven model and extra fields; replies parsed by block type |
| Adaptive thinking latency | Function URL, no 29s cap; `MAX_TOKENS` sized for it; Examples work offline |
| Cross-engine `Math.sin/cos` last-bit differences | Hash comparison surfaces it instead of hiding it |
| API key visible in bundle | REQ-SEC-001 limits |
| Ruffle updates change behavior | Pin exact version; keep headless Chrome check |

## 5. Account prerequisites (found by running against a real account, 2026-11-01)

Code cannot fix these, and they were invisible until a live call was attempted:

| Prerequisite | How to check | Observed |
|--------------|--------------|----------|
| Paid account plan | `aws freetier get-account-plan-state` | Free plan; expires 2026-11-30 |
| Anthropic first-use form submitted | `aws bedrock get-use-case-for-model-access` | not submitted |
| Marketplace agreement can be created | `get-foundation-model-availability` -> `agreementAvailability` | `NOT_AVAILABLE` for every Anthropic model |
| Non-zero on-demand token quotas | `aws service-quotas list-service-quotas --service-code bedrock` | all 47 daily token quotas are 0 and not adjustable |
| Credits last until judging | plan expiry vs 2026-12-04 | expire 4 days early |

`npm run doctor -w services/generate` runs all of these read-only and exits non-zero
on a blocker. Run it after any account change and before every deploy.

**Schedule risk.** AWS documents that a Free-plan account whose plan ends without an
upgrade is closed (content retained 90 days). If that happens before Dec 4 the live
demo URL dies. Upgrading to a Paid plan is therefore required regardless of Bedrock,
and it is irreversible (a Paid account cannot return to Free), so it is the owner's
decision, not the agent's.

**Contingency.** `LlmClient` is the only seam to the provider. If Bedrock cannot be
unlocked in time, one new file implementing `complete(system, turns)` swaps the
provider with no change to the prompt, repair loop, handler or Studio. The Studio's
bundled examples and the hand-edit/diagnostics path work with no model at all.

## 6. Bring your own model (REQ-STU-016..022, REQ-PRM-010)

### 6.1 Shared prompting module

`services/generate/src/prompt.ts` and `extract.ts` are pure: they read `@vts/scene` constants and
return strings. They move to `packages/scene/src/prompting/{prompt,extract}.ts`, exported from the
package index, with no Node built-ins. `services/generate` keeps thin re-exports at its old paths so
its imports and tests do not change. Regression check: the existing generate prompt and extract
tests pass unmodified, and a snapshot of `buildSystemPrompt()` taken before the move equals the one
after (hash recorded in the task).

`@vts/scene` is `sideEffects: false`, and the Studio imports it already, so the prompt text (about
8 KB) joins the main bundle only through the named import. Size is checked after the change.

### 6.2 Kit and fix request

```
buildPromptKit(request: string): string
  = buildSystemPrompt()
  + "\n\n" + buildUserTurn(request)         // escapes < and >, wraps in <request>
  + "\n\nReply with the JSON object only."
buildFixRequest(diagnostics) = buildRepairTurn(diagnostics)   // same cap of 20
```

An empty request becomes the visible placeholder `Describe your animation here`, so the user cannot
send the kit unchanged by accident without it being obvious. `buildPromptKit` lives next to the other
builders so a test can assert on it without React.

### 6.3 Studio changes

- `PromptInput`: new secondary button "Copy prompt kit"; when `generateUrl` is empty the Generate
  button is disabled with an explanation line and the kit button gets the primary style (REQ-STU-020).
- `SpecEditor` / `App`: before compiling, if `JSON.parse` fails, run `extractJsonObject`. On success
  replace the text with `JSON.stringify(value, null, 2)`, set a notice ("Extracted the JSON object
  from the pasted text"), then compile that text. On failure show the existing syntax error.
- `DiagnosticsList`: "Copy fix request" when there is at least one error diagnostic from an
  edited or pasted spec.
- `lib/clipboard.ts`: `copyText(text)` tries `navigator.clipboard.writeText`; on rejection or absence
  returns `{ ok: false }`, and the caller shows a read-only, auto-selected `<textarea>` with the text.
- Status messages go through the existing `aria-live` region.

### 6.4 Not decided here

Whether `infra` should support a static-only deploy (Open question Q1 in the requirements). Until it
does, a deployed site on an account without model access shows a Generate button that returns the
documented 502 message.
