# Vibe-to-SWF

> Flash authoring, resurrected.

A compiler that turns a natural-language prompt into a binary-valid, deployable
SWF file — built from scratch with no Flash tooling.

Ruffle revived Flash *playback*. We revive Flash *authoring*, with AI.

**Live demo: https://vibe-to-swf.vercel.app**: runs entirely in your browser. Load an example, edit
the Scene Spec, or use **Copy prompt kit** with any AI assistant and paste its reply back
(see [Use it without a model key](#use-it-without-a-model-key)). Export downloads the SWF file.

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

All code in this repository was written for the contest, starting with the first commit on
Nov 1, 2026, using Kiro (IDE). No pre-existing project code was reused; the open-source libraries it
depends on are listed under [Third-party code](#third-party-code).

See [KIRO_USAGE.md](./KIRO_USAGE.md) for how Kiro features (specs, steering,
hooks, MCP) were used throughout development.

---

## License

MIT — see [LICENSE](./LICENSE).

## Third-party code

Everything under `packages/`, `apps/`, `services/` and `infra/` was written for this project,
including the SWF writer, the independent SWF validator, the SHA-256 used in the browser, and the
seeded random generator (an implementation of the public Mulberry32 algorithm). It is built on these
open-source packages, installed from npm and not copied into the repository. Versions are pinned
exactly; licenses are as declared by each package.

| Package | Version | License | Used for |
|---|---|---|---|
| `@ruffle-rs/ruffle` | 0.7.1 | MIT OR Apache-2.0 | Playing the SWF preview in the Studio. Its files are copied from npm into the site at build time and served with the Studio. |
| `pako` | 3.0.3 | MIT AND Zlib | zlib compression for compressed (CWS) SWF files |
| `ajv` | 8.20.0 | MIT | Scene Spec schema validation |
| `react`, `react-dom` | 19.3.1 | MIT | Studio user interface |
| `@modelcontextprotocol/sdk` | 1.32.2 | MIT | MCP server protocol |
| `zod` | 4.6.7 | MIT | MCP tool input schemas |
| `@aws-sdk/client-bedrock-runtime` | 3.1165.0 | Apache-2.0 | Calling the model from the generate Lambda |
| `aws-cdk-lib`, `constructs` | 2.278.0, 10.8.1 | Apache-2.0 | Infrastructure definition (not deployed) |

Development only: `typescript` 7.0.2 (Apache-2.0), `vite` 8.3.7 (MIT), `@vitejs/plugin-react` 6.3.0 (MIT),
`vitest` 5.0.5 (MIT), `fast-check` 4.10.2 (MIT), `puppeteer-core` 25.17.0 (Apache-2.0), `esbuild`
0.28.2 (MIT), `aws-cdk` 2.1148.1 (Apache-2.0), and type definitions from `@types/*` (MIT).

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

## Live site (Vercel)

The live demo is a static deploy of the Studio. `vercel.json` sets the build (`npm ci`, then
`npm run build && npm run build -w apps/studio`), the output folder `apps/studio/dist`, and serves
Ruffle's `.wasm` files as `application/wasm`. With no `config.json`, the Studio runs in browser-only
mode: Generate is disabled and Copy prompt kit is the main action. Every push to `main` redeploys.

## Deploy the full stack on AWS (optional, owner steps)

This adds hosted prompt generation (Bedrock) behind the same Studio.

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
