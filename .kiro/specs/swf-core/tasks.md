# swf-core — Implementation Tasks

**Version:** 0.1.0
**Status:** Draft
**Prerequisites:** requirements.md and design.md approved

These tasks follow a test-driven approach. Each task ends in working,
demoable functionality. Property tests are introduced in Task 1 and extended
throughout.

---

## Task 1: Package scaffold and BitWriter/BitReader

**Objective:** Stand up `packages/swf-core` and `packages/swf-oracle` with all
config files, and implement the foundational `BitWriter`/`BitReader` and
`minSignedBits`/`minUnsignedBits` utilities. These are the single lowest-level
primitive — everything else builds on them.

**Implementation guidance:**

- Create `packages/swf-core/package.json` with exact dependency versions:
  - Runtime: `"pako": "3.0.3"`
  - Dev: vitest (latest 3.x), fast-check (latest 4.x), @types/pako (latest), typescript (5.x)
  - `"type": "module"`, exports pointing to `./dist/index.js`
- Create `packages/swf-core/tsconfig.json`:
  - Extends `../../tsconfig.base.json`
  - `"composite": true`, `"outDir": "./dist"`, `"rootDir": "./src"`
  - Include `src/**/*.ts`
- Create `packages/swf-core/vitest.config.ts`:
  - `environment: 'node'`, `globals: false`
  - Include `test/**/*.test.ts`
- Implement `src/bits.ts`:
  - `export class BitWriter` with all methods from design.md
  - `export class BitReader` with symmetric read methods
  - `export function minSignedBits(values: number[]): number`
  - `export function minUnsignedBits(values: number[]): number`
- Create `packages/swf-oracle/package.json` and `tsconfig.json` (stub with workspace dep on `@vts/swf-core`)
- Create `packages/swf-oracle/src/index.ts` as a stub exporting `parseSwfStructure`

**Implementation notes for BitWriter.writeSB:**
```
// For a signed value `v` of width `nBits`:
// If v < 0, the two's-complement bit pattern is (v + 2^nBits).
// Then write the lower nBits of that value MSB-first.
const bits = ((v >>> 0) & ((1 << nBits) - 1));  // mask to nBits
this.writeBits(bits, nBits);
```

**Implementation notes for minSignedBits:**
```
// values = [] or all zero → return 0
// Otherwise:
//   maxAbs = Math.max(...values.map(v => Math.abs(v)))
//   if maxAbs === 0 → return 0
//   return Math.ceil(Math.log2(maxAbs + 1)) + 1
// Edge case: if any value equals exactly -(2^(n-1)), that value already fits
// in n bits, so the +1 in (maxAbs+1) is safe.
```

**Tests (test/bits.test.ts):**
- Writing zero bits produces an empty buffer.
- `writeBits(0b1011_0100, 8)` → `[0xB4]` (single byte: 1011 0100).
- `writeBits(0b101, 3)` then `writeBits(0b110, 3)` → bits `101 110` → after alignByte → `[0b10111000]` = `[0xB8]`.
- `alignByte()` after already-aligned state is a no-op (no extra zero byte).
- `writeSB(-1, 2)` → bits `11` (two's-complement -1 in 2 bits).
- `writeSB(-128, 8)` → `[0x80]`.
- `patchUI32LE(offset=4, value=0xDEAD)` overwrites bytes 4–7 correctly without disturbing bytes 0–3 or 8+.
- BitReader round-trips: for n in [1..16], for v in [0..2^n-1]: `readUB(n, writeBits(v,n)) === v`.
- `readSB` round-trips signed values.
- `minSignedBits([]) === 0`
- `minSignedBits([0]) === 0`
- `minSignedBits([1]) === 2` (need sign bit + 1 magnitude bit)
- `minSignedBits([-1]) === 1` (−1 fits in 1 bit: bit pattern `1`)
- `minSignedBits([-1, 1]) === 2`
- `minSignedBits([-128, 127]) === 8`
- `minSignedBits([-129]) === 9`
- `minUnsignedBits([0]) === 0`
- `minUnsignedBits([255]) === 8`
- `minUnsignedBits([256]) === 9`

**Property tests (test/properties.test.ts, numRuns: 1000):**
- PROP-BW-001: `∀ values: integer[] → let n = minSignedBits(values); ∀ v: readSB(writeSB(v,n),n) === v`
- PROP-BW-002: minimality check — n-1 bits cannot represent the max absolute value.

**Demo:** `npm test -w packages/swf-core` passes. The BitWriter produces
`[0xB4]` from writing the 8-bit value `0b10110100`.

---

## Task 2: RECT and MATRIX records + Mulberry32 RNG

**Objective:** Implement RECT and MATRIX encoding/decoding and the seeded RNG.
These are used by every subsequent tag.

**Implementation guidance:**

- Implement `src/rng.ts`: `export function mulberry32(seed: number): () => number`
  using the algorithm from design.md.
- Implement `src/records/rect.ts`:
  - `export function encodeRect(rect: Rect, w: BitWriter): void`
    1. Compute `nbits = minSignedBits([rect.xMin, rect.xMax, rect.yMin, rect.yMax])`
    2. `w.writeUB(nbits, 5)` — 5-bit Nbits field
    3. `w.writeSB(rect.xMin, nbits)`, same for xMax, yMin, yMax
    4. `w.alignByte()`
  - `export function decodeRect(r: BitReader): Rect`
    1. `const nbits = r.readUB(5)`
    2. If nbits === 0: `r.alignByte(); return {xMin:0,xMax:0,yMin:0,yMax:0}`
    3. Read four `r.readSB(nbits)` values, then `r.alignByte()`
- Implement `src/records/matrix.ts`:
  - `export function encodeMatrix(m: Matrix, w: BitWriter): void`
    - Determine `hasScale = m.scaleX !== undefined || m.scaleY !== undefined`
      (or if both are 1.0 exactly, omit per REQ-MTX-003)
    - `w.writeUB(hasScale ? 1 : 0, 1)`
    - If hasScale: compute scale fixed-point values (multiply by 65536, round),
      compute `nScaleBits = minSignedBits([scaleXFP, scaleYFP])`,
      `w.writeUB(nScaleBits, 5)`, write both signed values.
    - Same pattern for HasRotate / rotateSkew0 / rotateSkew1.
    - Compute `nTranslateBits = minSignedBits([m.translateX, m.translateY])`,
      `w.writeUB(nTranslateBits, 5)`, write both signed twip values.
    - `w.alignByte()`
  - `export function decodeMatrix(r: BitReader): Matrix` (symmetric)
- Implement `src/records/cxform.ts`:
  - `export function encodeCxFormWithAlpha(cx: ColorTransform, w: BitWriter): void`
  - `export function decodeCxFormWithAlpha(r: BitReader): ColorTransform`

**Tests (test/records.test.ts):**
- `encodeRect({xMin:0,xMax:0,yMin:0,yMax:0})` → `[0x00]` (Nbits=0, one byte).
- `decodeRect` of that same byte → `{xMin:0,xMax:0,yMin:0,yMax:0}`.
- Known-value RECT: `{xMin:-100,xMax:100,yMin:-100,yMax:100}`:
  - maxAbs=100, minSignedBits([−100,100,−100,100])=8, Nbits=8
  - First byte: `0b00001000` (Nbits=8 in 5 bits = `01000`, then first bit of -100)
  - Verify the exact byte sequence by hand computation.
- Identity MATRIX (`{translateX:0,translateY:0}`):
  - HasScale=0, HasRotate=0, NTranslateBits=0 → single byte `[0x00]` after alignByte.
- MATRIX with translation only (`{translateX:20,translateY:0}`):
  - HasScale=0, HasRotate=0, NTranslateBits=5 (to represent 20), TranslateX bits.
- Property PROP-RT-001: RECT round-trip, 1000 runs.
- Property PROP-RT-002: MATRIX round-trip, 1000 runs.
- RNG: `mulberry32(42)()` is deterministic; two generators with seed=0 produce identical sequences; 10,000 outputs are all in [0, 1).

**Demo:** `npm test -w packages/swf-core` passes including property tests.
The zero RECT encodes to `[0x00]`. The identity MATRIX encodes to `[0x00]`.

---

## Task 3: Tag headers and control tags (ShowFrame, End, RemoveObject2)

**Objective:** Implement tag header encoding/decoding and the three simplest
tags. These are the scaffolding all shapes and sprites need.

**Implementation guidance:**

- Implement `src/tags/control.ts`:
  - `export function encodeTagHeader(tagType: number, payloadLength: number, w: BitWriter): void`
    - If payloadLength <= 62 and tag does NOT require long form:
      `w.writeUI16LE((tagType << 6) | payloadLength)`
    - Else:
      `w.writeUI16LE((tagType << 6) | 0x3F); w.writeSI32LE(payloadLength)`
  - `export function encodeLongTagHeader(tagType: number, w: BitWriter): number`
    - Writes `(tagType << 6) | 0x3F` as UI16LE, then writes SI32LE = 0 as placeholder.
    - Returns the byte offset of the SI32 (i.e., `w.currentOffset - 4`).
  - `export function patchTagLength(w: BitWriter, lengthOffset: number, length: number): void`
    - Calls `w.patchUI32LE(lengthOffset, length)`.
  - `export function encodeShowFrame(w: BitWriter): void` → `w.writeUI16LE(0x0040)`
  - `export function encodeEnd(w: BitWriter): void` → `w.writeUI16LE(0x0000)`
  - `export function encodeRemoveObject2(depth: number, w: BitWriter): void`
    - Short tag header: type=28, length=2. Then `w.writeUI16LE(depth)`.
  - `export function decodeTagHeader(r: BitReader): { tagType: number; payloadLength: number }`

**Tests (test/tags.test.ts):**
- `encodeShowFrame` → buffer equals `[0x40, 0x00]` exactly.
- `encodeEnd` → buffer equals `[0x00, 0x00]` exactly.
- Short-form: tagType=1, length=0 → `[0x40, 0x00]` (matches ShowFrame — expected!).
- Long-form: tagType=2, length=100:
  - UI16LE = `(2 << 6) | 0x3F = 0x008F` → bytes `[0x8F, 0x00]`
  - SI32LE = 100 → bytes `[0x64, 0x00, 0x00, 0x00]`
  - Full: `[0x8F, 0x00, 0x64, 0x00, 0x00, 0x00]`
- `decodeTagHeader` round-trips both short and long form.
- Backpatch test: write long header placeholder, write 200 bytes, patch length,
  decode header → payloadLength === 200.
- PROP-RT-006 (partial): tag header encode/decode round-trips for all tag types 0–83,
  payload lengths 0, 62, 63, 1000.

**Demo:** `npm test -w packages/swf-core` passes. `encodeShowFrame` produces
exactly `[0x40, 0x00]`. `encodeEnd` produces exactly `[0x00, 0x00]`.

---

## Task 4: PlaceObject2 tag

**Objective:** Implement PlaceObject2 encoding/decoding with all optional fields.
Every animated frame uses this tag.

**Implementation guidance:**

- Implement `src/tags/place-object2.ts`:
  - `export function encodePlaceObject2(tag: PlaceObject2Tag, w: BitWriter): void`
    1. Compute 8 flag bits from which optional fields are present:
       ```
       const hasClipActions    = false; // not in v1
       const hasClipDepth      = tag.clipDepth !== undefined ? 1 : 0;
       const hasName           = tag.name !== undefined ? 1 : 0;
       const hasRatio          = tag.ratio !== undefined ? 1 : 0;
       const hasColorTransform = tag.colorTransform !== undefined ? 1 : 0;
       const hasMatrix         = tag.matrix !== undefined ? 1 : 0;
       const hasCharacter      = tag.characterId !== undefined ? 1 : 0;
       const isMove            = tag.isMove ? 1 : 0;
       ```
    2. Compute payload into a scratch BitWriter, then write the tag header + payload.
       OR use `encodeLongTagHeader` + `patchTagLength` approach (preferred for correctness).
    3. Write flag byte: `(hasClipActions<<7)|(hasClipDepth<<6)|(hasName<<5)|(hasRatio<<4)|(hasColorTransform<<3)|(hasMatrix<<2)|(hasCharacter<<1)|isMove`
    4. Write Depth as UI16LE.
    5. If HasCharacter: write characterId as UI16LE.
    6. If HasMatrix: call `encodeMatrix(tag.matrix, w)`.
    7. If HasColorTransform: call `encodeCxFormWithAlpha(tag.colorTransform, w)`.
    8. If HasRatio: write ratio as UI16LE.
    9. If HasName: write UTF-8 bytes of name, then `w.writeUI8(0)` (null terminator).
    10. If HasClipDepth: write clipDepth as UI16LE.
    - Tag type 26. Payload is 2 bytes (flags + depth) + optional fields.
    - Use short tag header when payload ≤ 62 bytes; long form otherwise.
  - `export function decodePlaceObject2(r: BitReader, payloadLength: number): PlaceObject2Tag`

**Tests (test/tags.test.ts, continued):**
- Minimal place-new (depth=1, characterId=1, no other fields):
  - flagByte = 0b00000010 (HasCharacter=1, IsMove=0)
  - Expected payload: `[0x02, 0x01, 0x00, 0x01, 0x00]`
    (flagByte=0x02, depth=1 LE, charId=1 LE)
  - With short tag header (type=26, length=5): `[(26<<6)|5, 0x00, 0x02, 0x01, 0x00, 0x01, 0x00]`
    = `[0x45, 0x06, ...]` → verify exact bytes.
- Move (isMove=true, depth=1, matrix=identity):
  - flagByte = 0b00000101 (HasMatrix=1, IsMove=1)
  - No characterId bytes.
- Property PROP-RT-005: all combinations of present/absent optional fields round-trip.

**Demo:** A minimal PlaceObject2 (depth=1, charId=1) encodes to a known byte
sequence and decodes back to the original struct.

---

## Task 5: DefineShape tag with SHAPERECORDs

**Objective:** Implement the full DefineShape encoder/decoder including all three
SHAPERECORD types, open-path detection, and the diagnostic system.

**Implementation guidance:**

- Implement `src/tags/define-shape.ts`:
  - `export function encodeDefineShape(tag: DefineShapeTag, w: BitWriter): Diagnostic[]`
    1. `const lengthOffset = encodeLongTagHeader(2, w)` — write placeholder.
    2. Record `payloadStart = w.currentOffset`.
    3. Write `tag.shapeId` as UI16LE.
    4. `encodeRect(tag.shapeBounds, w)` (includes alignByte).
    5. Write FILLSTYLEARRAY:
       - `w.writeUI8(tag.fillStyles.length)` (assume < 255 for v1)
       - For each fill: `w.writeUI8(fill.type)`, then RGBA (4 bytes each).
    6. Write LINESTYLEARRAY:
       - `w.writeUI8(tag.lineStyles.length)`
       - For each: write width UI16LE, then RGB (3 bytes).
    7. Compute `numFillBits = minUnsignedBits([tag.fillStyles.length])`,
       `numLineBits = minUnsignedBits([tag.lineStyles.length])`.
    8. Write NumFillBits (4b) and NumLineBits (4b) packed together as one byte:
       `w.writeUB(numFillBits, 4); w.writeUB(numLineBits, 4)`.
       Note: after these 8 bits the stream is byte-aligned.
    9. Encode each ShapeRecord:
       - `StyleChangeRecord`: TypeFlag=0, StateMoveTo/FillStyle0/FillStyle1/LineStyle flags,
         then conditional fields. MoveBits = minSignedBits for moveTo deltas.
       - `StraightEdgeRecord`: TypeFlag=1, StraightFlag=1, NumBits=(actual-2),
         GeneralLineFlag, then deltas.
       - `CurvedEdgeRecord`: TypeFlag=1, StraightFlag=0, NumBits=(actual-2), 4 deltas.
       - `EndShapeRecord`: write 6 zero bits, then `w.alignByte()`.
    10. Validate open paths: track cumulative position through the records.
        For each StyleChangeRecord with moveTo, record the absolute position.
        After processing all records for that contour, check if position returned.
        Emit `PROP-SC-001` warning diagnostic if not.
    11. Compute `payloadLength = w.currentOffset - payloadStart`.
    12. `patchTagLength(w, lengthOffset, payloadLength)`.
    13. Return diagnostics.
  - `export function decodeDefineShape(r: BitReader, payloadLength: number): DefineShapeTag`

**Important nuance — StyleChangeRecord type bits:**
The first two bits distinguish record types:
- `0 + ?` → not a straight/curved edge. Check StateMoveTo etc. flags. This is StyleChangeRecord.
- `1 + 0` → CurvedEdgeRecord.
- `1 + 1` → StraightEdgeRecord.
- `0 + 0 + 0 + 0 + 0 + 0` (6 zeros) → EndShapeRecord.

When encoding StyleChangeRecord, write TypeFlag=0 first. When decoding, read
TypeFlag first; if 0, read the five state flags.

**Tests (test/tags.test.ts, continued):**
- Green filled square (10×10 pixels = 200×200 twips):
  - ShapeId=1, shapeBounds={0,200,0,200}
  - 1 fill style: solid RGBA {0,255,0,255}
  - 0 line styles
  - Records: StyleChangeRecord(moveTo={0,0}, fillStyle1=1), 4 StraightEdgeRecords closing square, EndShapeRecord.
  - No open-path diagnostic.
  - decodeDefineShape(encodeDefineShape(shape)) deepEquals shape.
- Open path (last edge doesn't return to start):
  - Returns warning diagnostic with path `/tags/0`.
- Property PROP-RT-003: up to 20-edge closed shapes round-trip, 1000 runs.
- Property PROP-SC-001: closed shapes produce no open-path diagnostic.

**Demo:** A filled green rectangle (solid RGBA fill) encodes to valid bytes,
decodes back identically, and the oracle validates the output.

---

## Task 6: DefineSprite tag

**Objective:** Implement DefineSprite encoding/decoding. This enables looping
animations — the defining feature of the digital-rain demo.

**Implementation guidance:**

- Implement `src/tags/define-sprite.ts`:
  - `export function encodeDefineSprite(tag: DefineSpriteTag, w: BitWriter): Diagnostic[]`
    1. `const lengthOffset = encodeLongTagHeader(39, w)`.
    2. Record `payloadStart = w.currentOffset`.
    3. Write `tag.spriteId` as UI16LE.
    4. Write `tag.frameCount` as UI16LE.
    5. For each inner tag in `tag.tags`:
       - Dispatch to correct encoder (encodePlaceObject2, encodeRemoveObject2,
         encodeShowFrame, encodeEnd).
       - If the tag is a definition tag (tagType 2, 39, etc.): emit error diagnostic
         and skip encoding that tag.
    6. Always append `encodeEnd(w)` after the inner tag stream.
    7. Compute and patch payload length.
    8. Return diagnostics.
  - `export function decodeDefineSprite(r: BitReader, payloadLength: number): DefineSpriteTag`

**Tests:**
- 3-frame sprite, each frame: PlaceObject2 + ShowFrame:
  - FrameCount field === 3.
  - Inner stream ends with End tag bytes `[0x00, 0x00]`.
  - decodeDefineSprite round-trips correctly.
- Sprite containing a DefineShape tag → error diagnostic, no bytes for that inner tag.
- Property PROP-RT-004: up to 10-frame sprites round-trip.

**Demo:** A 3-frame sprite with a placed character on depth 1 encodes to valid
bytes. The oracle parses the outer SWF and reports the DefineSprite tag at the
correct offset.

---

## Task 7: writeSWF() assembly and swf-oracle

**Objective:** Implement the top-level assembler for FWS and CWS output and the
structural oracle. First time a complete SWF file is produced and validated end-to-end.

**Implementation guidance:**

- Implement `src/writer.ts` following the 15-step assembly sequence from design.md.
  - Import `deflate` from `'pako'` (named ESM import).
  - `BitWriter` must expose `get currentOffset(): number` for patching.
  - End tag is appended automatically if not present.
- Implement `packages/swf-oracle/src/index.ts` following the oracle algorithm from design.md.
  - Import `inflateSync` from Node.js built-in `'node:zlib'`.
  - For CWS: `zlib.inflateSync(buffer.slice(8))` decompresses the body.
  - Do NOT import anything from `@vts/swf-core` in the oracle — it must be independent.

**Tests (test/writer.test.ts):**
- Minimal FWS movie (version=6, frameRate=24, frameSize=zero-rect, frameCount=1, tags=[ShowFrame]):
  - `bytes[0..2]` === `[0x46, 0x57, 0x53]`
  - `bytes[3]` === 6
  - `readUint32LE(bytes, 4)` === `bytes.byteLength`
  - Total structure: 8 (header) + 1 (zero RECT = 1 byte) + 2 (frameRate) + 2 (frameCount) + 2 (ShowFrame) + 2 (End) = 17 bytes
- Same movie as CWS:
  - `bytes[0..2]` === `[0x43, 0x57, 0x53]`
  - `readUint32LE(bytes, 4)` === 17 (uncompressed length, not compressed length)
  - `pako.inflate(bytes.slice(8))` succeeds and has length 9 (17 - 8 body bytes)
- Property PROP-FL-001 (FWS FileLength), 1000 runs.
- Property PROP-FL-002 (CWS FileLength), 1000 runs.
- Property PROP-DT-001 (determinism), 100 movies.

**Tests (packages/swf-oracle/test/oracle.test.ts):**
- Valid FWS → `ok===true`, tag count correct.
- Valid CWS → `ok===true`.
- Magic bytes corrupted → `ok===false`, `errors` non-empty.
- FileLength field set to wrong value → error diagnostic.
- Tag header claims payload beyond buffer end → error diagnostic.
- Property PROP-OR-001: all movies from writeSWF parse cleanly.

**Demo:** `npm test -w packages/swf-core && npm test -w packages/swf-oracle` both
pass. A minimal FWS movie is exactly 17 bytes. The CWS FileLength field is 17.

---

## Task 8: Integration — hardcoded digital-rain SWF

**Objective:** Produce a valid 60-frame digital-rain SWF by hand to prove the
entire codec stack works for a realistic multi-frame animation. This is the
readiness gate for the scene-pipeline spec.

**Implementation guidance:**

Add an integration test to `test/writer.test.ts` (or a dedicated
`test/integration.test.ts`):

```typescript
// Canvas: 550pt × 400pt = 11000 × 8000 twips
const CANVAS_W = 11000; // twips
const CANVAS_H = 8000;  // twips
const FRAME_COUNT = 60;
const DROP_WIDTH = 20;   // twips (1pt)
const DROP_HEIGHT = 100; // twips (5pt)
const DROP_SPEED = 40;   // twips per frame

// Character ID 1: a green rectangle DefineShape
const dropShape: DefineShapeTag = {
  tagType: 2,
  shapeId: 1,
  shapeBounds: { xMin: 0, xMax: DROP_WIDTH, yMin: 0, yMax: DROP_HEIGHT },
  fillStyles: [{ type: 0x00, color: { r: 0, g: 255, b: 0, a: 255 } }],
  lineStyles: [],
  records: [
    { type: 'styleChange', moveTo: { x: 0, y: 0 }, fillStyle1: 1 },
    { type: 'straightEdge', deltaX: DROP_WIDTH, deltaY: 0 },
    { type: 'straightEdge', deltaX: 0, deltaY: DROP_HEIGHT },
    { type: 'straightEdge', deltaX: -DROP_WIDTH, deltaY: 0 },
    { type: 'straightEdge', deltaX: 0, deltaY: -DROP_HEIGHT },
    { type: 'end' },
  ],
};

// Character ID 2: a 60-frame sprite animating the drop
const frames: SpriteControlTag[] = [];
for (let f = 0; f < FRAME_COUNT; f++) {
  const y = (f * DROP_SPEED) % CANVAS_H;
  frames.push({
    tagType: 26,
    isMove: f > 0,
    depth: 1,
    ...(f === 0 ? { characterId: 1 } : {}),
    matrix: { translateX: 200, translateY: y },
  });
  frames.push({ tagType: 1 }); // ShowFrame
}

const animSprite: DefineSpriteTag = {
  tagType: 39,
  spriteId: 2,
  frameCount: FRAME_COUNT,
  tags: frames,
};

const movie: SwfMovie = {
  version: 6,
  frameRate: 24,
  frameSize: { xMin: 0, xMax: CANVAS_W, yMin: 0, yMax: CANVAS_H },
  frameCount: 1,
  tags: [
    dropShape,    // define the shape first
    animSprite,   // define the sprite (references shape ID 1)
    { tagType: 26, isMove: false, depth: 1, characterId: 2 }, // place sprite
    { tagType: 1 }, // ShowFrame (main timeline)
  ],
};

const result = writeSWF(movie, { format: 'fws' });
assert(result.bytes !== null);
assert(result.diagnostics.filter(d => d.severity === 'error').length === 0);

const oracleResult = parseSwfStructure(result.bytes);
assert(oracleResult.ok);

// Write golden fixture
const fixturePath = new URL('./fixtures/rain-smoke.swf', import.meta.url);
writeFileSync(fixturePath, result.bytes);

// Verify determinism with golden hash
// GOLDEN SHA-256: (computed on first passing run, committed here)
// Update intentionally only: npm run update-goldens
const hash = createHash('sha256').update(result.bytes).digest('hex');
assert(hash === RAIN_SMOKE_GOLDEN_HASH, `Golden hash mismatch: ${hash}`);
```

- The `*.swf` fixture file is gitignored but the golden hash is committed in the test.
- Also run with `format: 'cws'` and assert the oracle check passes.

**Tests:** Everything above. The green rectangle must form a closed path.

**Demo:** `npm test -w packages/swf-core` produces `test/fixtures/rain-smoke.swf`.
Drag-and-drop into the Ruffle web player (https://ruffle.rs/demo) — a green
rectangle moves downward over 60 frames and loops. All property tests pass.
This proves readiness for the scene-pipeline spec.

---

## Task 9: SetBackgroundColor  [DONE, 2026-11-01]

Tag type 9 (`[0x43, 0x02, R, G, B]`): codec, `writeSWF` validation (`DUPLICATE_BACKGROUND`,
`BACKGROUND_AFTER_SHOWFRAME`, `INVALID_COLOR`), sprite skip, and an independent oracle
check of length, count and position. See requirements section 15 and steering rule 20.
Tests: `test/background.test.ts` (15) and 7 oracle tests, including hand-built malformed files.
