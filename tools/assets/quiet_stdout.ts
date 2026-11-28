/**
 * Silences encoder console output (M04 §11.3): `ktx2-encoder` prints its log on every call, so each
 * encode runs with `console.log`/`console.info` replaced by a buffer, restored in `finally`. The
 * captured text goes into TAE7104 when an encode fails.
 *
 * @module
 */

import { assetsErrors } from "@toyart/assets";

/** The result of a quiet run plus everything it printed. */
export interface QuietResult<T> {
  readonly result: T;
  readonly output: string;
}

/** Text of console arguments, as console.log would join them. */
function joinArguments(values: readonly unknown[]): string {
  return values.map((value) => typeof value === "string" ? value : String(value)).join(" ");
}

/**
 * Runs `run` with console.log and console.info captured into `lines` and restored afterwards
 * (also when `run` throws). Calls never overlap: the importer encodes one file at a time.
 */
async function captured<T>(lines: string[], run: () => Promise<T>): Promise<T> {
  const original = { log: console.log, info: console.info };
  const capture = (...values: unknown[]) => {
    lines.push(joinArguments(values));
  };
  console.log = capture;
  console.info = capture;
  try {
    return await run();
  } finally {
    console.log = original.log;
    console.info = original.info;
  }
}

/** Runs `run` with console.log and console.info silenced; returns its result and the captured text. */
export async function withQuietStdout<T>(run: () => Promise<T>): Promise<QuietResult<T>> {
  const lines: string[] = [];
  const result = await captured(lines, run);
  return { result, output: lines.join("\n") };
}

/**
 * Runs one encoder step quietly; a failure becomes TAE7104 naming the file and step, with the
 * captured encoder output plus the error message, and the original error as `cause`.
 */
export async function quietEncode<T>(
  file: string,
  step: string,
  run: () => Promise<T>,
): Promise<T> {
  const lines: string[] = [];
  try {
    return await captured(lines, run);
  } catch (error) {
    lines.push(error instanceof Error ? error.message : String(error));
    // A parameter named `cause` becomes the error's cause (core defineErrors).
    const params = { file, step, output: lines.join("\n"), cause: error };
    throw assetsErrors.encoderFailed(params);
  }
}
