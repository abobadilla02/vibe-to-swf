# scene-pipeline — Design

**Version:** 0.1.0
**Status:** Draft

---

## Overview

`packages/scene` transforms a validated Scene Spec JSON into a complete SWF
binary by running a sequence of pure, deterministic lowering passes.

Entry point: `compile(sceneSpec, options) → CompileResult`.

---

## Pipeline

```
SceneSpec (validated JSON)
    │
    ▼  Pass 1: validate()
    │  → Diagnostic[] on schema violations
    │
    ▼  Pass 2: expand()
    │  → InstanceSpec[][] [frame][element] — float-space, in points
    │
    ▼  Pass 3: buildShapeLibrary()
    │  → ShapeLibrary { shapes: Map<shapeKey, ShapeEntry> }
    │
    ▼  Pass 4: buildIR()
    │  → IR { layers: LayerIR[] }  (float-space, per-frame PlaceObject2 data)
    │
    ▼  Pass 5: quantize() — ONCE, here only
    │  → IR with all coordinates in twips (integer)
    │
    ▼  Pass 6: assemble()
    │  → SwfMovie
    │
    ▼  writeSWF() from @vts/swf-core
    │
    ▼  CompileResult { swfBytes, diagnostics, manifest, hash }
```

---

## TypeScript Types

### Scene Spec (public API, JSON-serialisable)

```typescript
export interface SceneSpec {
  version: '1.0';
  seed: number;
  canvas: { width: number; height: number }; // in points
  frameRate: number;
  frameCount: number;
  layers: LayerSpec[];
}

export type GeneratorType = 'grid' | 'particle-stream' | 'wave' | 'scatter';

export interface AnimateSpec {
  property: 'opacity' | 'scaleX' | 'scaleY' | 'translateX' | 'translateY';
  from: number;
  to: number;
  easing: 'linear' | 'easeIn' | 'easeOut' | 'easeInOut' | 'pulse';
  cycle?: boolean;
}

export interface GridParams {
  cols: number;
  rows: number;
  spacingX: number;
  spacingY: number;
  offsetX?: number;
  offsetY?: number;
  animate?: AnimateSpec;
}

export interface ParticleStreamParams {
  count: number;
  originX: number;
  originY: number;
  spread: number;
  speedY: number;
  speedX?: number;
  stagger?: number;
}

export interface WaveParams {
  count: number;
  axis: 'x' | 'y';
  amplitude: number;
  frequency: number;
  speed: number;
  baseY: number;
  spacingX: number;
}

export interface ScatterParams {
  count: number;
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  animate?: AnimateSpec;
}

export type GeneratorParams =
  | GridParams
  | ParticleStreamParams
  | WaveParams
  | ScatterParams;

export interface ShapeSpec {
  type: 'rect';
  width: number;   // points
  height: number;  // points
  fill: string;    // hex "#RRGGBB" or "#RRGGBBAA"
}

export interface LayerSpec {
  id: string;
  generator: GeneratorType;
  params: GeneratorParams;
  shape: ShapeSpec;
}
```

### Internal IR types (not exported)

```typescript
// One element at one frame — float-space coordinates in points
interface InstanceSpec {
  x: number;        // top-left X in points
  y: number;        // top-left Y in points
  scaleX: number;   // 1.0 = no scale
  scaleY: number;
  alpha: number;    // 0–1
}

// All instances for one layer across all frames: instances[frame][elementIndex]
type LayerFrames = InstanceSpec[][];

interface ShapeEntry {
  characterId: number;
  widthPt: number;
  heightPt: number;
  fillRgba: { r: number; g: number; b: number; a: number };
}

interface ShapeLibrary {
  entries: Map<string, ShapeEntry>; // key = shapeKey(shape)
  nextId: number;
}

interface LayerIR {
  layerSpec: LayerSpec;
  shapeEntry: ShapeEntry;
  spriteId: number;
  depthInMain: number;        // depth this sprite is placed at in the main timeline
  frames: LayerFrames;        // float-space, pre-quantize
}
```

### Public output types

```typescript
export interface Manifest {
  frameCount: number;
  frameRate: number;
  canvasWidthPt: number;
  canvasHeightPt: number;
  characterCount: number;
  layerCount: number;
  byteSize: number;
}

export interface CompileOptions {
  format: 'fws' | 'cws';
}

export interface CompileResult {
  swfBytes: Uint8Array | null;
  diagnostics: Diagnostic[];
  manifest: Manifest;
  hash: string | null;
}
```

---

## Easing Functions

```typescript
// t ∈ [0,1] → [0,1]
const easings = {
  linear:    (t: number) => t,
  easeIn:    (t: number) => t * t,
  easeOut:   (t: number) => t * (2 - t),
  easeInOut: (t: number) => t < 0.5 ? 2*t*t : -1+(4-2*t)*t,
  pulse:     (t: number) => Math.sin(Math.PI * t),
};
```

---

## Character ID / Depth Assignment

```
ID 1..N:     DefineShape for each unique shape
ID N+1..M:   DefineSprite for each layer

Main timeline depths:
  layer[0] → depth 1
  layer[1] → depth 2
  ...

Sprite inner timeline depths:
  element[0] → depth 1
  element[1] → depth 2
  ...
```

---

## File Layout

```
packages/scene/
├── src/
│   ├── schema/
│   │   ├── scene-spec.schema.json   # AJV JSON Schema
│   │   └── types.ts                 # TypeScript types matching schema
│   ├── generators/
│   │   ├── grid.ts
│   │   ├── particle-stream.ts
│   │   ├── wave.ts
│   │   └── scatter.ts
│   ├── passes/
│   │   ├── validate.ts              # AJV schema validation → Diagnostic[]
│   │   ├── expand.ts                # generators → LayerFrames[]
│   │   ├── shape-library.ts         # deduplication → ShapeLibrary
│   │   ├── build-ir.ts              # LayerIR[] construction
│   │   ├── quantize.ts              # float points → integer twips
│   │   └── assemble.ts              # IR → SwfMovie
│   ├── easing.ts
│   ├── color.ts                     # parse hex fill strings
│   └── index.ts                     # export compile()
├── test/
│   ├── generators.test.ts
│   ├── passes.test.ts
│   ├── compile.test.ts
│   └── properties.test.ts
├── package.json
└── tsconfig.json
```

---

## Dependency Notes

```json
{
  "dependencies": {
    "@vts/swf-core": "*",
    "ajv": "8.17.1"
  },
  "devDependencies": {
    "@vts/swf-oracle": "*",
    "fast-check": "4.10.2",
    "typescript": "7.0.2",
    "vitest": "5.0.5"
  }
}
```
