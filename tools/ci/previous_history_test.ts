/**
 * The previous nightly Timing History (QA-27, M24 §9): the chain survives cancelled runs and runs
 * that left no `timing-history` artifact, and only starts over when no listed run has one.
 *
 * @module
 */

import { assertEquals } from "@std/assert";
import {
  downloadPreviousHistory,
  previousRunCandidates,
  type ScheduledRun,
} from "./previous_history.ts";
import { HISTORY_FILE } from "./timing_history.ts";

const RUNS: ScheduledRun[] = [
  { id: 50, conclusion: "success" }, // this run (listed when re-run)
  { id: 40, conclusion: "cancelled" },
  { id: 30, conclusion: "failure" }, // ci:history crashed: no artifact
  { id: 20, conclusion: "success" }, // has the history
  { id: 10, conclusion: "success" },
];

Deno.test("previousRunCandidates drops this run and cancelled runs, newest first", () => {
  assertEquals(previousRunCandidates(RUNS, 50).map((run) => run.id), [30, 20, 10]);
});

/** A stub download: runs in `withHistory` write a history file, the others fail. */
function stubDownload(withHistory: ReadonlySet<number>, attempted: number[]) {
  return async (runId: number, directory: string): Promise<boolean> => {
    attempted.push(runId);
    if (!withHistory.has(runId)) return false;
    await Deno.mkdir(directory, { recursive: true });
    await Deno.writeTextFile(`${directory}/${HISTORY_FILE}`, `{"runId":"${runId}"}\n`);
    return true;
  };
}

Deno.test("downloadPreviousHistory passes over runs that left no artifact", async () => {
  const directory = await Deno.makeTempDir();
  const attempted: number[] = [];
  const found = await downloadPreviousHistory(
    previousRunCandidates(RUNS, 50),
    `${directory}/previous`,
    stubDownload(new Set([20, 10]), attempted),
    () => {},
  );
  assertEquals(found, 20);
  assertEquals(attempted, [30, 20]);
  assertEquals(
    await Deno.readTextFile(`${directory}/previous/${HISTORY_FILE}`),
    '{"runId":"20"}\n',
  );
  await Deno.remove(directory, { recursive: true });
});

Deno.test("downloadPreviousHistory passes over a download without timing-history.jsonl", async () => {
  const directory = await Deno.makeTempDir();
  const found = await downloadPreviousHistory(
    [{ id: 30, conclusion: "success" }, { id: 20, conclusion: "success" }],
    `${directory}/previous`,
    async (runId, target) => {
      await Deno.mkdir(target, { recursive: true });
      const name = runId === 30 ? "other.txt" : HISTORY_FILE;
      await Deno.writeTextFile(`${target}/${name}`, "{}\n");
      return true;
    },
    () => {},
  );
  assertEquals(found, 20);
  assertEquals([...Deno.readDirSync(`${directory}/previous`)].map((entry) => entry.name), [
    HISTORY_FILE,
  ]);
  await Deno.remove(directory, { recursive: true });
});

Deno.test("downloadPreviousHistory returns null when no run has a history", async () => {
  const directory = await Deno.makeTempDir();
  const attempted: number[] = [];
  const found = await downloadPreviousHistory(
    previousRunCandidates(RUNS, 50),
    `${directory}/previous`,
    stubDownload(new Set(), attempted),
    () => {},
  );
  assertEquals(found, null);
  assertEquals(attempted, [30, 20, 10]);
  await Deno.remove(directory, { recursive: true });
});
