# Monorepo Structure — Vibe-to-SWF

## Directory Layout

```
vibe-to-swf/
├── package.json              # workspace root (private)
├── tsconfig.base.json        # shared TS compiler options
├── tsconfig.json             # project references aggregator
├── LICENSE                   # MIT
├── README.md
├── KIRO_USAGE.md             # hackathon write-up, updated each phase
├── .kiro/
│   ├── steering/             # product.md, tech.md, structure.md, swf-format-notes.md, hackathon-rules.md
│   ├── specs/
│   │   ├── swf-core/         # requirements.md, design.md, tasks.md
│   │   ├── scene-pipeline/   # requirements.md, design.md, tasks.md
│   │   ├── studio-app/       # requirements.md, design.md, tasks.md
│   │   ├── infra/            # requirements.md, design.md, tasks.md
│   │   └── mcp-server/       # requirements.md, design.md, tasks.md
│   └── hooks/                # agent automation hooks
├── packages/
│   ├── swf-core/             # SWF binary codecs + writer (zero runtime deps except pako)
│   │   ├── src/
│   │   │   ├── bits.ts           # MSB-first bit-stream reader/writer
│   │   │   ├── rng.ts            # mulberry32 seeded RNG
│   │   │   ├── records/          # RECT, MATRIX, CXFORM codecs
│   │   │   ├── tags/             # DefineShape, DefineSprite, PlaceObject2, ShowFrame, End
│   │   │   ├── writer.ts         # writeSWF() — assembles complete SWF buffer
│   │   │   └── index.ts
│   │   ├── test/
│   │   ├── package.json
│   │   ├── tsconfig.json
│   │   └── vitest.config.ts
│   ├── swf-oracle/           # Minimal in-tree SWF structural validator (devDep only)
│   │   ├── src/
│   │   │   └── index.ts          # parseSwfStructure()
│   │   ├── test/
│   │   ├── package.json
│   │   └── tsconfig.json
│   ├── scene/                # Scene Spec schema + generators + lowering passes
│   │   ├── src/
│   │   │   ├── schema/           # JSON Schema + TypeScript types
│   │   │   ├── generators/       # grid, particle-stream, wave, scatter
│   │   │   ├── passes/           # expand → bake tweens → quantize
│   │   │   └── index.ts          # compile(sceneSpec, options) pure function
│   │   ├── test/
│   │   ├── package.json
│   │   └── tsconfig.json
│   └── mcp-server/           # MCP tools: validate_scene, compile_scene, inspect_swf, diff_swf
│       ├── src/
│       ├── test/
│       ├── package.json
│       └── tsconfig.json
├── apps/
│   └── studio/               # React 19 + Vite 8 SPA
│       ├── src/
│       │   ├── components/
│       │   │   ├── PromptInput/
│       │   │   ├── SpecViewer/
│       │   │   ├── RufflePreview/
│       │   │   └── ExportButton/
│       │   ├── hooks/
│       │   └── main.tsx
│       ├── public/
│       │   └── ruffle/           # Ruffle selfhosted assets (.js + .wasm)
│       ├── package.json
│       ├── tsconfig.json
│       └── vite.config.ts
├── services/
│   └── generate/             # AWS Lambda: receives prompt, calls Bedrock, returns Scene Spec
│       ├── src/
│       │   └── handler.ts
│       └── package.json
└── infra/
    └── cdk/                  # CDK v2 stack: Lambda + API Gateway + S3
        ├── bin/
        ├── lib/
        └── package.json
```

## Package Naming

All internal packages use the `@vts/` npm scope:

| Directory              | Package name          |
|------------------------|-----------------------|
| packages/swf-core      | `@vts/swf-core`       |
| packages/swf-oracle    | `@vts/swf-oracle`     |
| packages/scene         | `@vts/scene`          |
| packages/mcp-server    | `@vts/mcp-server`     |
| apps/studio            | `@vts/studio`         |
| services/generate      | `@vts/generate`       |
| infra/cdk              | `@vts/infra`          |

## Dependency Graph (must remain acyclic)

```
swf-core  ←── swf-oracle (devDependency only, never runtime)
swf-core  ←── scene  ←── generate (Lambda)
                   ↑
               studio (React SPA — also depends on scene directly for in-browser compile)
               mcp-server ← depends on scene
```

- `swf-core` has no internal dependencies.
- `swf-oracle` depends on `swf-core` (devDep).
- `scene` depends on `swf-core`.
- `generate`, `studio`, and `mcp-server` depend on `scene` (transitively `swf-core`).
- `infra/cdk` has no internal package dependencies at build time.

## Key Files

| File | Purpose |
|------|---------|
| `KIRO_USAGE.md` | Hackathon write-up; updated after each phase |
| `packages/swf-core/src/writer.ts` | `writeSWF()` — single entry point for SWF byte assembly |
| `packages/scene/src/index.ts` | `compile()` — the pure pipeline function |
| `packages/swf-oracle/src/index.ts` | `parseSwfStructure()` — structural validator used in tests |
