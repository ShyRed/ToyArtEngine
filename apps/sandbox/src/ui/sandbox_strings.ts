/**
 * Asset IDs of the sandbox String Tables (`content/strings/*.strings.json`, M05 contract §16.6),
 * listed in the sandbox Project Definition so the ui Plugin loads them before the first Frame.
 *
 * @module
 */

/** English String Table (also the sandbox's default locale and last fallback). */
export const SANDBOX_STRINGS_EN = "data.strings-en";
/** German String Table. */
export const SANDBOX_STRINGS_DE = "data.strings-de";
/** Every sandbox String Table, default locale first. */
export const SANDBOX_STRINGS: readonly string[] = [SANDBOX_STRINGS_EN, SANDBOX_STRINGS_DE];
