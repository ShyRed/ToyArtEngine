/**
 * Deep freezing of plain style data, so a shared preset can never be mutated by accident.
 *
 * @module
 */

/**
 * Freezes `value` and every object and array inside it, in place, and returns it. Only for plain,
 * acyclic JSON-like data such as Style Presets.
 */
export function deepFreeze<T>(value: T): Readonly<T> {
  if (typeof value !== "object" || value === null) return value;
  for (const inner of Object.values(value)) deepFreeze(inner);
  return Object.freeze(value);
}
