/**
 * The registry name rule (internal): Plugins, Components, Resources, Events, System keys and labels
 * are camelCase, `/^[a-z][a-zA-Z0-9]*$/` (§3.8). A Component may not be named `id`.
 *
 * @module
 */

import { coreErrors } from "../errors/core_errors.ts";

/** camelCase, starting with a lowercase letter, letters and digits only (no dots). */
export const NAME_PATTERN = /^[a-z][a-zA-Z0-9]*$/;

/** True when `name` follows the registry name rule. */
export function isValidName(name: unknown): name is string {
  return typeof name === "string" && NAME_PATTERN.test(name);
}

/**
 * Throw TAE1004 unless `name` follows the name rule. `kind` is the word used in the message
 * ("Component", "Resource", "Plugin", ...). Component names may also not be `id`.
 */
export function assertValidName(kind: string, name: unknown): void {
  const invalid = !isValidName(name) || (kind === "Component" && name === "id");
  if (invalid) throw coreErrors.invalidName({ kind, name: String(name) });
}
