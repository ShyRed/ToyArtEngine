/**
 * Finds the previous nightly **Timing History** (QA-27, M24 §9): `deno run ...
 * tools/ci/previous_history.ts --out <dir>`, run by the `timing-history` job of
 * `.github/workflows/ci.yml` before `deno task ci:history`.
 *
 * It walks the recent completed scheduled `ci.yml` runs, newest first, and downloads the
 * `timing-history` artifact of the first one that left it. A run that was cancelled, skipped the
 * job, crashed in `ci:history` or failed its upload is passed over, so one bad night does not reset
 * the chain; only when no listed run has the artifact (the chain is new, or every artifact expired)
 * does `ci:history` start a new history (TAE9727).
 *
 * @module
 */

import { HISTORY_FILE } from "./timing_history.ts";

/** One scheduled run as `gh api .../runs` lists it. */
export interface ScheduledRun {
  readonly id: number;
  /** `success`, `failure`, `cancelled`, ... (null while a run is in progress). */
  readonly conclusion: string | null;
}

/** How many completed scheduled runs are listed (newest first). */
export const PREVIOUS_RUNS_LISTED = 30;

/**
 * The runs that may hold the previous Timing History, newest first: every listed run except this
 * one and the cancelled ones (a cancelled nightly never ran its `timing-history` job).
 */
export function previousRunCandidates(
  runs: readonly ScheduledRun[],
  currentRunId: number,
): ScheduledRun[] {
  return runs.filter((run) => run.id !== currentRunId && run.conclusion !== "cancelled");
}

/** Downloads a run's `timing-history` artifact into a directory; false when the run has none. */
export type DownloadHistory = (runId: number, directory: string) => Promise<boolean>;

/**
 * Downloads the Timing History of the first candidate that has one into `directory` and returns
 * its run id, or null when none has it. A candidate whose download fails or holds no
 * `timing-history.jsonl` is passed over (its partial download is removed).
 */
export async function downloadPreviousHistory(
  candidates: readonly ScheduledRun[],
  directory: string,
  download: DownloadHistory,
  log: (line: string) => void = console.log,
): Promise<number | null> {
  for (const run of candidates) {
    if (await download(run.id, directory) && await exists(`${directory}/${HISTORY_FILE}`)) {
      log(`previous Timing History: run ${run.id}`);
      return run.id;
    }
    log(`run ${run.id} left no timing-history artifact`);
    await Deno.remove(directory, { recursive: true }).catch(() => {});
  }
  return null;
}

async function exists(path: string): Promise<boolean> {
  try {
    await Deno.stat(path);
    return true;
  } catch (error) {
    if (error instanceof Deno.errors.NotFound) return false;
    throw error;
  }
}

async function gh(args: string[]): Promise<{ success: boolean; stdout: string; stderr: string }> {
  const output = await new Deno.Command("gh", { args, stdout: "piped", stderr: "piped" }).output();
  const decoder = new TextDecoder();
  return {
    success: output.success,
    stdout: decoder.decode(output.stdout),
    stderr: decoder.decode(output.stderr).trim(),
  };
}

async function listScheduledRuns(repository: string): Promise<ScheduledRun[]> {
  const listed = await gh([
    "api",
    `repos/${repository}/actions/workflows/ci.yml/runs?event=schedule&status=completed` +
    `&per_page=${PREVIOUS_RUNS_LISTED}`,
    "--jq",
    ".workflow_runs[] | {id, conclusion}",
  ]);
  if (!listed.success) throw new Error(`gh api: ${listed.stderr}`);
  return listed.stdout.split("\n").filter((line) => line.trim() !== "")
    .map((line) => JSON.parse(line) as ScheduledRun);
}

async function main(args: readonly string[]): Promise<void> {
  const index = args.indexOf("--out");
  const out = index === -1 ? "timing-history-previous" : args[index + 1];
  const repository = Deno.env.get("GITHUB_REPOSITORY");
  const runId = Number(Deno.env.get("GITHUB_RUN_ID"));
  if (!repository || !Number.isFinite(runId) || runId <= 0) {
    console.log("GITHUB_REPOSITORY or GITHUB_RUN_ID is not set: no previous Timing History");
    return;
  }
  const candidates = previousRunCandidates(await listScheduledRuns(repository), runId);
  const found = await downloadPreviousHistory(candidates, out, async (id, directory) => {
    const result = await gh([
      "run",
      "download",
      String(id),
      "--repo",
      repository,
      "-n",
      "timing-history",
      "-D",
      directory,
    ]);
    if (!result.success) console.log(result.stderr);
    return result.success;
  });
  if (found === null) console.log(`none of ${candidates.length} run(s) left a Timing History`);
}

if (import.meta.main) await main(Deno.args);
