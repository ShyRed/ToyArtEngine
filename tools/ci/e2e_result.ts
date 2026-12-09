/**
 * The result of one e2e shard (ADR 0130): `serve_and_test.ts` writes it as `e2e-result.json` into
 * the report folder, and the CI gate (`failure_report.ts`) reads it from every shard's
 * `e2e-report-<shard>` artifact. A test that fails and then passes on its isolated retry is
 * **flaky**, one that fails and matches the Quarantine List is **quarantined**; neither fails the
 * shard, both are listed in the CI report.
 *
 * @module
 */

import { type JunitCase, reportableFailures, topLevelName } from "./junit.ts";

/** One failed (or flaky, or quarantined) test of a shard. */
export interface E2eFailure {
  /** Repo-relative test file (`apps/sandbox/e2e/x.e2e.ts`). */
  readonly file: string;
  /** The test name; a step is `parent > step`. */
  readonly name: string;
  readonly line: number | null;
  /** The failure text (message and stack), cut to {@link MAX_FAILURE_TEXT} characters. */
  readonly message: string;
}

/** `e2e-result.json`. */
export interface E2eResult {
  readonly version: 1;
  /** `TOYART_E2E_SHARD` (the CI shard name), or null outside CI. */
  readonly shard: string | null;
  /** The exit code the runner returns. */
  readonly exitCode: number;
  readonly elapsedMs: number;
  /** Failures that fail the shard. */
  readonly failed: readonly E2eFailure[];
  /** Failed on the first run, passed on the isolated retry. */
  readonly flaky: readonly E2eFailure[];
  /** Failed, but listed in the Quarantine List (`apps/sandbox/e2e/quarantine.json`). */
  readonly quarantined: readonly E2eFailure[];
  /** Why failures were not retried, or null when there was nothing to retry or they were. */
  readonly retrySkipped: string | null;
  /** A failure of the run itself (build, server, `deno test` exiting without a failed test). */
  readonly runError: string | null;
}

/** One entry of the Quarantine List. */
export interface QuarantineEntry {
  /** Repo-relative test file. */
  readonly file: string;
  /** The top-level test name; its steps are quarantined with it. */
  readonly test: string;
  /** Why it is quarantined and what would fix it. */
  readonly reason: string;
  /** ISO date it was quarantined. */
  readonly since: string;
}

/** `apps/sandbox/e2e/quarantine.json`. */
export interface QuarantineList {
  readonly version: 1;
  readonly tests: readonly QuarantineEntry[];
}

/** The longest failure text kept per failure. */
export const MAX_FAILURE_TEXT = 4000;

/** `./apps/x` (how `deno test` names files) as `apps/x`. */
export function repoRelative(file: string): string {
  return file.replace(/^\.\//, "").replaceAll("\\", "/");
}

/** A reportable JUnit failure as an {@link E2eFailure}. */
export function toFailure(entry: JunitCase): E2eFailure {
  const message = entry.failure ?? "";
  return {
    file: repoRelative(entry.file),
    name: entry.name,
    line: entry.line,
    message: message.length > MAX_FAILURE_TEXT ? `${message.slice(0, MAX_FAILURE_TEXT)}…` : message,
  };
}

/** The failures of one run, steps preferred over their "N test steps failed" parent. */
export function failuresOf(cases: readonly JunitCase[]): E2eFailure[] {
  return reportableFailures(cases).map(toFailure);
}

/** A regular expression source matching `text` literally. */
export function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");
}

/**
 * The `deno test --filter` value that runs exactly these top-level tests (`/^(a|b)$/`); a step
 * failure retries its parent.
 */
export function retryFilter(failures: readonly E2eFailure[]): string {
  const names = [...new Set(failures.map((failure) => topLevelName(failure.name)))];
  return `/^(${names.map(escapeRegExp).join("|")})$/`;
}

/** The files the failures sit in, each once, in first-seen order. */
export function failedFiles(failures: readonly E2eFailure[]): string[] {
  return [...new Set(failures.map((failure) => failure.file))];
}

/**
 * Split the first run's failures by the isolated retry's cases: a failure whose top-level test
 * passed on the retry (it ran and has no failed case) is flaky; the rest still fail.
 */
export function splitByRetry(
  failures: readonly E2eFailure[],
  retryCases: readonly JunitCase[],
): { failed: E2eFailure[]; flaky: E2eFailure[] } {
  const key = (file: string, test: string) => `${repoRelative(file)}\n${test}`;
  const ran = new Set(retryCases.map((entry) => key(entry.file, topLevelName(entry.name))));
  const failedAgain = new Set(
    retryCases.filter((entry) => entry.failure !== null).map((entry) =>
      key(entry.file, topLevelName(entry.name))
    ),
  );
  const failed: E2eFailure[] = [];
  const flaky: E2eFailure[] = [];
  for (const failure of failures) {
    const id = key(failure.file, topLevelName(failure.name));
    if (ran.has(id) && !failedAgain.has(id)) flaky.push(failure);
    else failed.push(failure);
  }
  return { failed, flaky };
}

/** Split failures into those the Quarantine List names (by file and top-level test) and the rest. */
export function splitByQuarantine(
  failures: readonly E2eFailure[],
  list: QuarantineList,
): { failed: E2eFailure[]; quarantined: E2eFailure[] } {
  const listed = new Set(list.tests.map((entry) => `${repoRelative(entry.file)}\n${entry.test}`));
  const failed: E2eFailure[] = [];
  const quarantined: E2eFailure[] = [];
  for (const failure of failures) {
    if (listed.has(`${failure.file}\n${topLevelName(failure.name)}`)) quarantined.push(failure);
    else failed.push(failure);
  }
  return { failed, quarantined };
}

/** Parse and check a Quarantine List document. */
export function parseQuarantineList(text: string): QuarantineList {
  const value = JSON.parse(text) as Partial<QuarantineList>;
  if (value.version !== 1 || !Array.isArray(value.tests)) {
    throw new Error("quarantine.json: expected { version: 1, tests: [...] }");
  }
  for (const entry of value.tests) {
    for (const field of ["file", "test", "reason", "since"] as const) {
      if (typeof entry[field] !== "string" || entry[field] === "") {
        throw new Error(`quarantine.json: every entry needs a non-empty "${field}"`);
      }
    }
  }
  return value as QuarantineList;
}
