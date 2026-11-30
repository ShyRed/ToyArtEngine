/**
 * JSON values as flat maps of leaf paths, for document diffs and merges (M08 §12.3). A leaf is a
 * primitive, an array (compared whole) or an empty object. Internal module.
 *
 * @module
 */

/** One leaf: its key path and value. */
export interface FlatLeaf {
  readonly path: readonly string[];
  readonly value: unknown;
}

/** Leaves by a key that cannot collide (`JSON.stringify(path)`), in document order. */
export type FlatValues = Map<string, FlatLeaf>;

/** The leaves of `value` below `prefix`. */
export function flatten(value: unknown, prefix: readonly string[] = []): FlatValues {
  const out: FlatValues = new Map();
  const visit = (current: unknown, path: readonly string[]): void => {
    if (isPlainObject(current) && Object.keys(current).length > 0) {
      for (const key of Object.keys(current)) {
        if (current[key] !== undefined) visit(current[key], [...path, key]);
      }
      return;
    }
    out.set(JSON.stringify(path), { path, value: current });
  };
  visit(value, prefix);
  return out;
}

/** Builds an object back from leaves (later leaves win; an empty path is ignored). */
export function unflatten(leaves: Iterable<FlatLeaf>): Record<string, unknown> {
  const root: Record<string, unknown> = {};
  for (const { path, value } of leaves) {
    if (path.length === 0) continue;
    let target = root;
    for (let i = 0; i < path.length - 1; i++) {
      const key = path[i];
      if (!isPlainObject(target[key])) {
        Object.defineProperty(target, key, {
          value: {},
          enumerable: true,
          writable: true,
          configurable: true,
        });
      }
      target = target[key] as Record<string, unknown>;
    }
    Object.defineProperty(target, path[path.length - 1], {
      value: structuredClone(value),
      enumerable: true,
      writable: true,
      configurable: true,
    });
  }
  return root;
}

/** Equal JSON values (object key order ignored). */
export function sameValue(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (Array.isArray(a) && Array.isArray(b)) {
    return a.length === b.length && a.every((item, index) => sameValue(item, b[index]));
  }
  if (isPlainObject(a) && isPlainObject(b)) {
    const keys = Object.keys(a);
    return keys.length === Object.keys(b).length &&
      keys.every((key) => Object.hasOwn(b, key) && sameValue(a[key], b[key]));
  }
  return false;
}

/** A plain JSON object (not null, not an array). */
export function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
