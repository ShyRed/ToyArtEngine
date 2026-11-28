/**
 * Turning normalization problems into one thrown error (M04 §3.3): the code of the first problem
 * decides between TAE7210 (a limit) and TAE7208 (a non-JSON value); every problem is attached.
 *
 * Internal module.
 *
 * @module
 */

import type { ToyArtError, ValidationProblem } from "@toyart/core";
import { assetsErrors } from "../assets_errors.ts";

const LIMIT_MESSAGE = /^TAE7210: limit (\w+) /;

/** The error to throw for normalization problems (at least one), with every problem attached. */
export function documentValueError(
  problems: readonly ValidationProblem[],
  file?: string,
): ToyArtError {
  const first = problems[0];
  const limit = LIMIT_MESSAGE.exec(first.message);
  if (limit !== null) {
    return assetsErrors.documentLimitExceeded({
      ...(file === undefined ? {} : { file }),
      limit: limit[1],
      value: Number(first.received ?? Number.NaN),
      path: first.path,
    }, problems);
  }
  return assetsErrors.nonSerializableValue({
    path: first.path === "" ? "the root" : first.path,
    value: first.received ?? "not a JSON value",
  }, problems);
}
