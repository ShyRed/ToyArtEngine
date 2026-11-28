/**
 * Normalization of document values (M04 §3.3, D1, D16): the one data model every document follows
 * before any migration, merge or lookup.
 *
 * Problems carry their code at the start of the message ("TAE7208: ...", "TAE7210: ..."), because
 * `loadDocument` reports them inside one TAE7201 and the binary decoder and `formatDocument` throw
 * the code of the first one.
 *
 * @module
 */

import { joinDocumentPath, type ValidationProblem } from "@toyart/core";
import { DEFAULT_DOCUMENT_LIMITS, type DocumentLimits } from "./document_limits.ts";

/** Options of {@link normalizeDocumentValue}. */
export interface NormalizeOptions {
  /**
   * "error" (default): NaN and ±Infinity push TAE7208. "string": they become "NaN", "Infinity",
   * "-Infinity" and their paths are appended to `nonFinitePaths` (only dumpWorld with purpose "dump"
   * passes this, §5.5).
   */
  readonly nonFinite?: "error" | "string";
  readonly nonFinitePaths?: string[];
  /**
   * "zero" (default): -0 becomes 0. "path": -0 becomes 0 and its path is appended to
   * `negativeZeroPaths` (the `save` and `dump` purposes pass this, §5.3), so loading restores -0.
   */
  readonly negativeZero?: "zero" | "path";
  readonly negativeZeroPaths?: string[];
  /** Default DEFAULT_DOCUMENT_LIMITS. */
  readonly limits?: DocumentLimits;
}

/** Object keys no document may hold anywhere (D16). */
const BANNED_KEYS: ReadonlySet<string> = new Set(["__proto__", "constructor", "prototype"]);

/** A container whose copy exists but whose children are still to copy. */
interface PendingContainer {
  readonly source: Record<string, unknown> | unknown[];
  readonly copy: Record<string, unknown> | unknown[];
  readonly path: string;
  readonly depth: number;
  /** Object keys (null for arrays) and the next child to copy: a frame of the explicit stack. */
  readonly keys: readonly string[] | null;
  next: number;
}

/** Everything one walk needs. */
interface Walk {
  readonly problems: ValidationProblem[];
  readonly options: NormalizeOptions;
  readonly limits: DocumentLimits;
  readonly pending: PendingContainer[];
}

/** Returned for a value that has a problem and is left out of the copy. */
const SKIP: unique symbol = Symbol("skip");

/**
 * Returns a normalized deep copy: `-0` -> 0 (see negativeZero), keys with `undefined` dropped,
 * arrays and plain objects only. Iterative (no recursion), so a deep value cannot overflow the
 * stack; depth, key and string limits are checked as it walks (TAE7210). Pushes TAE7208 problems
 * (path) for functions, symbols, bigint, typed arrays, Map, Set, Date, class instances, the object
 * keys "__proto__", "constructor" and "prototype" (D16), strings that are not well formed
 * (`!text.isWellFormed()`, a lone surrogate), integral numbers outside ±(2^53 − 1) and (unless
 * options.nonFinite is "string") NaN and ±Infinity.
 *
 * `undefined` inside an array is TAE7208 too (JSON would turn it into null silently). A root
 * object's `entities` array longer than `limits.maxEntitiesPerDocument` is TAE7210.
 */
export function normalizeDocumentValue(
  value: unknown,
  problems: ValidationProblem[],
  path?: string,
  options?: NormalizeOptions,
): unknown {
  const walk: Walk = {
    problems,
    options: options ?? {},
    limits: options?.limits ?? DEFAULT_DOCUMENT_LIMITS,
    pending: [],
  };
  const root = copyValue(walk, value, path ?? "", undefined, 0, false);
  // Depth-first, children in order: problems and recorded paths follow document order.
  while (walk.pending.length > 0) {
    const top = walk.pending[walk.pending.length - 1];
    if (!copyNextChild(walk, top)) walk.pending.pop();
  }
  return root === SKIP ? undefined : root;
}

/**
 * "a.b" / "b" / "a[3]" / 'a["x.y"]': the path of a child, built only when needed (problems,
 * containers); keys are written as core's `joinDocumentPath` writes them.
 */
function childPath(parent: string, key: string | number): string {
  if (typeof key === "number") return `${parent}[${key}]`;
  return joinDocumentPath(parent, key);
}

function nonSerializable(walk: Walk, path: string, what: string): typeof SKIP {
  walk.problems.push({
    path,
    message: `TAE7208: ${what} is not a JSON value`,
    expected: "a JSON value",
    received: what,
  });
  return SKIP;
}

function limitExceeded(
  walk: Walk,
  path: string,
  limit: keyof DocumentLimits,
  value: number,
): typeof SKIP {
  walk.problems.push({
    path,
    message: `TAE7210: limit ${limit} (${walk.limits[limit]}) exceeded: ${value}`,
    expected: `at most ${walk.limits[limit]}`,
    received: String(value),
  });
  return SKIP;
}

/**
 * The normalized copy of one value: primitives at once; containers are created empty and queued.
 * The value's path is `childPath(parentPath, key)` (or `parentPath` itself for the root, key
 * undefined), built only when a problem or a recorded path needs it. `isEntities` marks the root
 * object's `entities` array (maxEntitiesPerDocument).
 */
function copyValue(
  walk: Walk,
  value: unknown,
  parentPath: string,
  key: string | number | undefined,
  depth: number,
  isEntities: boolean,
): unknown {
  const pathOf = (): string => (key === undefined ? parentPath : childPath(parentPath, key));
  switch (typeof value) {
    case "string":
      if (value.length > walk.limits.maxStringLength) {
        return limitExceeded(walk, pathOf(), "maxStringLength", value.length);
      }
      return value.isWellFormed()
        ? value
        : nonSerializable(walk, pathOf(), "a string with a lone surrogate");
    case "number":
      return normalizeNumber(walk, value, pathOf);
    case "boolean":
      return value;
    case "undefined":
      return nonSerializable(walk, pathOf(), "undefined");
    case "bigint":
      return nonSerializable(walk, pathOf(), "a bigint");
    case "symbol":
      return nonSerializable(walk, pathOf(), "a symbol");
    case "function":
      return nonSerializable(walk, pathOf(), "a function");
    default:
      return value === null
        ? null
        : startContainer(walk, value as object, pathOf(), depth, isEntities);
  }
}

/** -0, non-finite and unsafe integral numbers (the rest pass unchanged). */
function normalizeNumber(walk: Walk, value: number, pathOf: () => string): unknown {
  if (!Number.isFinite(value)) {
    const spelled = Number.isNaN(value) ? "NaN" : value > 0 ? "Infinity" : "-Infinity";
    if (walk.options.nonFinite === "string") {
      walk.options.nonFinitePaths?.push(pathOf());
      return spelled;
    }
    return nonSerializable(walk, pathOf(), spelled);
  }
  if (value === 0 && Object.is(value, -0)) {
    if (walk.options.negativeZero === "path") walk.options.negativeZeroPaths?.push(pathOf());
    return 0;
  }
  if (!Number.isSafeInteger(value) && Number.isInteger(value)) {
    return nonSerializable(walk, pathOf(), `the unsafe integer ${value}`);
  }
  return value;
}

/** What a non-plain object is, for TAE7208 messages; undefined for arrays and plain objects. */
function describeObject(value: object): string | undefined {
  if (Array.isArray(value)) return undefined;
  const prototype = Object.getPrototypeOf(value);
  if (prototype === Object.prototype || prototype === null) return undefined;
  if (ArrayBuffer.isView(value) || value instanceof ArrayBuffer) return "a typed array or buffer";
  if (value instanceof Map) return "a Map";
  if (value instanceof Set) return "a Set";
  if (value instanceof Date) return "a Date";
  return "a class instance";
}

/** Check a container's own limits, create its empty copy and queue its children. */
function startContainer(
  walk: Walk,
  value: object,
  path: string,
  depth: number,
  isEntities: boolean,
): unknown {
  const unsupported = describeObject(value);
  if (unsupported !== undefined) return nonSerializable(walk, path, unsupported);
  if (depth + 1 > walk.limits.maxDepth) return limitExceeded(walk, path, "maxDepth", depth + 1);
  if (Array.isArray(value)) {
    if (value.length > walk.limits.maxKeysPerObject) {
      return limitExceeded(walk, path, "maxKeysPerObject", value.length);
    }
    if (isEntities && value.length > walk.limits.maxEntitiesPerDocument) {
      return limitExceeded(walk, path, "maxEntitiesPerDocument", value.length);
    }
    const copy: unknown[] = new Array(value.length);
    walk.pending.push({ source: value, copy, path, depth: depth + 1, keys: null, next: 0 });
    return copy;
  }
  const keys = Object.keys(value);
  if (keys.length > walk.limits.maxKeysPerObject) {
    return limitExceeded(walk, path, "maxKeysPerObject", keys.length);
  }
  const copy: Record<string, unknown> = {};
  walk.pending.push({
    source: value as Record<string, unknown>,
    copy,
    path,
    depth: depth + 1,
    keys,
    next: 0,
  });
  return copy;
}

/**
 * Copy the next child of a stack frame; false when the frame is done. A container child pushes its
 * own frame, which the loop continues with before this frame's later children.
 */
function copyNextChild(walk: Walk, frame: PendingContainer): boolean {
  const { source, copy, path, depth, keys } = frame;
  if (keys === null) {
    const items = source as unknown[];
    if (frame.next >= items.length) return false;
    const i = frame.next++;
    const copied = copyValue(walk, items[i], path, i, depth, false);
    (copy as unknown[])[i] = copied === SKIP ? null : copied;
    return true;
  }
  if (frame.next >= keys.length) return false;
  const key = keys[frame.next++];
  const child = (source as Record<string, unknown>)[key];
  if (child === undefined) return true; // undefined keys are dropped
  if (key.length > walk.limits.maxStringLength) {
    limitExceeded(walk, childPath(path, key), "maxStringLength", key.length);
    return true;
  }
  if (BANNED_KEYS.has(key)) {
    nonSerializable(walk, childPath(path, key), `the key "${key}"`);
    return true;
  }
  if (!key.isWellFormed()) {
    nonSerializable(walk, childPath(path, key), "a key with a lone surrogate");
    return true;
  }
  const copied = copyValue(walk, child, path, key, depth, depth === 1 && key === "entities");
  // Banned keys never get here, so plain assignment cannot reach a prototype setter.
  if (copied !== SKIP) (copy as Record<string, unknown>)[key] = copied;
  return true;
}
