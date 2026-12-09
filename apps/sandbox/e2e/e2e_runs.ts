/**
 * The test runs of one e2e shard (step 4 of `serve_and_test.ts`, ADR 0130): `deno test` over the
 * selected files with a JUnit report, then the isolated retry of what failed, then the Quarantine
 * List, and `e2e-result.json` for the CI gate.
 *
 * - `TOYART_E2E_FILTER`: passed to `deno test --filter` (one test by name, or `/regex/`).
 * - `TOYART_E2E_REPEAT=N`: run the selection N times (a flake hunt from a `workflow_dispatch`
 *   run; no retries then, every failure counts).
 * - `TOYART_E2E_RETRIES=1` (CI): rerun the failed top-level tests once, alone in a fresh
 *   `deno test`, unless `TOYART_E2E_RETRY_CUTOFF_S` seconds (default 300) have already passed,
 *   which would push the shard past its 10-minute job limit. A test that passes then is flaky.
 * - `apps/sandbox/e2e/quarantine.json`: failures of the tests it lists are reported, not failed.
 * - `TOYART_E2E_REPORT_DIR` (default `apps/sandbox/e2e/out/report/`): `junit-*.xml` and
 *   `e2e-result.json`.
 *
 * @module
 */

import { parseJunit } from "../../../tools/ci/junit.ts";
import {
  type E2eFailure,
  type E2eResult,
  failedFiles,
  failuresOf,
  parseQuarantineList,
  type QuarantineList,
  retryFilter,
  splitByQuarantine,
  splitByRetry,
} from "../../../tools/ci/e2e_result.ts";
import { e2eReportDir, e2eShard, filePath } from "./report_dir.ts";

/** Runs `deno test` with these arguments and environment; returns its exit code. */
export type DenoTestCommand = (args: string[], env: Record<string, string>) => Promise<number>;

/** The settings of {@link runE2eTests}, read from the environment by {@link e2eRunSettings}. */
export interface E2eRunSettings {
  readonly shard: string | null;
  readonly filter: string | null;
  readonly repeat: number;
  readonly retries: number;
  readonly retryCutoffMs: number;
  /** The report folder (a file path). */
  readonly reportDir: string;
  /** The Quarantine List (a file path). */
  readonly quarantineFile: string;
}

const QUARANTINE_FILE = filePath(new URL("./quarantine.json", import.meta.url));

function nonNegativeInteger(name: string, value: string | undefined, fallback: number): number {
  if (value === undefined || value.trim() === "") return fallback;
  const number = Number(value);
  if (!Number.isInteger(number) || number < 0) {
    throw new Error(`${name}="${value}" is not a non-negative integer`);
  }
  return number;
}

/** The run settings from `TOYART_E2E_*` variables (`env` is `Deno.env.get`). */
export function e2eRunSettings(env: (name: string) => string | undefined): E2eRunSettings {
  return {
    shard: e2eShard(env("TOYART_E2E_SHARD")),
    filter: env("TOYART_E2E_FILTER") || null,
    repeat: Math.max(1, nonNegativeInteger("TOYART_E2E_REPEAT", env("TOYART_E2E_REPEAT"), 1)),
    retries: Math.min(1, nonNegativeInteger("TOYART_E2E_RETRIES", env("TOYART_E2E_RETRIES"), 0)),
    retryCutoffMs: 1000 *
      nonNegativeInteger("TOYART_E2E_RETRY_CUTOFF_S", env("TOYART_E2E_RETRY_CUTOFF_S"), 300),
    reportDir: e2eReportDir(env("TOYART_E2E_REPORT_DIR")),
    quarantineFile: QUARANTINE_FILE,
  };
}

async function readJunit(file: string) {
  try {
    return parseJunit(await Deno.readTextFile(file));
  } catch (error) {
    if (error instanceof Deno.errors.NotFound) return null;
    throw error;
  }
}

/**
 * Run the files, retry and quarantine as the settings say, write `e2e-result.json` and return the
 * shard's exit code. `startedAt` is when the shard started (`performance.now()` time), for the
 * retry cutoff.
 */
export async function runE2eTests(
  files: readonly string[],
  env: Record<string, string>,
  settings: E2eRunSettings,
  denoTest: DenoTestCommand,
  startedAt: number,
): Promise<number> {
  await Deno.mkdir(settings.reportDir, { recursive: true });
  const filterArgs = settings.filter === null ? [] : ["--filter", settings.filter];
  let failures: E2eFailure[] = [];
  let runError: string | null = null;
  for (let run = 1; run <= settings.repeat; run++) {
    const junit = `${settings.reportDir}/junit-run${run}.xml`;
    const code = await denoTest(
      ["-A", `--junit-path=${junit}`, ...filterArgs, ...files],
      env,
    );
    const cases = await readJunit(junit);
    const runFailures = cases === null ? [] : failuresOf(cases);
    failures.push(...runFailures);
    if (code !== 0 && runFailures.length === 0) {
      runError =
        `deno test exited with ${code} without a failed test case (a type error or a crash: see the log)`;
    }
  }

  let flaky: E2eFailure[] = [];
  let retrySkipped: string | null = null;
  if (failures.length > 0 && settings.retries > 0 && settings.repeat === 1 && runError === null) {
    const elapsed = performance.now() - startedAt;
    if (elapsed > settings.retryCutoffMs) {
      retrySkipped = `${Math.round(elapsed / 1000)} s passed, more than the ${
        settings.retryCutoffMs / 1000
      } s retry cutoff`;
    } else {
      const junit = `${settings.reportDir}/junit-retry.xml`;
      console.log(`e2e: retrying ${failures.length} failure(s) once, alone`);
      await denoTest(
        [
          "-A",
          `--junit-path=${junit}`,
          "--filter",
          retryFilter(failures),
          ...failedFiles(failures),
        ],
        env,
      );
      const split = splitByRetry(failures, (await readJunit(junit)) ?? []);
      failures = split.failed;
      flaky = split.flaky;
    }
  }

  const quarantine = await readQuarantine(settings.quarantineFile);
  const { failed, quarantined } = splitByQuarantine(failures, quarantine);
  const exitCode = failed.length > 0 || runError !== null ? 1 : 0;
  const result: E2eResult = {
    version: 1,
    shard: settings.shard,
    exitCode,
    elapsedMs: Math.round(performance.now() - startedAt),
    failed,
    flaky,
    quarantined,
    retrySkipped,
    runError,
  };
  await writeE2eResult(settings.reportDir, result);
  for (const entry of flaky) console.warn(`e2e: FLAKY (passed on retry) ${entry.name}`);
  for (const entry of quarantined) console.warn(`e2e: QUARANTINED failure ${entry.name}`);
  return exitCode;
}

/** Write `e2e-result.json` into the report folder (also for a run that never reached the tests). */
export async function writeE2eResult(reportDir: string, result: E2eResult): Promise<void> {
  await Deno.mkdir(reportDir, { recursive: true });
  await Deno.writeTextFile(`${reportDir}/e2e-result.json`, `${JSON.stringify(result, null, 2)}\n`);
}

async function readQuarantine(file: string): Promise<QuarantineList> {
  try {
    return parseQuarantineList(await Deno.readTextFile(file));
  } catch (error) {
    if (error instanceof Deno.errors.NotFound) return { version: 1, tests: [] };
    throw error;
  }
}
