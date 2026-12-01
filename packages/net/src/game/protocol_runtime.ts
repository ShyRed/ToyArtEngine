/**
 * The helpers generated Game protocol code calls (`import { protocolRuntime as rt } from
 * "@toyart/net"`): the wire codec's field checks and readers, plus `parseRow` for data tables.
 * Exported from `@toyart/net` as the namespace `protocolRuntime` for generated code only; Game code
 * uses the descriptors instead.
 *
 * @module
 */

import { isToyArtError, type ValidationProblem } from "@toyart/core";

export {
  checkArray,
  checkBool,
  checkBytes,
  checkEnum,
  checkInt,
  checkNumber,
  checkObject,
  checkString,
  jsonArray,
  jsonBool,
  jsonBytes,
  jsonEnum,
  jsonField,
  jsonNumber,
  jsonObject,
  jsonString,
  readArrayLength,
  readEnum,
  requireStruct,
  takeNil,
} from "../wire/protocol_runtime.ts";
export { withPathSegment } from "../wire/wire_path.ts";

/**
 * Parses one data table row: `fromJson` then `check`. A wire codec error becomes one problem at
 * `path` plus the field path, and the row is null.
 */
export function parseRow<Row>(
  value: unknown,
  path: string,
  problems: ValidationProblem[],
  fromJson: (json: unknown) => Row,
  check: (row: Row) => void,
): Row | null {
  try {
    const row = fromJson(value);
    check(row);
    return row;
  } catch (error) {
    if (!isToyArtError(error, "TAE8107")) throw error;
    const details = error.details as { path?: unknown; reason?: unknown };
    const inner = typeof details.path === "string" ? details.path : "";
    const joined = inner === "" || path === ""
      ? path + inner
      : inner.startsWith("[")
      ? path + inner
      : `${path}.${inner}`;
    problems.push({
      path: joined,
      message: typeof details.reason === "string" ? details.reason : error.what,
    });
    return null;
  }
}
