/**
 * PERF-02 JS heap in a short Open World session (M18 contract §4.2, §16, §17): the soak's browser
 * session for 2 minutes against a DevHost with 8 Soak Bots, first on desktop, then with mobile
 * emulation (390 × 844, touch, 4× CPU throttle, `quality=low`). `deno task soak` starts the DevHost
 * itself (so this file is self-served: no preview build) and checks the browser's live heap (each
 * sample read right after a full collection, never the raw `usedJSHeapSize` peak, ADR 0136)
 * against the device class budget and growth beyond 25 % × 1.10 + 16 MB (§16.3); this test runs it
 * and reads its report.
 *
 * `TOYART_E2E_MEMORY_BROWSER=desktop|mobile` runs only that session: CI gives each its own shard
 * (`memory-desktop`, `memory-mobile`), since one soak with a DevHost start, a browser join and the
 * 2-minute run already takes several minutes of a job's 10.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";

const REPO_ROOT = new URL("../../../", import.meta.url);
/** The one session to run (`desktop` or `mobile`); unset or empty: both. */
const ONLY_BROWSER = Deno.env.get("TOYART_E2E_MEMORY_BROWSER") ?? "";

/** Runs `deno task soak` with `args`; returns the exit code and the parsed report. */
async function soak(args: readonly string[]): Promise<{ code: number; report: unknown }> {
  const report = await Deno.makeTempFile({ suffix: ".json" });
  try {
    const { code } = await new Deno.Command(Deno.execPath(), {
      args: ["task", "soak", ...args, "--report", report],
      cwd: REPO_ROOT,
      stdin: "null",
      stdout: "inherit",
      stderr: "inherit",
    }).output();
    const text = await Deno.readTextFile(report).catch(() => "null");
    return { code, report: JSON.parse(text === "" ? "null" : text) };
  } finally {
    await Deno.remove(report).catch(() => {});
  }
}

for (const browser of ["desktop", "mobile"] as const) {
  Deno.test({
    name:
      `PERF-02: 2-minute ${browser} browser session with 8 Soak Bots stays within the heap budget`,
    ignore: ONLY_BROWSER !== "" && ONLY_BROWSER !== browser,
    sanitizeOps: false,
    sanitizeResources: false,
    async fn() {
      const { code, report } = await soak([
        "--bots",
        "8",
        "--minutes",
        "2",
        "--browser",
        browser,
      ]);
      assert(report !== null, "the soak wrote no report");
      assertEquals(code, 0, `deno task soak --browser ${browser} failed (TAE9720/TAE9721 above)`);
    },
  });
}
