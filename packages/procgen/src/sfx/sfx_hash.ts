/**
 * `hashSamples` (M14 contract §9.2): a short fingerprint of rendered samples for tests and the e2e
 * automation, which compare a browser render with a Deno render of the same preset and seed.
 *
 * @module
 */

const FNV_OFFSET = 0x811c9dc5;
const FNV_PRIME = 0x01000193;

/**
 * 32-bit FNV-1a over the Float32 bit patterns of `samples`, each pattern fed as its four bytes
 * from least to most significant (independent of the platform's byte order); 8 lowercase hex digits.
 */
export function hashSamples(samples: Float32Array): string {
  const bits = new Uint32Array(samples.buffer, samples.byteOffset, samples.length);
  let hash = FNV_OFFSET;
  for (let i = 0; i < bits.length; i++) {
    const word = bits[i];
    hash = Math.imul(hash ^ (word & 0xff), FNV_PRIME);
    hash = Math.imul(hash ^ ((word >>> 8) & 0xff), FNV_PRIME);
    hash = Math.imul(hash ^ ((word >>> 16) & 0xff), FNV_PRIME);
    hash = Math.imul(hash ^ (word >>> 24), FNV_PRIME);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}
