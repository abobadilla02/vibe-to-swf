# Vibe-to-SWF

> Flash authoring, resurrected.

A compiler that turns a natural-language prompt into a binary-valid, deployable
SWF file — built from scratch with no Flash tooling.

Ruffle revived Flash *playback*. We revive Flash *authoring*, with AI.

---

## MVP Demo Targets

**A.** "A pulsing neon green digital rain over 60 frames" → plays in Ruffle, loops.

**B.** "Three concentric rings that rotate and pulse in different colors."

**C.** A deliberately invalid prompt or spec yields clear, machine-readable,
repairable diagnostics (JSON Pointer paths and repair messages).

---

## Architecture

```
Prompt
  │
  ▼ [LLM — Claude Sonnet 5.5 via AWS Bedrock, plain JSON + our own validation and repair loop]
Scene Spec (validated JSON, schema-enforced)
  │
  ▼ [deterministic expander]
Flat IR (frames + display-list operations)
  │
  ▼ [SWF writer — packages/swf-core]
SWF bytes
  │
  ▼ [Ruffle embed — apps/studio]
Plays in browser
```

The LLM never emits coordinates or SWF structures — only a high-level Scene Spec.
All geometry is deterministic, seeded-RNG-driven, and byte-reproducible.

---

## Stack

- **TypeScript 7** (strict, `exactOptionalPropertyTypes`, `noUncheckedIndexedAccess`)
- **Node.js 26 LTS** for all server-side code and Lambda
- **React 19 + Vite 8** for the Studio web app
- **AWS Bedrock** (Claude Sonnet 5.5 through an inference profile) for LLM calls
- **AWS CDK v2** for infrastructure (Lambda Function URL, S3 + CloudFront)
- **Ruffle** for SWF preview (loads raw bytes directly — no URL required)
- **Vitest 5 + fast-check 4** for property-based testing

---

## Packages

| Package | Description |
|---------|-------------|
| `packages/swf-core` | Binary SWF codecs + file writer (zero runtime deps except pako) |
| `packages/swf-oracle` | Minimal in-tree SWF structural validator (dev/test only) |
| `packages/scene` | Scene Spec schema, generators, lowering passes, `compile()` |
| `packages/mcp-server` | MCP tools: validate_scene, compile_scene, inspect_swf, diff_swf |
| `apps/studio` | React 19 SPA: prompt → preview → export |
| `services/generate` | AWS Lambda: prompt → Bedrock → Scene Spec JSON |
| `infra/cdk` | CDK v2 stack: Lambda Function URL + S3 + CloudFront + budget alerts |

---

## Getting Started

```bash
# Prerequisites: Node.js >= 26, npm >= 11
npm ci

# Build all packages
npm run build

# Run all tests
npm test
```

---

## Hackathon

Built for **Kiroween 2026** — category: **RESURRECTION**.

See [KIRO_USAGE.md](./KIRO_USAGE.md) for how Kiro features (specs, steering,
hooks, MCP) were used throughout development.

---

## License

MIT — see [LICENSE](./LICENSE).

---

## Run the Studio

```bash
npm ci
npm run build              # compile the libraries (the Studio imports their built output)
cp apps/studio/.env.example apps/studio/.env.local   # optional, see below
npm run dev -w apps/studio # http://localhost:5173
```

The two example buttons and the Scene Spec editor work with no backend at all: the
compiler runs in a browser Web Worker and the result plays in a self-hosted Ruffle.
To enable prompt generation, set `VITE_GENERATE_URL` (the Lambda Function URL ending
in `/generate`) and `VITE_API_KEY` in `apps/studio/.env.local`.

**About the API key.** In a deployed site it is served to every visitor in `config.json`
(locally, it comes from `VITE_API_KEY`), so anyone who opens the site can read it. It only
deters casual abuse. The real limits live on the server: a 500-character prompt cap, bounded
output tokens, a small repair-attempt budget, and a budget plus invocation alarm (see the
infra spec). Reserved concurrency is optional and off by default.

### Use it without a model key

Prompt generation needs a model (see the infra spec). Without one, any AI assistant can do that
step by copy and paste, and everything after it still runs in your browser:

1. Type your request in the prompt box and press **Copy prompt kit**. The kit is the same
   instruction text the server would send, built from the validator's own vocabulary, with two
   worked examples.
2. Paste it into an AI assistant and copy its reply.
3. Paste the reply into the **Scene Spec** box and press **Compile spec**. Prose or a code fence
   around the JSON is removed for you.
4. If there are problems, press **Copy fix request**, paste it back to the same assistant, and
   repeat. Nothing is sent from the page; copying uses your clipboard only.
5. Preview it, then download the SWF animation.

### Checks

```bash
npm run check                 # build, type-check sources and tests, run every unit test
npm run e2e -w apps/studio    # real Chrome: builds the Studio, runs the real generate
                              # handler with a scripted model, and drives every flow
npm run doctor -w services/generate   # read-only check of AWS Bedrock access
```

`e2e` needs Google Chrome (set `CHROME_PATH` if it is not in the default macOS
location). It never calls AWS.

---

## Deploy (owner steps)

The stack has been synthesized and tested but **never deployed**. These steps change your AWS
account, so they are yours to run:

1. Upgrade the account to a Paid plan and submit the Anthropic use-case form (Bedrock console).
2. `npm run doctor -w services/generate` until it reports no blockers.
3. `npx cdk bootstrap` (in `infra/cdk`) for the deploy region.
4. `npm run build && npm run build -w apps/studio`.
5. `ALERT_EMAIL=you@example.com npm run deploy -w infra/cdk` (runs the read-only preflight first;
   or pass `-c alertEmail=...`).
6. Confirm the SNS subscription email, or the budget and alarm alerts will not reach you.
7. Open the `SiteUrl` output, generate once, then try `npm run smoke -w services/generate -- "<prompt>"`.

`npm run preflight -w infra/cdk` and `npm run verify-bundle -w infra/cdk` (after a synth) are
read-only. The budget is account-wide. Destroying the stack removes the bucket and logs.

---

## MCP server (for Kiro and other MCP clients)

`packages/mcp-server` is a local stdio server with four read-only tools: `validate_scene`,
`compile_scene`, `inspect_swf` and `diff_swf`. It calls the same `@vts/scene` functions as the
Studio and the Lambda, and checks every compiled file with the independent oracle first.

```bash
npm run build
node packages/mcp-server/dist/bin.js   # speaks MCP on stdin/stdout
```

Register it in Kiro with a `vibe-to-swf` entry in `.kiro/settings/mcp.json` whose command is
`node` and whose args are `["packages/mcp-server/dist/bin.js"]`. It never calls AWS or a model.
