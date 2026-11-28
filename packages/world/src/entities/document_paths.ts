/**
 * Dotted document paths (M04 §5.3, §5.5): the `negativeZero` and `nonFinite` lists of Saves and
 * World dumps name values like `entities[4].lean.angleDeg` or `entities[2].tweens.list[0].elapsed`.
 * Loading writes `-0` (and non-finite numbers) back at those paths before decoding. Internal module.
 *
 * @module
 */

/** One step of a document path: an object key or an array index. */
export type PathStep = string | number;

/**
 * The steps of a dotted path: `entities[4].lean.angleDeg` -> ["entities", 4, "lean", "angleDeg"].
 * A key holding `.`, `[`, `]` or `"` is a quoted step (`scores["a.b"]`, written by core's
 * `joinDocumentPath`). Returns null for text that is not a path of this form.
 */
export function parseDocumentPath(path: string): PathStep[] | null {
  const steps: PathStep[] = [];
  const pattern = /([^.[\]"]+)|\[(\d+)\]|\[("(?:[^"\\]|\\.)*")\]|\./g;
  let expectKey = true;
  let consumed = 0;
  for (const match of path.matchAll(pattern)) {
    if (match.index !== consumed) return null;
    consumed += match[0].length;
    if (match[1] !== undefined) {
      if (!expectKey) return null;
      steps.push(match[1]);
      expectKey = false;
    } else if (match[2] !== undefined) {
      if (steps.length === 0) return null;
      steps.push(Number(match[2]));
      expectKey = false;
    } else if (match[3] !== undefined) {
      if (steps.length > 0 && expectKey) return null;
      steps.push(JSON.parse(match[3]) as string);
      expectKey = false;
    } else {
      if (expectKey) return null;
      expectKey = true;
    }
  }
  return consumed === path.length && steps.length > 0 && !expectKey ? steps : null;
}

/**
 * Replace the value at `path` inside `root` (plain objects and arrays, mutated in place) with
 * `replace(current)`. Missing steps and own-property checks keep hostile paths from writing
 * anywhere but existing values. Returns true when a value was replaced.
 */
export function replaceAtPath(
  root: unknown,
  path: string,
  replace: (current: unknown) => unknown,
): boolean {
  const steps = parseDocumentPath(path);
  if (steps === null) return false;
  let target: unknown = root;
  for (let i = 0; i < steps.length - 1; i++) {
    target = stepInto(target, steps[i]);
    if (target === undefined) return false;
  }
  const last = steps[steps.length - 1];
  if (Array.isArray(target) && typeof last === "number" && last < target.length) {
    target[last] = replace(target[last]);
    return true;
  }
  if (isRecord(target) && typeof last === "string" && Object.hasOwn(target, last)) {
    target[last] = replace(target[last]);
    return true;
  }
  return false;
}

/** The child of `value` at `step`, or undefined. */
function stepInto(value: unknown, step: PathStep): unknown {
  if (Array.isArray(value)) return typeof step === "number" ? value[step] : undefined;
  if (isRecord(value) && typeof step === "string" && Object.hasOwn(value, step)) {
    return value[step];
  }
  return undefined;
}

/** True for a plain object (not an array, not null). */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** A deep copy of a JSON value (documents are frozen; loading rewrites copies). */
export function cloneJson<T>(value: T): T {
  if (Array.isArray(value)) return value.map(cloneJson) as T;
  if (isRecord(value)) {
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(value)) {
      Object.defineProperty(out, key, {
        value: cloneJson(value[key]),
        enumerable: true,
        writable: true,
        configurable: true,
      });
    }
    return out as T;
  }
  return value;
}
