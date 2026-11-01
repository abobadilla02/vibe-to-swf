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
repairable diagnostics (JSON Pointer paths, suggested fixes).

---

## Architecture

```
Prompt
  │
  ▼ [LLM — Claude 3.5 Sonnet via AWS Bedrock]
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

- **TypeScript 5.x** (strict, `exactOptionalPropertyTypes`, `noUncheckedIndexedAccess`)
- **Node.js 26 LTS** for all server-side code and Lambda
- **React 19 + Vite 8** for the Studio web app
- **AWS Bedrock** (Claude 3.5 Sonnet) for LLM calls
- **AWS CDK v2** for infrastructure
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
| `infra/cdk` | CDK v2 stack: Lambda + API Gateway + S3 |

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
