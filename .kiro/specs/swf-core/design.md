# swf-core — Design

**Version:** 0.1.0
**Status:** Draft
**Prerequisites:** requirements.md approved

---

## Overview

`packages/swf-core` is a zero-side-effect library that converts structured
movie descriptions into binary SWF byte buffers. It is the lowest layer of
the pipeline and has no knowledge of Scene Specs, generators, or LLM output.

It exposes one primary entry point: `writeSWF(movie, options) → WriteResult`.

---

## Component Diagram

```
  SwfMovie (caller-provided)
       │
       ▼
  ┌──────────────────────────────────────────────────────┐
  │  writer.ts — writeSWF()                              │
  │  ┌─────────────────┐   ┌────────────────────────┐    │
  │  │  ByteWriter     │   │  BitWriter             │    │
  │  │  (byte-aligned  │◄──│  (MSB-first bit-pack   │    │
  │  │   output buf)   │   │   flushes to ByteWriter)│    │
  │  └─────────────────┘   └────────────────────────┘    │
  │                                                      │
  │  ┌──────────────────────────────────────────────┐    │
  │  │  Tag encoders (one per tag type)             │    │
  │  │  encodeDefineShape  encodePlaceObject2       │    │
  │  │  encodeDefineSprite encodeShowFrame          │    │
  │  │  encodeEnd          encodeRect               │    │
  │  │  encodeMatrix       encodeCxFormWithAlpha    │    │
  │  └──────────────────────────────────────────────┘    │
  │                                                      │
  │  ┌──────────────────────────────────────────────┐    │
  │  │  Header assembly + FileLength patch          │    │
  │  │  + optional pako.deflate() for CWS           │    │
  │  └──────────────────────────────────────────────┘    │
  └──────────────────────────────────────────────────────┘
       │
       ▼
  WriteResult { bytes: Uint8Array | null, diagnostics: Diagnostic[] }
```

A symmetric decoder (`readSWF`) follows the same structure in reverse,
used exclusively by `packages/swf-oracle` and property tests.

---

## TypeScript Types

### Core value types

```typescript
// All coordinates in twips (1/20th of a point). Integer arithmetic only.
export type Twips = number; // integer

// RECT record
export interface Rect {
  xMin: Twips;
  xMax: Twips;
  yMin: Twips;
  yMax: Twips;
}

// MATRIX record (scale/rotate as floats; translate in twips)
export interface Matrix {
  scaleX?: number;       // float; omit for identity (1.0)
  scaleY?: number;       // float; omit for identity (1.0)
  rotateSkew0?: number;  // float; omit for identity (0.0)
  rotateSkew1?: number;  // float; omit for identity (0.0)
  translateX: Twips;     // required (may be 0)
  translateY: Twips;     // required (may be 0)
}

// RGBA color (used in fill styles and CXFORM add terms)
export interface Rgba {
  r: number; // 0–255
  g: number; // 0–255
  b: number; // 0–255
  a: number; // 0–255, 255 = fully opaque
}

// RGB color (used in LINESTYLE for DefineShape)
export interface Rgb {
  r: number; // 0–255
  g: number; // 0–255
  b: number; // 0–255
}
```

### Fill and line styles

```typescript
export type FillStyle =
  | { type: 0x00; color: Rgba }; // solid fill (extend for gradients/bitmaps later)

export interface LineStyle {
  width: Twips; // line width in twips
  color: Rgb;
}
```

### SHAPERECORD types

```typescript
export type StyleChangeRecord = {
  type: 'styleChange';
  moveTo?: { x: Twips; y: Twips };
  fillStyle0?: number; // 1-based index; 0 = none
  fillStyle1?: number; // 1-based index; 0 = none
  lineStyle?: number;  // 1-based index; 0 = none
  newStyles?: { fillStyles: FillStyle[]; lineStyles: LineStyle[] };
};

export type StraightEdgeRecord = {
  type: 'straightEdge';
  deltaX: Twips;
  deltaY: Twips;
};

export type CurvedEdgeRecord = {
  type: 'curvedEdge';
  controlDeltaX: Twips;
  controlDeltaY: Twips;
  anchorDeltaX: Twips;
  anchorDeltaY: Twips;
};

export type EndShapeRecord = { type: 'end' };

export type ShapeRecord =
  | StyleChangeRecord
  | StraightEdgeRecord
  | CurvedEdgeRecord
  | EndShapeRecord;
```

### Color transform

```typescript
export interface ColorTransform {
  multR?: number; // multiply term, signed; default 256 (1.0 in 8.8)
  multG?: number;
  multB?: number;
  multA?: number;
  addR?: number;  // add term, signed; default 0
  addG?: number;
  addB?: number;
  addA?: number;
}
```

### Tag union

```typescript
export type DefineShapeTag = {
  tagType: 2; // DefineShape
  shapeId: number; // UI16, 1-based
  shapeBounds: Rect;
  fillStyles: FillStyle[];
  lineStyles: LineStyle[];
  records: ShapeRecord[];
};

export type SpriteControlTag =
  | PlaceObject2Tag
  | RemoveObject2Tag
  | ShowFrameTag
  | EndTag;

export type DefineSpriteTag = {
  tagType: 39; // DefineSprite
  spriteId: number; // UI16
  frameCount: number; // UI16
  tags: SpriteControlTag[]; // control tags only; End is appended automatically
};

export type PlaceObject2Tag = {
  tagType: 26;
  isMove: boolean;
  depth: number; // UI16, 1-based
  characterId?: number; // UI16; required when isMove=false
  matrix?: Matrix;
  colorTransform?: ColorTransform;
  ratio?: number; // UI16
  name?: string;  // null-terminated in encoding
  clipDepth?: number; // UI16
};

export type ShowFrameTag = { tagType: 1 };
export type EndTag = { tagType: 0 };
export type RemoveObject2Tag = { tagType: 28; depth: number };

export type SwfTag =
  | DefineShapeTag
  | DefineSpriteTag
  | PlaceObject2Tag
  | RemoveObject2Tag
  | ShowFrameTag
  | EndTag;
```

### Movie, options, and result

```typescript
export interface SwfMovie {
  version: number;    // UI8, typically 6
  frameRate: number;  // fps, encoded as 8.8 fixed-point UI16
  frameSize: Rect;    // in twips
  frameCount: number; // UI16
  tags: SwfTag[];
}

export interface WriteOptions {
  format: 'fws' | 'cws';
}

export interface Diagnostic {
  severity: 'error' | 'warning';
  code: string;    // e.g. 'OPEN_PATH', 'DEFINITION_IN_SPRITE'
  message: string; // human-readable
  path: string;    // JSON Pointer e.g. "/tags/3/records/7"
}

export interface WriteResult {
  bytes: Uint8Array | null; // null if any error diagnostic is present
  diagnostics: Diagnostic[];
}
```

### Writer entry point

```typescript
export function writeSWF(movie: SwfMovie, options: WriteOptions): WriteResult;
```

---

## BitWriter Design

`BitWriter` is the single component that writes raw bytes. All other encoders
receive a `BitWriter` instance and call its methods.

```typescript
class BitWriter {
  private buf: number[] = [];   // accumulating bytes
  private pending = 0;          // current partial byte (bits packed MSB-first)
  private pendingBits = 0;      // how many bits are filled in `pending`

  /** Write nBits bits of value, MSB-first. */
  writeBits(value: number, nBits: number): void;

  /** Unsigned convenience alias. */
  writeUB(value: number, nBits: number): void;

  /** Signed two's-complement, nBits wide. */
  writeSB(value: number, nBits: number): void;

  /** Pad current byte with zero bits and flush to buf. No-op if already aligned. */
  alignByte(): void;

  writeUI8(v: number): void;
  writeUI16LE(v: number): void;
  writeUI32LE(v: number): void;
  writeSI32LE(v: number): void;
  writeBytes(bytes: Uint8Array | number[]): void;

  /** Returns the assembled buffer. Caller must call alignByte() first. */
  getBytes(): Uint8Array;

  /**
   * Overwrite a UI32LE at a previously written offset.
   * Used for FileLength and tag-length backpatching.
   */
  patchUI32LE(offset: number, value: number): void;
}
```

A symmetric `BitReader` class mirrors this for decoding.

```typescript
class BitReader {
  constructor(bytes: Uint8Array);

  readBits(nBits: number): number;        // unsigned
  readUB(nBits: number): number;          // unsigned alias
  readSB(nBits: number): number;          // signed two's-complement
  alignByte(): void;                      // discard remaining bits in current byte
  readUI8(): number;
  readUI16LE(): number;
  readUI32LE(): number;
  readSI32LE(): number;
  readBytes(n: number): Uint8Array;
  get offset(): number;                   // current byte offset
  get bitOffset(): number;                // current bit offset within current byte
}
```

---

## Tag Encoding Strategy

Each tag type is a pure function receiving a `BitWriter`:

```typescript
function encodeDefineShape(tag: DefineShapeTag, w: BitWriter): Diagnostic[];
function encodePlaceObject2(tag: PlaceObject2Tag, w: BitWriter): void;
function encodeDefineSprite(tag: DefineSpriteTag, w: BitWriter): Diagnostic[];
function encodeShowFrame(w: BitWriter): void;
function encodeEnd(w: BitWriter): void;
```

For tags requiring length backpatching (DefineShape, DefineSprite):
1. Write long-form tag header with length = 0 (placeholder).
2. Record the byte offset of the SI32 length field.
3. Record the byte offset of the start of the payload.
4. Write the payload.
5. Compute `payloadLength = currentOffset - payloadStartOffset`.
6. Call `w.patchUI32LE(lengthOffset, payloadLength)`.

---

## writeSWF Assembly Sequence

```
1.  Validate inputs → collect diagnostics.
    If any error diagnostic → return { bytes: null, diagnostics }.

2.  Create BitWriter w.

3.  Write magic: [0x46,0x57,0x53] (FWS) or [0x43,0x57,0x53] (CWS).

4.  Write version as UI8.

5.  Write FileLength placeholder: w.writeUI32LE(0). Record offset = 4.

6.  Encode movie.frameSize as RECT → w.alignByte().

7.  Write frameRate as UI16LE: Math.round(movie.frameRate * 256).

8.  Write frameCount as UI16LE.

9.  For each tag in movie.tags, dispatch to the correct encoder function.

10. If movie.tags last element is not EndTag, call encodeEnd(w).

11. w.alignByte().

12. const uncompressed = w.getBytes().

13. w.patchUI32LE(4, uncompressed.byteLength).
    (FileLength = total uncompressed byte count)

14. If format === 'fws':
      return { bytes: uncompressed, diagnostics }.

15. If format === 'cws':
      const header = uncompressed.slice(0, 8);        // 8-byte header, always plain
      const body   = uncompressed.slice(8);            // bytes 8+ to compress
      const compressed = deflate(body, { level: 9 }); // pako RFC 1950
      const out = new Uint8Array(8 + compressed.byteLength);
      out.set(header, 0);
      out.set(compressed, 8);
      // FileLength in `out` already encodes the UNCOMPRESSED length — correct.
      return { bytes: out, diagnostics }.
```

---

## Mulberry32 RNG

Exported from `packages/swf-core/src/rng.ts` for use by `packages/scene`:

```typescript
export function mulberry32(seed: number): () => number {
  let s = seed >>> 0;
  return function (): number {
    s = (s + 0x6D2B79F5) >>> 0;
    let z = s;
    z = (Math.imul(z ^ (z >>> 15), z | 1)) >>> 0;
    z = (z ^ (Math.imul(z ^ (z >>> 7), z | 61))) >>> 0;
    z = (z ^ (z >>> 14)) >>> 0;
    return z / 0x100000000;
  };
}
```

Properties: period 2^32, values in [0, 1), same seed → same sequence always.

---

## swf-oracle Design

`packages/swf-oracle` is an independent, minimal SWF reader used only in tests.
It does NOT share code with `swf-core` encoders — it is a separate implementation
to provide meaningful differential coverage.

```typescript
// packages/swf-oracle/src/index.ts

export interface SwfTagSummary {
  tagType: number;
  payloadLength: number;
  offset: number; // byte offset of tag header start in uncompressed stream
}

export interface SwfStructure {
  signature: 'FWS' | 'CWS';
  version: number;
  fileLengthField: number;         // value stored in the FileLength header field
  actualUncompressedLength: number; // measured from the actual buffer
  frameRateFixed: number;          // raw UI16 value (e.g. 0x1800 for 24fps)
  frameCount: number;
  tags: SwfTagSummary[];
}

export interface OracleResult {
  ok: boolean;
  structure?: SwfStructure;
  errors: string[];
}

export function parseSwfStructure(bytes: Uint8Array): OracleResult;
```

### Oracle algorithm:

1. Check `bytes[0..3]` for magic + version. Record signature.
2. Read FileLength at offset 4 as LE UI32.
3. If CWS: decompress `bytes.slice(8)` using Node.js `zlib.inflateSync`.
   Reconstruct `[header (8 bytes)] + [decompressed body]` as working buffer.
   Verify decompressed total length equals FileLength.
4. If FWS: working buffer is `bytes` directly. Verify `bytes.byteLength === FileLength`.
5. Read frameSize RECT (skip to next byte boundary after it).
6. Read frameRate UI16LE and frameCount UI16LE.
7. Iterate tag stream from current offset:
   a. Read UI16LE. tagType = v >> 6. shortLen = v & 0x3F.
   b. If shortLen === 63: read SI32LE for payloadLength; else payloadLength = shortLen.
   c. Record SwfTagSummary.
   d. Verify offset + payloadLength <= workingBuffer.byteLength.
   e. Advance offset by payloadLength.
   f. If tagType === 0 (End): stop.
8. Return OracleResult.

---

## File Layout

```
packages/swf-core/
├── src/
│   ├── bits.ts              # BitWriter, BitReader, minSignedBits, minUnsignedBits
│   ├── rng.ts               # mulberry32
│   ├── records/
│   │   ├── rect.ts          # encodeRect, decodeRect
│   │   ├── matrix.ts        # encodeMatrix, decodeMatrix
│   │   └── cxform.ts        # encodeCxFormWithAlpha, decodeCxFormWithAlpha
│   ├── tags/
│   │   ├── define-shape.ts  # encodeDefineShape, decodeDefineShape
│   │   ├── define-sprite.ts # encodeDefineSprite, decodeDefineSprite
│   │   ├── place-object2.ts # encodePlaceObject2, decodePlaceObject2
│   │   └── control.ts       # ShowFrame, End, RemoveObject2, tag header helpers
│   ├── writer.ts            # writeSWF()
│   └── index.ts             # public re-exports
├── test/
│   ├── bits.test.ts
│   ├── records.test.ts
│   ├── tags.test.ts
│   ├── writer.test.ts       # golden + FileLength + CWS + integration tests
│   └── properties.test.ts   # fast-check property tests
├── package.json
├── tsconfig.json
└── vitest.config.ts

packages/swf-oracle/
├── src/
│   └── index.ts             # parseSwfStructure()
├── test/
│   └── oracle.test.ts
├── package.json
└── tsconfig.json
```

---

## Dependency Notes

### packages/swf-core/package.json
```json
{
  "name": "@vts/swf-core",
  "version": "0.1.0",
  "type": "module",
  "exports": { ".": "./dist/index.js" },
  "dependencies": {
    "pako": "3.0.3"
  },
  "devDependencies": {
    "@types/pako": "3.0.0",
    "fast-check": "4.1.1",
    "typescript": "5.8.3",
    "vitest": "3.1.4"
  }
}
```

Note: pin exact versions. Update version numbers to latest available when scaffolding.

### packages/swf-oracle/package.json
```json
{
  "name": "@vts/swf-oracle",
  "version": "0.1.0",
  "type": "module",
  "exports": { ".": "./dist/index.js" },
  "dependencies": {
    "@vts/swf-core": "*"
  }
}
```

`swf-oracle` uses Node.js built-in `zlib` for CWS decompression (dev/test only,
never runs in browser). No external dependencies needed.
