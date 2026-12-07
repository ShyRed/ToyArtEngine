/**
 * Flag and Signal names (M16 contract §3.4, §7): camelCase segments joined by dots, at most 64
 * characters (TAE9038 elsewhere for a name that fails).
 *
 * @module
 */

/** `^[a-z][A-Za-z0-9]*(\.[a-z][A-Za-z0-9]*)*$`; the 64-character limit is {@link MAX_FLAG_NAME_LENGTH}. */
export const FLAG_NAME_PATTERN: RegExp = /^[a-z][A-Za-z0-9]*(\.[a-z][A-Za-z0-9]*)*$/;

/** Longest Flag or Signal name. */
export const MAX_FLAG_NAME_LENGTH = 64;

/** True when `name` is a valid Flag or Signal name (pattern and length). */
export function isFlagName(name: unknown): name is string {
  return typeof name === "string" && name.length <= MAX_FLAG_NAME_LENGTH &&
    FLAG_NAME_PATTERN.test(name);
}
