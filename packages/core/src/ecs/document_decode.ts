/**
 * The decode half of the document codec (M04 §4.5): document form -> a copy whose entity fields are
 * null, ready for `createData`. Reference strings are reported through `onRef` with their field
 * path; runtime fields in "authored" documents are problems. Internal module; the public entry point
 * is `decodeComponentData` in `document_codec.ts`.
 *
 * @module
 */

import type { ValidationProblem } from "../errors/toyart_error.ts";
import { cloneUnknown, isPlainObject, join, setOwnValue } from "./field_value_helpers.ts";
import { assertNever, type FieldDef, type Fields } from "./schema.ts";

/** Everything one decode walk needs. */
export interface DecodeState {
  readonly onRef: (fieldPath: readonly (string | number)[], ref: string) => void;
  readonly problems: ValidationProblem[];
  /** Report `runtime` fields (the "authored" purpose). */
  readonly rejectRuntime: boolean;
}

/**
 * A copy of `value` (an object of `fields`) with entity references replaced by null. Keys the
 * schema does not declare are copied, so validation reports them with a did-you-mean.
 */
export function decodeFields(
  fields: Fields,
  value: Record<string, unknown>,
  fieldPath: readonly (string | number)[],
  path: string,
  state: DecodeState,
  skipKey: string | undefined,
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const key of Object.keys(value)) {
    const item = value[key];
    if (item === undefined) continue;
    if (key === skipKey || !Object.hasOwn(fields, key)) {
      setOwnValue(out, key, cloneUnknown(item));
      continue;
    }
    const def = fields[key];
    const at = join(path, key);
    if (state.rejectRuntime && def.runtime === true) {
      state.problems.push({
        path: at,
        message: `"${key}" is a runtime field; authored documents never hold runtime state`,
        expected: "no runtime fields",
        received: `"${key}"`,
      });
      continue;
    }
    setOwnValue(out, key, decodeValue(def, item, [...fieldPath, key], at, state));
  }
  return out;
}

/** The decoded copy of one field value. Values of the wrong shape are kept for validation to report. */
function decodeValue(
  def: FieldDef,
  value: unknown,
  fieldPath: readonly (string | number)[],
  path: string,
  state: DecodeState,
): unknown {
  switch (def.kind) {
    case "entity":
      if (typeof value === "string") {
        state.onRef(fieldPath, value);
        return null;
      }
      return value;
    case "list":
      if (!Array.isArray(value)) return value;
      return value.map((item, i) =>
        decodeValue(def.item, item, [...fieldPath, i], `${path}[${i}]`, state)
      );
    case "object":
      return isPlainObject(value)
        ? decodeFields(def.fields, value, fieldPath, path, state, undefined)
        : value;
    case "record": {
      if (!isPlainObject(value)) return value;
      const out: Record<string, unknown> = {};
      for (const key of Object.keys(value)) {
        if (value[key] === undefined) continue;
        setOwnValue(
          out,
          key,
          decodeValue(def.value, value[key], [...fieldPath, key], join(path, key), state),
        );
      }
      return out;
    }
    case "variant": {
      if (!isPlainObject(value)) return value;
      const caseName = Object.hasOwn(value, def.tag) ? value[def.tag] : def.default;
      if (typeof caseName !== "string" || !Object.hasOwn(def.cases, caseName)) {
        return cloneUnknown(value);
      }
      const body = decodeFields(def.cases[caseName], value, fieldPath, path, state, def.tag);
      if (Object.hasOwn(value, def.tag)) setOwnValue(body, def.tag, caseName);
      return body;
    }
    case "optional":
      return value === undefined ? value : decodeValue(def.field, value, fieldPath, path, state);
    case "number":
    case "integer":
    case "tick":
    case "boolean":
    case "string":
    case "enum":
    case "literal":
    case "color":
    case "hex":
    case "vec2":
    case "vec3":
    case "quat":
    case "range":
      return cloneUnknown(value);
    default:
      return assertNever(def);
  }
}
