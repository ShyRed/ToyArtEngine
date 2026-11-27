/**
 * MurmurHash3_x86_32 and its fmix32 finalizer (CORE-10, §9.2 of the M01 contract).
 *
 * Everything is 32-bit integer arithmetic (`Math.imul`, shifts, rotates), so the results are
 * bit-identical to `ToyArtEngine.Server.Generation.MurmurHash3` in C#.
 *
 * @module
 */

/** 32-bit rotate left, as an unsigned result. */
export function rotl32(x: number, k: number): number {
  return ((x << k) | (x >>> (32 - k))) >>> 0;
}

/** The murmur3 32-bit finalizer (a bijection on uint32). */
export function fmix32(h: number): number {
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return h >>> 0;
}

/** Scrambles one 4-byte block (or the zero-padded tail) before it is mixed into the hash. */
function scrambleBlock(k: number): number {
  k = Math.imul(k, 0xcc9e2d51);
  k = rotl32(k, 15);
  return Math.imul(k, 0x1b873593);
}

/**
 * Mixes one little-endian 4-byte block into the running hash `h` and returns the new hash.
 * `deriveSeed` streams its words through this, so it never builds a byte buffer.
 */
export function murmur3MixBlock(h: number, block: number): number {
  h ^= scrambleBlock(block);
  h = rotl32(h, 13);
  return (Math.imul(h, 5) + 0xe6546b64) >>> 0;
}

/** Final step: folds in the total byte length and applies {@link fmix32}. */
export function murmur3Finish(h: number, byteLength: number): number {
  return fmix32(h ^ byteLength);
}

/** MurmurHash3_x86_32 (standard; matches the published vectors in §9.5). */
export function murmur3(bytes: Uint8Array, seed: number): number {
  let h = seed >>> 0;
  const blockCount = bytes.length >>> 2;
  for (let i = 0; i < blockCount; i++) {
    const o = i * 4;
    const block = bytes[o] | (bytes[o + 1] << 8) | (bytes[o + 2] << 16) | (bytes[o + 3] << 24);
    h = murmur3MixBlock(h, block);
  }

  // The 1 to 3 trailing bytes are scrambled like a block but not rotated into the hash.
  // (The reference's fall-through switch is written as ifs: noFallthroughCasesInSwitch is on.)
  const tail = blockCount * 4;
  const tailLength = bytes.length & 3;
  if (tailLength > 0) {
    let k = bytes[tail];
    if (tailLength > 1) k |= bytes[tail + 1] << 8;
    if (tailLength > 2) k |= bytes[tail + 2] << 16;
    h ^= scrambleBlock(k);
  }
  return murmur3Finish(h, bytes.length);
}
