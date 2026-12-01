/**
 * Decode limits of the wire codec (M09 contract §4.1, SEC-03).
 *
 * @module
 */

/** Limits a decoder enforces before any field is looked at. */
export interface WireLimits {
  /** Largest whole message in bytes. */
  readonly maxBytes: number;
  /** Deepest nesting of arrays and maps, the envelope included. */
  readonly maxDepth: number;
}

/** The limits the realtime client decodes server messages with (TUNED). */
export const CLIENT_DECODE_LIMITS: WireLimits = Object.freeze({
  maxBytes: 4 * 1024 * 1024,
  maxDepth: 16,
});

/** `CLIENT_DECODE_LIMITS` with the given keys replaced. */
export function resolveWireLimits(limits?: Partial<WireLimits>): WireLimits {
  if (limits === undefined) return CLIENT_DECODE_LIMITS;
  return {
    maxBytes: limits.maxBytes ?? CLIENT_DECODE_LIMITS.maxBytes,
    maxDepth: limits.maxDepth ?? CLIENT_DECODE_LIMITS.maxDepth,
  };
}
