/**
 * MSB-first bit-stream writer and reader.
 *
 * SWF packs multi-bit fields MSB-first: the first field written occupies
 * the most significant available bits of the current byte.
 *
 * All byte-aligned fields (UI8, UI16LE, etc.) call alignByte() first,
 * ensuring the bit cursor is at a byte boundary before writing.
 */

// ─── Utility functions ──────────────────────────────────────────────────────

/**
 * Minimum number of bits required to represent a set of signed
 * two's-complement integer values.
 *
 * Returns 0 if values is empty or all values are 0.
 *
 * For a value v, the minimum signed bit width is the smallest n such that
 * -(2^(n-1)) <= v <= 2^(n-1)-1.
 *
 * Algorithm:
 *   - Find maxAbs = max(|v|) across all values.
 *   - For the positive bound: n needs 2^(n-1) > maxAbs, i.e. n-1 >= ceil(log2(maxAbs+1))
 *     when maxAbs is not a power of 2, which gives n = ceil(log2(maxAbs+1)) + 1.
 *   - For the negative bound: -2^(n-1) >= -maxAbs when maxAbs = 2^(n-1),
 *     i.e. if maxAbs is a negative value exactly equal to -2^(n-1) it fits in n bits.
 *   - Concretely: n = ceil(log2(maxAbs)) + 1 when maxAbs is a power of 2,
 *                 n = ceil(log2(maxAbs + 1)) + 1 otherwise.
 *
 * Unified formula: n = floor(log2(maxAbs)) + 2 for maxAbs >= 1.
 * This is equivalent to: the number of bits needed for the magnitude, plus 1 sign bit.
 */
export function minSignedBits(values: number[]): number {
  if (values.length === 0) return 0;
  let maxAbs = 0;
  for (const v of values) {
    const a = Math.abs(v);
    if (a > maxAbs) maxAbs = a;
  }
  if (maxAbs === 0) return 0;
  // floor(log2(maxAbs)) + 2 works for all integers >= 1.
  // Examples:
  //   maxAbs=1 (-1 or 1): floor(log2(1)) + 2 = 0 + 2 = 2  ... but -1 fits in 1 bit!
  //
  // Special case: when the only negative value is exactly -2^(n-1), it fits in n bits.
  // We need to check if any value is negative and its abs is a power of 2.
  //
  // Better: compare against both bounds explicitly.
  // Find the minimum n such that all values fit in [-2^(n-1), 2^(n-1)-1].
  let n = 1;
  while (true) {
    const lo = -(1 << (n - 1));
    const hi = (1 << (n - 1)) - 1;
    let fits = true;
    for (const v of values) {
      if (v < lo || v > hi) {
        fits = false;
        break;
      }
    }
    if (fits) return n;
    n++;
    if (n > 32) return 32; // safety cap
  }
}

/**
 * Minimum number of bits required to represent a set of unsigned integer values.
 *
 * Returns 0 if values is empty or all values are 0.
 * Otherwise: ceil(log2(max(v) + 1)).
 */
export function minUnsignedBits(values: number[]): number {
  if (values.length === 0) return 0;
  let maxVal = 0;
  for (const v of values) {
    if (v > maxVal) maxVal = v;
  }
  if (maxVal === 0) return 0;
  return Math.ceil(Math.log2(maxVal + 1));
}

// ─── BitWriter ──────────────────────────────────────────────────────────────

export class BitWriter {
  private _buf: number[] = [];
  private _pending = 0;     // partial byte being built, bits in MSB positions
  private _pendingBits = 0; // number of valid bits in _pending

  /** Current write position in bytes (counts only fully flushed bytes). */
  get currentOffset(): number {
    return this._buf.length;
  }

  /**
   * Write nBits bits from value, MSB-first.
   * value is treated as unsigned; use writeSB for signed values.
   */
  writeBits(value: number, nBits: number): void {
    if (nBits === 0) return;
    // Mask value to nBits width
    const mask = nBits < 32 ? (1 << nBits) - 1 : 0xffffffff;
    const v = (value >>> 0) & mask;

    let bitsLeft = nBits;
    while (bitsLeft > 0) {
      const spaceInByte = 8 - this._pendingBits;
      const take = Math.min(bitsLeft, spaceInByte);
      // Extract the top `take` bits of the remaining value
      const shift = bitsLeft - take;
      const bits = (v >>> shift) & ((1 << take) - 1);
      // Place them into the pending byte at the correct position
      this._pending = (this._pending | (bits << (spaceInByte - take))) & 0xff;
      this._pendingBits += take;
      bitsLeft -= take;
      if (this._pendingBits === 8) {
        this._buf.push(this._pending);
        this._pending = 0;
        this._pendingBits = 0;
      }
    }
  }

  /** Unsigned bits — alias for writeBits. */
  writeUB(value: number, nBits: number): void {
    this.writeBits(value, nBits);
  }

  /**
   * Signed two's-complement bits.
   * Encodes value as an nBits-wide signed integer.
   */
  writeSB(value: number, nBits: number): void {
    if (nBits === 0) return;
    // For negative values, take the lower nBits of the two's-complement representation.
    // (value | 0) forces signed 32-bit; >>> 0 makes it unsigned for masking.
    const mask = nBits < 32 ? (1 << nBits) - 1 : 0xffffffff;
    const bits = (value | 0) & mask;
    this.writeBits(bits >>> 0, nBits);
  }

  /**
   * Pad the current byte with zero bits and flush it.
   * No-op if already byte-aligned.
   */
  alignByte(): void {
    if (this._pendingBits > 0) {
      this._buf.push(this._pending & 0xff);
      this._pending = 0;
      this._pendingBits = 0;
    }
  }

  writeUI8(v: number): void {
    this.alignByte();
    this._buf.push(v & 0xff);
  }

  writeUI16LE(v: number): void {
    this.alignByte();
    this._buf.push(v & 0xff, (v >>> 8) & 0xff);
  }

  writeUI32LE(v: number): void {
    this.alignByte();
    const u = v >>> 0;
    this._buf.push(u & 0xff, (u >>> 8) & 0xff, (u >>> 16) & 0xff, (u >>> 24) & 0xff);
  }

  writeSI32LE(v: number): void {
    this.writeUI32LE(v >>> 0);
  }

  writeBytes(bytes: Iterable<number>): void {
    this.alignByte();
    for (const b of bytes) {
      this._buf.push(b & 0xff);
    }
  }

  /**
   * Return the assembled byte buffer.
   * Always call alignByte() before this if bit-writing is still in progress.
   */
  getBytes(): Uint8Array {
    return new Uint8Array(this._buf);
  }

  /**
   * Overwrite a UI32LE value at a previously written byte offset.
   * Used for FileLength and tag-length backpatching.
   */
  patchUI32LE(offset: number, value: number): void {
    const u = value >>> 0;
    this._buf[offset] = u & 0xff;
    this._buf[offset + 1] = (u >>> 8) & 0xff;
    this._buf[offset + 2] = (u >>> 16) & 0xff;
    this._buf[offset + 3] = (u >>> 24) & 0xff;
  }
}

// ─── BitReader ──────────────────────────────────────────────────────────────

export class BitReader {
  private _bytes: Uint8Array;
  private _byteOffset = 0;
  private _bitOffset = 0; // 0 = MSB of current byte, 7 = LSB

  constructor(bytes: Uint8Array) {
    this._bytes = bytes;
  }

  get offset(): number {
    return this._byteOffset;
  }

  get bitOffset(): number {
    return this._bitOffset;
  }

  /**
   * Read nBits bits as an unsigned value, MSB-first.
   */
  readBits(nBits: number): number {
    if (nBits === 0) return 0;
    let result = 0;
    let bitsLeft = nBits;

    while (bitsLeft > 0) {
      if (this._byteOffset >= this._bytes.length) {
        throw new RangeError(`BitReader: read past end of buffer at offset ${this._byteOffset}`);
      }
      const currentByte = this._bytes[this._byteOffset]!;
      const bitsAvailable = 8 - this._bitOffset;
      const take = Math.min(bitsLeft, bitsAvailable);
      // Extract `take` bits starting at _bitOffset from the MSB
      const shift = bitsAvailable - take;
      const bits = (currentByte >>> shift) & ((1 << take) - 1);
      result = (result << take) | bits;
      this._bitOffset += take;
      bitsLeft -= take;
      if (this._bitOffset === 8) {
        this._byteOffset++;
        this._bitOffset = 0;
      }
    }
    return result >>> 0;
  }

  /** Unsigned — alias for readBits. */
  readUB(nBits: number): number {
    return this.readBits(nBits);
  }

  /**
   * Read nBits bits as a signed two's-complement value.
   */
  readSB(nBits: number): number {
    if (nBits === 0) return 0;
    const raw = this.readBits(nBits); // unsigned
    // Sign-extend with plain arithmetic: `1 << 31` is negative in JavaScript, so shifting
    // the sign bit for a 31- or 32-bit field used to decode -2^30 as 3221225472.
    const half = 2 ** (nBits - 1);
    return raw >= half ? raw - 2 * half : raw;
  }

  /**
   * Discard remaining bits in the current byte to align to the next byte boundary.
   */
  alignByte(): void {
    if (this._bitOffset > 0) {
      this._byteOffset++;
      this._bitOffset = 0;
    }
  }

  readUI8(): number {
    this.alignByte();
    if (this._byteOffset >= this._bytes.length) {
      throw new RangeError(`BitReader: readUI8 past end at offset ${this._byteOffset}`);
    }
    return this._bytes[this._byteOffset++]!;
  }

  readUI16LE(): number {
    this.alignByte();
    const lo = this._bytes[this._byteOffset++]!;
    const hi = this._bytes[this._byteOffset++]!;
    return (lo | (hi << 8)) >>> 0;
  }

  readUI32LE(): number {
    this.alignByte();
    const b0 = this._bytes[this._byteOffset++]!;
    const b1 = this._bytes[this._byteOffset++]!;
    const b2 = this._bytes[this._byteOffset++]!;
    const b3 = this._bytes[this._byteOffset++]!;
    return ((b0 | (b1 << 8) | (b2 << 16) | (b3 << 24)) >>> 0);
  }

  readSI32LE(): number {
    return this.readUI32LE() | 0; // reinterpret as signed 32-bit
  }

  readBytes(n: number): Uint8Array {
    this.alignByte();
    const slice = this._bytes.slice(this._byteOffset, this._byteOffset + n);
    this._byteOffset += n;
    return slice;
  }

  /** Read a null-terminated ASCII/UTF-8 string. */
  readStringZ(): string {
    this.alignByte();
    const chars: number[] = [];
    while (this._byteOffset < this._bytes.length) {
      const b = this._bytes[this._byteOffset++]!;
      if (b === 0) break;
      chars.push(b);
    }
    return String.fromCharCode(...chars);
  }

  /** Peek at remaining bytes without advancing. */
  get remaining(): number {
    return this._bytes.length - this._byteOffset;
  }
}
