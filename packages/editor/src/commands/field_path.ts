/**
 * Field paths inside one Component's data (M08 §5, §10): `position.x`, `items[2].value`,
 * `scores["a.b"]` (the form core's `joinDocumentPath` writes). Used by `setFieldCommand`, the
 * inspector model and the `data-editor-field` attribute.
 *
 * @module
 */

import type { FieldDef, Fields } from "@toyart/core";

/** One step of a field path: an object key or a list index. */
export type FieldPathStep = string | number;

/**
 * The steps of a field path ("items[2].value" -> ["items", 2, "value"]); null when `path` is not
 * a field path. The empty path is the Component itself ([]).
 */
export function parseFieldPath(path: string): FieldPathStep[] | null {
  if (path === "") return [];
  const steps: FieldPathStep[] = [];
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
      steps.push(JSON.parse(match[3]) as string);
      expectKey = false;
    } else {
      if (expectKey) return null;
      expectKey = true;
    }
  }
  return consumed === path.length && !expectKey ? steps : null;
}

/** Appends a key to a path, quoting keys that hold `.`, `[`, `]` or `"`. */
export function joinFieldPath(path: string, key: string | number): string {
  if (typeof key === "number") return `${path}[${key}]`;
  if (!/^[^.[\]"]+$/.test(key)) return `${path}[${JSON.stringify(key)}]`;
  return path === "" ? key : `${path}.${key}`;
}

/** The value at `steps` (own properties only), or undefined. */
export function valueAtPath(root: unknown, steps: readonly FieldPathStep[]): unknown {
  let current: unknown = root;
  for (const step of steps) {
    if (typeof current !== "object" || current === null) return undefined;
    if (!Object.hasOwn(current, step)) return undefined;
    current = (current as Record<string | number, unknown>)[step];
  }
  return current;
}

/**
 * Writes `value` at `steps` inside `root` (mutated in place); `undefined` deletes an optional key.
 * Returns false when a parent step is missing.
 */
export function writeAtPath(
  root: Record<string, unknown>,
  steps: readonly FieldPathStep[],
  value: unknown,
): boolean {
  if (steps.length === 0) return false;
  let target: unknown = root;
  for (let i = 0; i < steps.length - 1; i++) {
    if (typeof target !== "object" || target === null || !Object.hasOwn(target, steps[i])) {
      return false;
    }
    target = (target as Record<string | number, unknown>)[steps[i]];
  }
  if (typeof target !== "object" || target === null) return false;
  const last = steps[steps.length - 1];
  const record = target as Record<string | number, unknown>;
  if (value === undefined && !Array.isArray(target)) delete record[last];
  else record[last] = value;
  return true;
}

/**
 * The field definition at `steps` of a schema (lists, records, variants and optionals followed);
 * null when the path leaves the schema. `data` resolves variant cases by their tag.
 */
export function fieldAtPath(
  fields: Fields,
  steps: readonly FieldPathStep[],
  data?: unknown,
): FieldDef | null {
  if (steps.length === 0) return null;
  const first = steps[0];
  if (typeof first !== "string" || !Object.hasOwn(fields, first)) return null;
  let def: FieldDef = fields[first];
  let value = valueAtPath(data, [first]);
  for (let i = 1; i < steps.length; i++) {
    const step = steps[i];
    while (def.kind === "optional") def = def.field;
    const next = childField(def, step, value);
    if (next === null) return null;
    def = next;
    value = valueAtPath(value, [step]);
  }
  return def;
}

/** The field one step below `def`, or null. */
function childField(def: FieldDef, step: FieldPathStep, value: unknown): FieldDef | null {
  switch (def.kind) {
    case "list":
      return typeof step === "number" ? def.item : null;
    case "object":
      return typeof step === "string" && Object.hasOwn(def.fields, step) ? def.fields[step] : null;
    case "record":
      return typeof step === "string" ? def.value : null;
    case "variant": {
      if (typeof step !== "string") return null;
      if (step === def.tag) return { kind: "enum", values: Object.keys(def.cases), default: "" };
      const tag = valueAtPath(value, [def.tag]);
      const name = typeof tag === "string" && Object.hasOwn(def.cases, tag) ? tag : def.default;
      const fields = def.cases[name];
      return Object.hasOwn(fields, step) ? fields[step] : null;
    }
    case "vec2":
    case "vec3":
    case "quat":
      return typeof step === "string" && step.length === 1 && "xyzw".includes(step)
        ? { kind: "number", default: 0 }
        : null;
    case "range":
      return step === 0 || step === 1 ? { kind: "number", default: 0 } : null;
    default:
      return null;
  }
}
