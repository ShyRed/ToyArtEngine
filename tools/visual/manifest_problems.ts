/**
 * The problem collector of the visual manifest parser (`visual_manifest.ts`): readers that record
 * every problem with its path instead of stopping at the first.
 *
 * @module
 */

/** A parsed JSON object. */
export type Json = Record<string, unknown>;

/** True for a plain JSON object. */
export function isObject(value: unknown): value is Json {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Collects problems while reading the manifest. */
export class Problems {
  readonly list: string[] = [];

  add(path: string, message: string): void {
    this.list.push(`${path}: ${message}`);
  }

  /** `value` as an object with only `keys` (an empty object and a problem otherwise). */
  object(value: unknown, path: string, keys: readonly string[]): Json {
    if (!isObject(value)) {
      this.add(path, "must be an object");
      return {};
    }
    for (const key of Object.keys(value)) {
      if (!keys.includes(key)) this.add(`${path}.${key}`, "unknown key");
    }
    return value;
  }

  positive(value: unknown, path: string, integer: boolean): number {
    const ok = typeof value === "number" && Number.isFinite(value) && value > 0 &&
      (!integer || Number.isInteger(value));
    if (!ok) this.add(path, `must be a positive ${integer ? "integer" : "number"}`);
    return value as number;
  }

  strings(value: unknown, path: string, nonEmpty: boolean): readonly string[] {
    if (!Array.isArray(value) || value.some((item) => typeof item !== "string")) {
      this.add(path, "must be an array of strings");
      return [];
    }
    if (nonEmpty && value.length === 0) this.add(path, "must not be empty");
    return value as string[];
  }

  /** An optional boolean. */
  optionalBoolean(value: unknown, path: string): void {
    if (value !== undefined && typeof value !== "boolean") this.add(path, "must be a boolean");
  }
}
