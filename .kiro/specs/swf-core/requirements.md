# swf-core — Requirements

**Version:** 0.1.0
**Status:** Draft
**Scope:** `packages/swf-core` (binary SWF codecs + file writer) and
`packages/swf-oracle` (in-tree structural validator, devDependency only).
No ActionScript, no audio, no bitmap, no filter tags in scope.

---

## 1. File Header

### 1.1 Signature and Version

- **REQ-HDR-001** WHEN a caller requests FWS output, the system SHALL write
  the byte sequence `[0x46, 0x57, 0x53]` ("FWS") at offset 0.
- **REQ-HDR-002** WHEN a caller requests CWS output, the system SHALL write
  the byte sequence `[0x43, 0x57, 0x53]` ("CWS") at offset 0.
- **REQ-HDR-003** The system SHALL write the SWF version number as a single
  UI8 at byte offset 3.

### 1.2 FileLength

- **REQ-HDR-004** The system SHALL write the uncompressed total byte length
  of the file as a little-endian UI32 at byte offsets 4–7 for both FWS and
  CWS output.
- **REQ-HDR-005** WHERE the output format is CWS, the system SHALL compute
  FileLength from the uncompressed representation before compressing bytes
  8 onward, and SHALL NOT recompute or modify FileLength after compression.

### 1.3 FWS and CWS Output

- **REQ-HDR-006** WHERE the output format is FWS, the system SHALL write the
  complete SWF as a single contiguous uncompressed byte buffer.
- **REQ-HDR-007** WHERE the output format is CWS, the system SHALL write
  bytes 0–7 uncompressed and compress bytes 8 onward using `pako.deflate()`
  at level 9 (RFC 1950 zlib wrapper). It SHALL NOT use `pako.deflateRaw()`.
- **REQ-HDR-008** The system SHALL produce byte-identical CWS output for
  identical inputs on every supported runtime (Node.js 26, browser worker).

---

## 2. Bit-Stream Reader/Writer

- **REQ-BIT-001** The system SHALL provide a bit-stream writer that packs
  fields MSB-first into bytes.
- **REQ-BIT-002** The system SHALL provide a bit-stream reader that reads
  fields MSB-first from bytes.
- **REQ-BIT-003** WHEN the caller invokes `alignByte()`, the system SHALL
  pad the current byte with zero bits to the next byte boundary and flush it.
- **REQ-BIT-004** The system SHALL support writing and reading signed
  two's-complement fields of width 1–32 bits.
- **REQ-BIT-005** The system SHALL support writing and reading unsigned
  fields of width 1–32 bits.
- **REQ-BIT-006** WHEN computing the minimum bit width for a set of signed
  integer values, the system SHALL yield the smallest `n` such that all values
  fit within `[-(2^(n-1)), 2^(n-1)-1]`; `width = 0` when all values are zero.
  (Iterative search from n=1 upward; avoids off-by-one at negative powers of 2.)
- **REQ-BIT-007** WHEN computing the minimum bit width for a set of unsigned
  integer values, the system SHALL yield:
  `width = ceil(log2(max(v) + 1))` for non-zero sets; `width = 0` when all zero.

---

## 3. RECT Record

- **REQ-RECT-001** The system SHALL encode a RECT record as a 5-bit unsigned
  Nbits field followed by four signed Nbits-wide fields: Xmin, Xmax, Ymin,
  Ymax (all in twips), packed MSB-first with no inter-field padding.
- **REQ-RECT-002** The system SHALL compute Nbits as the minimum signed bit
  width sufficient to represent all four coordinate values.
- **REQ-RECT-003** The system SHALL byte-align the bit stream after writing
  a RECT record.
- **REQ-RECT-004** The system SHALL decode a RECT record by reading Nbits,
  then reading four signed Nbits-wide fields, then byte-aligning.
- **REQ-RECT-005** WHEN all four coordinate values are zero, the system
  SHALL encode Nbits = 0 and produce a single byte `0x00`.

---

## 4. MATRIX Record

- **REQ-MTX-001** The system SHALL encode a MATRIX record as:
  HasScale (1b); if set: NScaleBits (5b), ScaleX (signed NScaleBits-wide
  16.16 fixed-point), ScaleY (same);
  HasRotate (1b); if set: NRotateBits (5b), RotateSkew0 (signed NRotateBits-wide
  16.16 fixed-point), RotateSkew1 (same);
  NTranslateBits (5b), TranslateX (signed NTranslateBits-wide twips),
  TranslateY (same). Then byte-align.
- **REQ-MTX-002** The system SHALL byte-align the bit stream after writing
  a MATRIX record.
- **REQ-MTX-003** WHEN both scale components equal exactly 1.0, the system
  MAY write HasScale=0 to minimize output size.
- **REQ-MTX-004** WHEN both rotate components equal exactly 0.0, the system
  MAY write HasRotate=0 to minimize output size.
- **REQ-MTX-005** The system SHALL represent scale and rotate values as 16.16
  fixed-point: multiply by 65536 and round to nearest signed 32-bit integer.

---

## 5. Fixed-Point Values

- **REQ-FXP-001** The system SHALL encode 16.16 fixed-point values by
  multiplying the float by 65536 and rounding to the nearest signed 32-bit integer.
- **REQ-FXP-002** The system SHALL decode 16.16 fixed-point values by reading
  a signed 32-bit integer and dividing by 65536.
- **REQ-FXP-003** The system SHALL encode the frame rate as an unsigned 16-bit
  8.8 fixed-point value (multiply fps by 256, round to nearest UI16).

---

## 6. Tag Headers

- **REQ-TAG-001** The system SHALL encode a short-form tag header as a
  little-endian UI16 with bits 15–6 = tag type and bits 5–0 = payload length,
  for payloads 0–62 bytes.
- **REQ-TAG-002** The system SHALL encode a long-form tag header as a
  little-endian UI16 with bits 15–6 = tag type and bits 5–0 = 0x3F, followed
  by the payload length as a little-endian SI32, for payloads ≥ 63 bytes.
- **REQ-TAG-003** The system SHALL always use the long-form header for
  DefineShape (tag 2, 22, 32, 83) and DefineSprite (tag 39), regardless of
  payload size.
- **REQ-TAG-004** The system SHALL support length backpatching: reserve a
  long-form header with a zero-length placeholder, write the payload into a
  scratch buffer, then patch the SI32 length at the known offset.
- **REQ-TAG-005** The system SHALL decode tag headers, returning tag type and
  payload length, and advancing the read cursor past the header bytes.

---

## 7. DefineShape and SHAPERECORDs

- **REQ-SHP-001** The system SHALL encode a DefineShape3 (tag 32) record with:
  ShapeID (UI16), ShapeBounds (RECT), SHAPEWITHSTYLE payload.
- **REQ-SHP-002** A SHAPEWITHSTYLE SHALL contain: FillStyleCount (UI8;
  if 255, FillStyleCountExtended UI16), FILLSTYLEARRAY, LineStyleCount (UI8),
  LINESTYLEARRAY, NumFillBits (4b), NumLineBits (4b), SHAPERECORD sequence.
- **REQ-SHP-003** The system SHALL support FILLSTYLE type 0x00 (solid fill)
  with an RGBA color.
- **REQ-SHP-004** The system SHALL support LINESTYLE (DefineShape3: RGBA) with width (UI16 in
  twips) and RGBA color.
- **REQ-SHP-005** The system SHALL encode StyleChangeRecords with: TypeFlag=0,
  StraightFlag=0, state flags (StateNewStyles, StateLineStyle, StateFillStyle1,
  StateFillStyle0, StateMoveTo), then conditional fields.
- **REQ-SHP-006** WHEN StateMoveTo is set, the system SHALL write a 5-bit
  MoveBits field then two signed MoveBits-wide delta fields (X, Y) in twips.
- **REQ-SHP-007** The system SHALL encode StraightEdgeRecords with TypeFlag=1,
  StraightFlag=1, NumBits (4b, actual width = NumBits+2), GeneralLineFlag,
  then either two signed deltas (General=1) or VertLineFlag + one delta.
- **REQ-SHP-008** The system SHALL encode CurvedEdgeRecords with TypeFlag=1,
  StraightFlag=0, NumBits (4b, actual width = NumBits+2), then four signed
  NumBits-wide fields: ControlDeltaX, ControlDeltaY, AnchorDeltaX, AnchorDeltaY.
- **REQ-SHP-009** The system SHALL encode an EndShapeRecord as exactly 6
  zero bits, then byte-align the stream.
- **REQ-SHP-010** The system SHALL emit a diagnostic (severity=warning) if a
  shape's edge deltas do not return to the starting position (open path).
- **REQ-SHP-011** The system SHALL decode all SHAPERECORD variants and
  reconstruct the original field values.
- **REQ-SHP-012** StyleChange `moveTo` SHALL be absolute. For the open-path
  check, a CurvedEdgeRecord SHALL advance the current point by
  `control + anchor` (the anchor delta is relative to the control point).
- **REQ-SHP-013** WHEN an edge delta needs more than 17 bits, the encoder SHALL
  throw a RangeError instead of truncating the 4-bit NumBits field.

---

## 8. DefineSprite

- **REQ-SPR-001** The system SHALL encode a DefineSprite (tag 39) record with:
  SpriteID (UI16), FrameCount (UI16), inner tag stream, End tag.
- **REQ-SPR-002** The inner tag stream SHALL contain only control tags
  (PlaceObject2, RemoveObject2, ShowFrame, FrameLabel) terminated by End.
- **REQ-SPR-003** The system SHALL reject (emit severity=error diagnostic and
  refuse to encode) any definition tag placed inside a DefineSprite.
- **REQ-SPR-004** The system SHALL decode a DefineSprite, returning SpriteID,
  FrameCount, and the sequence of inner tags.

---

## 9. PlaceObject2

- **REQ-PLC-001** The system SHALL encode PlaceObject2 (tag 26) with: 8 flag
  bits (HasClipActions, HasClipDepth, HasName, HasRatio, HasColorTransform,
  HasMatrix, HasCharacter, IsMove), Depth (UI16), then conditional fields in
  order: CharacterID, MATRIX, CXFORMWITHALPHA, Ratio, Name (null-terminated),
  ClipDepth.
- **REQ-PLC-002** WHEN placing a new character, the system SHALL set
  HasCharacter=1 and provide CharacterID.
- **REQ-PLC-003** WHEN updating a placed character's transform, the system
  SHALL set IsMove=1 and HasMatrix=1.
- **REQ-PLC-004** The system SHALL encode CXFORMWITHALPHA with: HasAddTerms (1b),
  HasMultTerms (1b), Nbits (4b), then conditional multiply and add terms
  (Rb, Gb, Bb, Ab) as signed Nbits-wide fields.
- **REQ-PLC-005** The system SHALL decode a PlaceObject2 record, returning
  all present fields.

---

## 10. ShowFrame and End

- **REQ-CTL-001** The system SHALL encode ShowFrame (tag 1) as `[0x40, 0x00]`.
- **REQ-CTL-002** The system SHALL encode End (tag 0) as `[0x00, 0x00]`.
- **REQ-CTL-003** The system SHALL place an End tag as the final tag in any
  complete SWF file tag stream.
- **REQ-CTL-004** The system SHALL place an End tag as the final tag in any
  DefineSprite inner tag stream.

---

## 11. SWF File Assembly

- **REQ-ASM-001** The system SHALL expose `writeSWF(movie: SwfMovie, options:
  WriteOptions): WriteResult` that assembles a complete SWF binary.
- **REQ-ASM-002** `SwfMovie` SHALL include: version (UI8), frameRate (number,
  fps), frameSize (RECT in twips), frameCount (UI16), tags (ordered array).
- **REQ-ASM-003** The system SHALL write tags in the order provided, preceded
  by the file header and followed by an End tag if not already present.
- **REQ-ASM-004** `WriteOptions` SHALL include `format: 'fws' | 'cws'`.
- **REQ-ASM-005** The system SHALL produce byte-identical output for identical
  inputs in any supported runtime.

---

## 12. Diagnostics

- **REQ-DGN-001** The system SHALL return diagnostics as an array of
  `{ severity: 'error'|'warning', code: string, message: string, path: string }`
  where `path` is a JSON Pointer to the offending input field.
- **REQ-DGN-002** WHEN a severity=error diagnostic is present, the system
  SHALL return `null` bytes and SHALL NOT return a partial SWF buffer.
- **REQ-DGN-003** The open-path diagnostic (REQ-SHP-010) SHALL include a
  `path` pointing to the offending shape's index.

---

## 13. SWF Structural Oracle (packages/swf-oracle)

- **REQ-ORC-001** The system SHALL provide `parseSwfStructure(bytes: Uint8Array)`
  returning a parsed representation: tag types, tag lengths, key field values.
- **REQ-ORC-002** The oracle SHALL verify magic bytes match FWS or CWS.
- **REQ-ORC-003** The oracle SHALL verify FileLength equals actual
  uncompressed byte length and return a diagnostic if they differ.
- **REQ-ORC-004** The oracle SHALL verify no tag header claims a payload
  extending beyond the buffer end.
- **REQ-ORC-005** For CWS files, the oracle SHALL decompress bytes 8+ before
  parsing the tag stream.
- **REQ-ORC-006** `swf-oracle` SHALL be a devDependency only — it MUST NOT
  appear in the runtime dependency tree of any deployed package.

---

## 14. Correctness Properties for Property-Based Testing

These SHALL be verified using `fast-check` with ≥ 1000 runs per property.

### Codec Round-Trip Properties

- **PROP-RT-001** `∀ rect: RECT → decode(encode(rect)) deepEquals rect`
  Coordinates in [−32768, 32767] twips.
- **PROP-RT-002** `∀ matrix: MATRIX → decode(encode(matrix)) deepEquals matrix`
  Scale in [−32.0, 32.0], translate in [−32768, 32767].
- **PROP-RT-003** `∀ shape: DefineShape → decode(encode(shape)) deepEquals shape`
  Up to 20 edges, 4 fill styles, 2 line styles.
- **PROP-RT-004** `∀ sprite: DefineSprite → decode(encode(sprite)) deepEquals sprite`
  Up to 10 frames, 5 inner tags per frame.
- **PROP-RT-005** `∀ po2: PlaceObject2 → decode(encode(po2)) deepEquals po2`
  All combinations of present/absent optional fields.
- **PROP-RT-006** `∀ tag: AnyTag → decode(encode(tag)) deepEquals tag`
  All implemented tag types.

### FileLength Properties

- **PROP-FL-001** `∀ movie: SwfMovie →`
  `readUint32LE(writeSWF(movie,{format:'fws'}).bytes!, 4) === writeSWF(movie,{format:'fws'}).bytes!.byteLength`
- **PROP-FL-002** `∀ movie: SwfMovie →`
  `readUint32LE(cws, 4) === 8 + pako.inflate(cws.slice(8)).byteLength`
  where `cws = writeSWF(movie, {format:'cws'}).bytes!`.

### Signed Bit-Width Properties

- **PROP-BW-001** `∀ values: number[] →`
  `let n = minSignedBits(values); ∀ v ∈ values: readSigned(writeSigned(v,n),n) === v`
- **PROP-BW-002** `∀ values: number[] with max|v| > 0 →`
  `readSigned(writeSigned(maxAbsValue, minSignedBits(values)-1), minSignedBits(values)-1) !== maxAbsValue`
  (minimality: one bit fewer is insufficient)

### Shape Closure Property

- **PROP-SC-001** `∀ shape: DefineShape with closed paths →`
  Sum of all edge deltas returns to the StyleChangeRecord moveTo position.

### Determinism Property

- **PROP-DT-001** `∀ movie: SwfMovie, format →`
  `writeSWF(movie, {format})` returns byte-identical results on two consecutive calls.
  Verified across 100 distinct randomly generated movies.

### Oracle Differential Property

- **PROP-OR-001** `∀ movie: SwfMovie →`
  `parseSwfStructure(writeSWF(movie,{format:'fws'}).bytes!)` succeeds without errors,
  and the returned tag count equals `movie.tags.length + 1` (the appended End tag).

---

## 15. SetBackgroundColor (added 2026-11-01)

A SWF with no SetBackgroundColor tag shows a white stage in any player. The preview
used to hide this with a player-side setting, so exported files looked different
elsewhere.

- **REQ-BGC-001** The system SHALL encode SetBackgroundColor (tag type 9) with a
  3-byte RGB payload (no alpha) using the short-form header, so the tag is exactly
  `[0x43, 0x02, R, G, B]`.
- **REQ-BGC-002** The system SHALL decode SetBackgroundColor back to `{ r, g, b }`.
- **REQ-BGC-003** `writeSWF` SHALL return an error diagnostic `DUPLICATE_BACKGROUND`
  (path of the second tag) when the main timeline contains more than one
  SetBackgroundColor, and `BACKGROUND_AFTER_SHOWFRAME` when one appears after the first
  ShowFrame, because players ignore it there and the colour would be silently lost.
- **REQ-BGC-004** SetBackgroundColor SHALL NOT be written inside a DefineSprite; the
  sprite encoder SHALL skip it with the existing `UNKNOWN_SPRITE_TAG` warning.
- **REQ-BGC-005** The oracle SHALL independently verify that every tag 9 has a payload
  of exactly 3 bytes, that there is at most one, and that it precedes the first
  ShowFrame, and SHALL report the colour it read.
- **PROP-BGC-001** For every RGB colour, `decode(encode(color))` equals the colour.
- **PROP-BGC-002** For every RGB colour, the oracle reads back from `writeSWF` output
  the same colour that was written.
