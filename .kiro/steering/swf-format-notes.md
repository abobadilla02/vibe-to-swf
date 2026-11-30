# SWF Format Rules & Traps

Binding implementation rules. Violate any of these and the output will be
rejected by Ruffle.

## 1. FileLength Is Always Uncompressed

For both FWS and CWS files, the UI32 at bytes 4–7 is the **uncompressed**
length of the entire file. For CWS, the compressed data starts at byte 8,
but FileLength still encodes the decompressed total.

**Rule:** Assemble the full uncompressed SWF buffer first. Write its length
into bytes 4–7 (little-endian UI32). For CWS, compress bytes 8 onward
afterwards. Never patch FileLength post-compression.

## 2. Compression Scope and Format

Only bytes 8 onward are compressed for CWS. Bytes 0–7 are always plain.

**Rule:** For CWS, write the 8-byte header uncompressed, then append
`pako.deflate(uncompressedBody, { level: 9 })` where `uncompressedBody`
is bytes 8+ of the assembled uncompressed file.

`pako.deflate()` produces **RFC 1950 zlib-wrapped** output (2-byte header +
Adler-32 checksum) by default — this is correct for SWF CWS. Do NOT use
`pako.deflateRaw()` (that produces raw RFC 1951 deflate, which SWF does not use).

## 3. Bit Packing Is MSB-First

SWF bit fields are packed MSB-first within each byte. The first field written
occupies the most significant bits of the current byte.

**Rule:** Maintain `(currentByte: number, bitsLeft: number)` cursor. When
writing an N-bit field, write bits from the MSB of the field value downward.

## 4. Byte Alignment Between Records

After every bit-packed record (RECT, MATRIX, SHAPERECORD array), the bit
stream must be padded to the next byte boundary with zero bits.

**Rule:** Call `alignByte()` after every complete RECT and MATRIX write, and
after the EndShapeRecord that terminates a SHAPERECORD array.

## 5. Signed Bit Width Must Include the Sign Bit

A signed N-bit two's-complement field can represent `[-(2^(N-1)), 2^(N-1)-1]`.

**Rule:** `minSignedBits(values) = max(1, ceil(log2(max(|v|) + 1)) + 1)` for
non-zero values; 0 when all values are zero. Never omit the sign bit — an
off-by-one here corrupts downstream records.

## 6. RECT Nbits Covers All Four Coordinates

The single `Nbits` field determines the width of all four coordinate fields.
Compute Nbits from the maximum absolute value across all four.

## 7. SWF Has No Tweens

There are no tween tags in SWF. Animation uses `PlaceObject2` per frame with
updated MATRIX values.

**Rule:** The SWF writer never receives tween descriptions. The scene pipeline
bakes tweens into explicit per-frame PlaceObject2 calls before handoff.

## 8. SWF Uses Quadratic Bézier Curves Only

`CurvedEdgeRecord` encodes a quadratic Bézier (one control point). No cubics.

**Rule:** Cubic curves from generators must be approximated as quadratic
sequences by the scene pipeline before reaching the SWF writer. Use midpoint
subdivision with a configurable pixel-error budget (default: 0.5 px = 10 twips).

## 9. Fill Rules Are Per-Edge (Left/Right Fill)

SWF has no global winding rule. Each edge carries a FillStyle0 and a
FillStyle1 index, naming the fill on one side of the edge each.

**Rule (verified in Ruffle with rects and rings):** use `fillStyle1` only, and
wind contours so the material is on the RIGHT of the direction of travel, in
screen coordinates (y points down). An outer contour runs clockwise on screen;
a hole runs counter-clockwise. Style indices persist across contours, so set
`fillStyle1` once on the first `moveTo`. Keep FillStyle0 = 0.

## 10. Overlapping Paths Must Be on Different Depths

SWF has no compositing within a single shape. Overlapping filled regions on
the same depth produce visual artifacts.

**Rule:** The pipeline must detect overlapping shapes and assign them to
distinct display-list depths.

## 11. Tag Header Short vs. Long Form

Short: `(type << 6) | length` as LE UI16 for payloads 0–62 bytes.
Long: `(type << 6) | 0x3F` as LE UI16 + SI32 length for payloads ≥ 63 bytes.

**Rule:** Always use long-form headers for DefineShape (2, 22, 32, 83) and
DefineSprite (39) regardless of payload size. Use two-pass approach: write
long-form placeholder, write payload into scratch buffer, patch the SI32.

## 12. DefineSprite Contains Only Control Tags

DefineSprite cannot contain definition tags inside it.

**Rule:** Emit all character definitions to the main tag stream first, then
emit the DefineSprite referencing them.

## 13. Text Requires Embedded Glyphs

SWF has no system font fallback.

**Rule:** No DefineText or DefineFontX in v1. Render text as vector shapes
using a built-in procedural glyph set.

## 14. PlaceObject2 — Place New vs. Move Existing

First placement: HasCharacter=1, provide CharacterID.
Update/move: IsMove=1, HasMatrix=1 (CharacterID optional).
Remove: RemoveObject2 (tag 28).

**Rule:** Track display-list state in the IR emitter to distinguish place-new
from move-existing.

## 15. 16.16 Fixed-Point Encoding

Scale and rotate fields in MATRIX are stored as signed 16.16 fixed-point
integers: multiply by 65536, round to nearest signed 32-bit integer.

**Rule:** Always round (not truncate) when converting float to fixed-point.

## 16. Shape Tag Version Determines Color Format

`DefineShape` (tag 2) and `DefineShape2` (tag 22) store fill and line colors
as **RGB**. Only `DefineShape3` (tag 32) and later store **RGBA**.

**Rule:** The writer emits `DefineShape3` (tag 32) for every shape, because the
pipeline uses alpha. Never write 4-byte colors into tag 2 or 22; a conforming
parser would read the alpha byte as the next field and corrupt the shape.
Round-trip tests cannot catch this (the codec is symmetric), so the independent
oracle must walk shape records itself.

## 17. Header FrameCount Is the Main-Timeline Frame Count

The header `FrameCount` is the number of `ShowFrame` tags on the **main**
timeline, not the length of any sprite animation.

**Rule:** Animations live inside `DefineSprite` and loop on their own, so a
scene compiled to one sprite per layer has header `FrameCount = 1`. `writeSWF`
warns with `FRAME_COUNT_MISMATCH`, and the oracle errors, when they disagree.

## 18. Shape Record Coordinate Semantics

- `StyleChangeRecord.moveTo` is **absolute** (relative to the shape origin),
  not a delta from the current point.
- Straight edges are deltas from the current point.
- A `CurvedEdgeRecord` has two deltas: the control point is relative to the
  current point, and the anchor is relative to the **control point**, not the
  current point. The new current point is `current + control + anchor`.
- Edge records store `(bits - 2)` in 4 bits, so deltas are limited to 17 bits
  (`|delta| < 65536` twips, about 3276pt). The encoder throws rather than
  truncate.

**Rule:** Quantize every point to absolute twips first, then derive deltas from
the rounded absolutes, and force the last edge of each contour onto the rounded
start point so contours close by construction.

## 19. Circle and Ring Approximation

Arcs are quadratic Béziers with the control point at the intersection of the
end tangents. The radial error of one segment spanning angle θ on radius r is
`r (1 - cos(θ/2))^2 / (2 cos(θ/2))`; choose the smallest segment count (each at
most 90°) that keeps it within the budget (default 0.5pt = 10 twips). A plain
full ring is rotationally symmetric, so rotation is only visible when the ring
has a gap (`sweep` < 360).

## 20. The Stage Is White Unless the File Says Otherwise

A SWF without a `SetBackgroundColor` tag (type 9) has a white stage in every player.
The tag's payload is RGB (3 bytes, no alpha), it must appear at most once, and it must
come before the first `ShowFrame`; players ignore it afterwards.

**Rule:** Put the background in the file, never in the player. A viewer-side setting
(for example Ruffle's `backgroundColor`) makes the preview differ from the export and
hides a missing background until someone opens the file elsewhere. `writeSWF` rejects a
duplicate or a late tag, and the oracle checks length, count and position itself.

## 21. Strokes: Line Styles in DefineShape3

A DefineShape3 line style is a UI16 width in twips plus RGBA (6 bytes). It has no cap, join or
scaling fields; those came with DefineShape4. A stroke-only path selects a line style in the
style-change record and no fill, and it is open by design.

**Rule:** emit a line as one line style, no fill style, `moveTo (0, 0)` with `lineStyle 1`, and one
straight edge. Make the bounds contain both endpoints expanded by half the stroke width, because the
stroke extends past its centre line. Never warn about an open path that fills nothing. Measured in
Ruffle (scene-keyframes task 2): ends are drawn with caps, the stroke thickness scales with the
instance's scale, and 0.5 pt (10 twips) is still visible.

## 22. Every Bit-Width Field Has a Ceiling

Bit widths are themselves stored in small fields: 4 bits for CXFORM terms (at most 15 signed bits,
so a multiplier of 16383), 5 bits for MATRIX scale, rotate and translate (at most 31 signed bits),
4 bits for edge records (see rule 18). A value that needs more does not fail on its own: the width
wraps and the file silently describes something else (an opacity of 100 became fully transparent).

**Rule:** encoders throw instead of truncating, and the scene pipeline turns every case it can reach
into a diagnostic before the encoder runs. In JavaScript, sign-extend with arithmetic
(`raw - 2 ** n`), not shifts: `1 << 31` is negative.
