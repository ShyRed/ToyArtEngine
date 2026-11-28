/**
 * Content hashes of Asset files (M04 §10.3): `"sha256-" + 64 lower-case hex` of the file bytes,
 * computed with `crypto.subtle` (browsers, Deno and the Vite content plugin).
 *
 * Internal module.
 *
 * @module
 */

/** The manifest `hash` rule. */
export const CONTENT_HASH_PATTERN: RegExp = /^sha256-[0-9a-f]{64}$/;

/** `"sha256-" + hex` of the bytes. */
export async function contentHash(bytes: ArrayBuffer | Uint8Array): Promise<string> {
  const view = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const digest = new Uint8Array(
    await crypto.subtle.digest("SHA-256", view as Uint8Array<ArrayBuffer>),
  );
  let hex = "";
  for (let i = 0; i < digest.length; i++) hex += digest[i].toString(16).padStart(2, "0");
  return `sha256-${hex}`;
}
