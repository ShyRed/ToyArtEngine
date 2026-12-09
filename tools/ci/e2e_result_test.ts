/**
 * Retry and quarantine bookkeeping of an e2e shard (ADR 0130): which first-run failures become
 * flaky, which are quarantined, and the `--filter` that reruns exactly the failed tests.
 *
 * @module
 */

import { assert, assertEquals, assertThrows } from "@std/assert";
import {
  type E2eFailure,
  escapeRegExp,
  failedFiles,
  parseQuarantineList,
  retryFilter,
  splitByQuarantine,
  splitByRetry,
} from "./e2e_result.ts";
import type { JunitCase } from "./junit.ts";

const FILE = "apps/sandbox/e2e/probe.e2e.ts";

function failure(name: string, file = FILE): E2eFailure {
  return { file, name, line: 1, message: "boom" };
}

function junitCase(name: string, failed: boolean, file = `./${FILE}`): JunitCase {
  return { name, file, line: 1, seconds: 0, failure: failed ? "boom" : null };
}

Deno.test("retryFilter matches exactly the failed top-level tests, steps by their parent", () => {
  const filter = retryFilter([failure("a (b)"), failure("steps > bad"), failure("steps > worse")]);
  assertEquals(filter, String.raw`/^(a \(b\)|steps)$/`);
  const regex = new RegExp(filter.slice(1, -1));
  assert(regex.test("a (b)"));
  assert(regex.test("steps"));
  assert(!regex.test("steps 2"));
  assertEquals(escapeRegExp("x.y/z"), String.raw`x\.y\/z`);
});

Deno.test("failedFiles lists each file once", () => {
  assertEquals(failedFiles([failure("a"), failure("b", "x.e2e.ts"), failure("c")]), [
    FILE,
    "x.e2e.ts",
  ]);
});

Deno.test("splitByRetry: passed on retry is flaky; failed again or not rerun still fails", () => {
  const first = [
    failure("passes later"),
    failure("steps > bad"),
    failure("fails again"),
    failure("never ran"),
  ];
  const retry = [
    junitCase("passes later", false),
    junitCase("steps", false),
    junitCase("steps > bad", false),
    junitCase("fails again", true),
  ];
  const { failed, flaky } = splitByRetry(first, retry);
  assertEquals(flaky.map((entry) => entry.name), ["passes later", "steps > bad"]);
  assertEquals(failed.map((entry) => entry.name), ["fails again", "never ran"]);
});

Deno.test("splitByQuarantine matches file and top-level test, steps included", () => {
  const list = parseQuarantineList(JSON.stringify({
    version: 1,
    tests: [{ file: FILE, test: "steps", reason: "unknown race", since: "2026-12-09" }],
  }));
  const { failed, quarantined } = splitByQuarantine(
    [failure("steps > bad"), failure("steps", "other.e2e.ts"), failure("other")],
    list,
  );
  assertEquals(quarantined.map((entry) => entry.name), ["steps > bad"]);
  assertEquals(failed.map((entry) => `${entry.file}:${entry.name}`), [
    "other.e2e.ts:steps",
    `${FILE}:other`,
  ]);
});

Deno.test("parseQuarantineList rejects a wrong version and entries without a reason", () => {
  assertThrows(() => parseQuarantineList('{"version":2,"tests":[]}'), Error, "version: 1");
  assertThrows(
    () =>
      parseQuarantineList(
        JSON.stringify({ version: 1, tests: [{ file: FILE, test: "x", reason: "", since: "d" }] }),
      ),
    Error,
    '"reason"',
  );
});

Deno.test("the committed Quarantine List parses", async () => {
  const text = await Deno.readTextFile(
    new URL("../../apps/sandbox/e2e/quarantine.json", import.meta.url),
  );
  parseQuarantineList(text);
});
