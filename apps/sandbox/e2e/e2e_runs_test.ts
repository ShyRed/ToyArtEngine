/**
 * The runs of one e2e shard (ADR 0130) with a fake `deno test` that writes JUnit reports: the
 * isolated retry turns a passing rerun into "flaky", the retry cutoff, `TOYART_E2E_REPEAT`, and a
 * `deno test` that fails without a failed case.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import type { E2eResult } from "../../../tools/ci/e2e_result.ts";
import {
  type DenoTestCommand,
  type E2eRunSettings,
  e2eRunSettings,
  runE2eTests,
} from "./e2e_runs.ts";

const FILE = "apps/sandbox/e2e/probe.e2e.ts";

function junit(cases: readonly { name: string; failed: boolean }[]): string {
  const body = cases.map((entry) =>
    `<testcase name="${entry.name}" classname="./${FILE}" time="0.1" line="1" col="1">${
      entry.failed ? '<failure message="boom">Error: boom</failure>' : ""
    }</testcase>`
  ).join("\n");
  return `<testsuites><testsuite name="./${FILE}">${body}</testsuite></testsuites>`;
}

/** A fake `deno test` answering each call with the next scripted JUnit cases. */
function fakeDenoTest(
  script: readonly (readonly { name: string; failed: boolean }[] | "crash")[],
): { command: DenoTestCommand; calls: string[][] } {
  const calls: string[][] = [];
  const command: DenoTestCommand = async (args) => {
    calls.push(args);
    const step = script[calls.length - 1];
    if (step === "crash") return 1;
    const path = args.find((arg) => arg.startsWith("--junit-path="))!.slice("--junit-path=".length);
    await Deno.writeTextFile(path, junit(step));
    return step.some((entry) => entry.failed) ? 1 : 0;
  };
  return { command, calls };
}

async function settingsIn(overrides: Partial<E2eRunSettings> = {}): Promise<E2eRunSettings> {
  const dir = await Deno.makeTempDir({ prefix: "e2e-runs-" });
  return {
    ...e2eRunSettings(() => undefined),
    reportDir: dir,
    quarantineFile: `${dir}/missing-quarantine.json`,
    ...overrides,
  };
}

async function result(settings: E2eRunSettings): Promise<E2eResult> {
  return JSON.parse(await Deno.readTextFile(`${settings.reportDir}/e2e-result.json`));
}

Deno.test("a failure that passes on the isolated retry is flaky and the shard passes", async () => {
  const settings = await settingsIn({ retries: 1 });
  const fake = fakeDenoTest([
    [{ name: "ok", failed: false }, { name: "wobbly", failed: true }],
    [{ name: "wobbly", failed: false }],
  ]);
  const code = await runE2eTests([FILE], {}, settings, fake.command, performance.now());
  assertEquals(code, 0);
  assertEquals(fake.calls.length, 2);
  assert(fake.calls[1].includes("/^(wobbly)$/"), fake.calls[1].join(" "));
  const written = await result(settings);
  assertEquals(written.flaky.map((entry) => entry.name), ["wobbly"]);
  assertEquals(written.failed, []);
});

Deno.test("a failure that fails again fails the shard", async () => {
  const settings = await settingsIn({ retries: 1 });
  const fake = fakeDenoTest([[{ name: "broken", failed: true }], [{
    name: "broken",
    failed: true,
  }]]);
  assertEquals(await runE2eTests([FILE], {}, settings, fake.command, performance.now()), 1);
  assertEquals((await result(settings)).failed.map((entry) => entry.name), ["broken"]);
});

Deno.test("no retry once the cutoff has passed; the reason is recorded", async () => {
  const settings = await settingsIn({ retries: 1, retryCutoffMs: 1000 });
  const fake = fakeDenoTest([[{ name: "broken", failed: true }]]);
  const startedLongAgo = performance.now() - 5000;
  assertEquals(await runE2eTests([FILE], {}, settings, fake.command, startedLongAgo), 1);
  assertEquals(fake.calls.length, 1);
  assert((await result(settings)).retrySkipped?.includes("retry cutoff"));
});

Deno.test("TOYART_E2E_REPEAT runs every time, never retries, and counts every failure", async () => {
  const settings = await settingsIn({ retries: 1, repeat: 3, filter: "wobbly" });
  const fake = fakeDenoTest([
    [{ name: "wobbly", failed: false }],
    [{ name: "wobbly", failed: true }],
    [{ name: "wobbly", failed: false }],
  ]);
  assertEquals(await runE2eTests([FILE], {}, settings, fake.command, performance.now()), 1);
  assertEquals(fake.calls.length, 3);
  assert(fake.calls.every((args) => args.includes("--filter") && args.includes("wobbly")));
  assertEquals((await result(settings)).failed.length, 1);
});

Deno.test("deno test failing without a failed case is a run error", async () => {
  const settings = await settingsIn({ retries: 1 });
  const fake = fakeDenoTest(["crash"]);
  assertEquals(await runE2eTests([FILE], {}, settings, fake.command, performance.now()), 1);
  const written = await result(settings);
  assert(written.runError?.includes("without a failed test case"));
  assertEquals(fake.calls.length, 1);
});

Deno.test("a quarantined failure is reported, not failed", async () => {
  const settings = await settingsIn();
  await Deno.writeTextFile(
    settings.quarantineFile,
    JSON.stringify({
      version: 1,
      tests: [{ file: FILE, test: "known", reason: "race under load", since: "2026-12-09" }],
    }),
  );
  const fake = fakeDenoTest([[{ name: "known", failed: true }]]);
  assertEquals(await runE2eTests([FILE], {}, settings, fake.command, performance.now()), 0);
  assertEquals((await result(settings)).quarantined.map((entry) => entry.name), ["known"]);
});

Deno.test("e2eRunSettings reads the TOYART_E2E_* variables", () => {
  const env: Record<string, string> = {
    TOYART_E2E_SHARD: "visual-1",
    TOYART_E2E_FILTER: "/^x$/",
    TOYART_E2E_REPEAT: "20",
    TOYART_E2E_RETRIES: "1",
    TOYART_E2E_RETRY_CUTOFF_S: "60",
    TOYART_E2E_REPORT_DIR: "out/r/",
  };
  const settings = e2eRunSettings((name) => env[name]);
  assertEquals(settings.shard, "visual-1");
  assertEquals(settings.filter, "/^x$/");
  assertEquals(settings.repeat, 20);
  assertEquals(settings.retries, 1);
  assertEquals(settings.retryCutoffMs, 60_000);
  assertEquals(settings.reportDir, "out/r");
});
